"""Lost and found: case register, photo checks, matching and review.

How a match is made:
1. Every report photo is checked for one clear face and turned into an embedding.
2. A new report is compared with open reports of the opposite kind (missing against found) and with faces
   seen in recent footage. New footage is compared with every open missing-person report.
3. Reports without a usable photo are compared on age, gender, name and clothing instead.
4. Staff confirm or reject each match. The reporter only learns where someone was seen after a member of
   staff confirms it, so nobody can upload a stranger's photo to find out where that person is.
"""

import re
from datetime import datetime, timedelta
from difflib import SequenceMatcher
from typing import Annotated, Literal

import numpy as np
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import Case, CasePhoto, Match, SeenFace, User, Zone, now
from ..events import publish
from ..media import delete_image, read_image, save_image, shrink
from ..security import Admin, CurrentUser, Db
from ..vision import faces
from .alerts import raise_alert

router = APIRouter(tags=["lost and found"])

MAX_PHOTOS = 5
MIN_REPORT_QUALITY = 0.25
MIN_SEEN_QUALITY = 0.2
SAME_PERSON = 0.3  # lower than a match: photos of one report may differ in age and light
DETAILS_MATCH = 0.6
ISSUE_TEXT = {
    "small": "The face is small. Use a closer photo.",
    "blurry": "The photo is blurry.",
    "lighting": "The face is too dark or too bright.",
    "turned": "The face is turned away. A front view works best.",
}


class PhotoCheck(BaseModel):
    ok: bool
    quality: float
    faces: int
    advice: list[str]


class PhotoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    file: str
    quality: float


class MatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    other_case_id: int | None
    zone_id: int | None
    zone_name: str | None = None
    source: str
    file: str
    score: float
    strength: Literal["strong", "possible", "details"]
    first_second: float | None
    last_second: float | None
    seen_at: datetime
    decision: Literal["pending", "confirmed", "rejected"]


class CaseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: Literal["missing", "found"]
    name: str
    age: int | None
    gender: str
    clothing: str
    description: str
    place: str
    lat: float | None
    lon: float | None
    seen_at: datetime | None
    contact_phone: str
    status: Literal["open", "located", "closed"]
    created_at: datetime
    updated_at: datetime
    photos: list[PhotoOut]
    matches: list[MatchOut]
    under_review: int = 0
    staff_notes: str = ""


class CaseUpdate(BaseModel):
    status: Literal["open", "located", "closed"] | None = None
    clothing: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    place: str | None = Field(default=None, max_length=120)
    contact_phone: str | None = Field(default=None, max_length=20)
    staff_notes: str | None = Field(default=None, max_length=2000)


class Decision(BaseModel):
    decision: Literal["confirmed", "rejected"]


class SearchHit(BaseModel):
    kind: Literal["missing", "found", "footage"]
    case_id: int | None = None
    label: str
    file: str
    score: float
    strength: Literal["strong", "possible"]
    seen_at: datetime


# ---- Matching -------------------------------------------------------------------------------------------


def _pair_known(case: Case, *, other_case_id: int | None = None, seen_face_id: int | None = None) -> bool:
    if other_case_id:
        return any(m.other_case_id == other_case_id for m in case.matches)
    return any(m.seen_face_id == seen_face_id for m in case.matches)


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"\w+", text.lower()) if len(w) > 2}


def details_score(a: Case, b: Case) -> float:
    """How well two written descriptions agree, 0..1. Used only when a face comparison is not possible."""
    if a.gender and b.gender and a.gender != b.gender:
        return 0.0
    score = 0.15 if a.gender and a.gender == b.gender else 0.0
    if a.age is not None and b.age is not None:
        # People guess the age of a child better than the age of an older adult.
        allowed = 3 + max(a.age, b.age) * 0.12
        gap = abs(a.age - b.age)
        if gap > allowed * 1.5:
            return 0.0
        score += 0.25 * max(0.0, 1 - gap / allowed)
    if a.name and b.name:
        likeness = SequenceMatcher(None, a.name.lower(), b.name.lower()).ratio()
        first = SequenceMatcher(None, a.name.lower().split()[0], b.name.lower().split()[0]).ratio()
        score += 0.35 if max(likeness, first) > 0.8 else 0.0
    ours, theirs = (_words(f"{c.clothing} {c.description}") for c in (a, b))
    if ours and theirs:
        score += 0.4 * min(1.0, len(ours & theirs) / min(3, len(ours), len(theirs)))
    return round(min(score, 1.0), 3)


def _match_cases(db: Session, case: Case) -> int:
    """Compare one report with every open report of the opposite kind."""
    others = db.query(Case).filter(Case.kind != case.kind, Case.status == "open").all()
    added = 0
    for other in others:
        if _pair_known(case, other_case_id=other.id):
            continue
        if case.photos and other.photos:
            references = [p.embedding for p in case.photos]
            score = max(faces.similarity(references, p.embedding) for p in other.photos)
            strength = faces.strength(score)
        else:
            score = details_score(case, other)
            strength = "details" if score >= DETAILS_MATCH else None
        if strength is None:
            continue
        for one, two in ((case, other), (other, case)):
            one.matches.append(
                Match(
                    other_case_id=two.id,
                    source=f"{two.kind.capitalize()} person report {two.id}",
                    file=two.photos[0].file if two.photos else "",
                    score=score,
                    strength=strength,
                    seen_at=two.seen_at or two.created_at,
                )
            )
        added += 1
    return added


def _match_seen(case: Case, seen: list[SeenFace], keep: int = 5) -> int:
    """Add the best new sightings of one missing person among faces from footage."""
    if not seen or not case.photos:
        return 0
    references = [p.embedding for p in case.photos]
    ranked = sorted(((faces.similarity(references, s.embedding), s) for s in seen), key=lambda r: -r[0])
    added = 0
    for score, face in ranked[:keep]:
        strength = faces.strength(score)
        if strength is None:
            break
        if _pair_known(case, seen_face_id=face.id):
            continue
        case.matches.append(
            Match(
                seen_face_id=face.id,
                zone_id=face.zone_id,
                source=face.source,
                file=face.file,
                score=round(score, 3),
                strength=strength,
                first_second=face.first_second,
                last_second=face.last_second,
                seen_at=face.seen_at,
            )
        )
        added += 1
    return added


def _announce(db: Session, case: Case, added: int) -> None:
    if added:
        who = case.name or f"report {case.id}"
        best = max(m.score for m in case.matches)
        raise_alert(
            db,
            "lost_found",
            "warning",
            f"Possible match for {who}",
            f"{added} new to review, best score {best:.0%}.",
            link=f"/lost-found/{case.id}",
            audience="admin",
        )


def _notify_case(case: Case) -> None:
    users = {case.reporter_id} if case.reporter_id else set()
    publish("case", user_ids=users, roles={"admin"}, case_id=case.id)


def run_matching(db: Session, case: Case) -> int:
    added = _match_cases(db, case)
    if case.kind == "missing":
        since = now() - timedelta(hours=get_settings().seen_face_hours)
        added += _match_seen(case, db.query(SeenFace).filter(SeenFace.seen_at > since).all())
    db.commit()
    _announce(db, case, added)
    return added


def record_faces(
    db: Session,
    tracks: list[dict],
    *,
    source: str,
    zone_id: int | None,
    recorded_at: datetime,
    analysis_id: int | None = None,
) -> list[dict]:
    """Keep the faces from footage for a short time and compare them with open missing-person reports."""
    recent: list[SeenFace] = []
    if analysis_id is None:  # live camera: update the face already seen instead of adding one per frame
        since = now() - timedelta(minutes=10)
        recent = db.query(SeenFace).filter(SeenFace.source == source, SeenFace.seen_at > since).all()
    seen = []
    for track in tracks:
        if track["quality"] < MIN_SEEN_QUALITY:
            continue
        known = next((s for s in recent if float(s.embedding @ track["mean"]) > faces.FaceTracks.JOIN), None)
        if known:
            if track["quality"] > known.quality:
                known.quality, known.embedding = track["quality"], track["mean"]
                db.flush()
                seen.append(known)
            continue
        face = SeenFace(
            analysis_id=analysis_id,
            zone_id=zone_id,
            source=source,
            file=save_image(track["crop"]),
            quality=track["quality"],
            first_second=track["first"],
            last_second=track["last"],
            seen_at=recorded_at + timedelta(seconds=track["first"]),
            embedding=track["mean"],
        )
        db.add(face)
        seen.append(face)
    db.flush()
    hits = []
    for case in db.query(Case).filter_by(kind="missing", status="open").all():
        if added := _match_seen(case, seen):
            db.commit()
            _announce(db, case, added)
            _notify_case(case)
            best = max((m for m in case.matches if m.seen_face_id), key=lambda m: m.id)
            hits.append({"case_id": case.id, "name": case.name, "score": best.score, "file": best.file})
    db.commit()
    return hits


def delete_faces(db: Session, seen: list[SeenFace]) -> None:
    """Forget faces from footage. A picture that a match still shows is kept until its report is deleted."""
    shown = {file for (file,) in db.query(Match.file).filter(Match.decision != "rejected")}
    for face in seen:
        if face.file not in shown:
            delete_image(face.file)
        db.delete(face)
    db.commit()


def purge_old_faces(db: Session) -> None:
    since = now() - timedelta(hours=get_settings().seen_face_hours)
    delete_faces(db, db.query(SeenFace).filter(SeenFace.seen_at < since).all())


# ---- Photos ---------------------------------------------------------------------------------------------


def _check(found: list[faces.Face]) -> PhotoCheck:
    if not found:
        return PhotoCheck(ok=False, quality=0, faces=0, advice=["No clear face found. Try another photo."])
    best = found[0]
    advice = [ISSUE_TEXT[i] for i in best.issues]
    clear = [f for f in found if f.quality > 0.5 * best.quality]
    if len(clear) > 1:
        advice.insert(0, "More than one person is in the photo. Crop it to the person you are looking for.")
    ok = len(clear) == 1 and best.quality >= MIN_REPORT_QUALITY
    return PhotoCheck(ok=ok, quality=best.quality, faces=len(found), advice=advice)


async def _prepare_photos(uploads: list[UploadFile], existing: list[np.ndarray]) -> list[CasePhoto]:
    photos, embeddings, problems, images = [], list(existing), [], []
    for upload in uploads:
        image = await read_image(upload)
        found = await run_in_threadpool(faces.find_faces, image)
        check = _check(found)
        label = upload.filename or "Photo"
        if not check.ok:
            problems.append(f"{label}: {check.advice[0] if check.advice else 'The face is not clear enough.'}")
            continue
        embedding = found[0].embedding
        if embeddings and max(float(e @ embedding) for e in embeddings) < SAME_PERSON:
            problems.append(f"{label}: This looks like a different person from the other photos.")
            continue
        embeddings.append(embedding)
        images.append((image, found[0]))
    if problems:
        raise HTTPException(422, " ".join(problems))
    for image, face in images:
        # Only the person's head and shoulders are kept, not the rest of the family photo.
        file = save_image(shrink(faces.crop(image, face, margin=1.0, size=480), 480))
        photos.append(CasePhoto(file=file, quality=face.quality, embedding=face.embedding))
    return photos


# ---- Access ---------------------------------------------------------------------------------------------


def _get_case(db: Session, case_id: int, user: User) -> Case:
    case = db.get(Case, case_id)
    if case is None or (user.role != "admin" and case.reporter_id != user.id):
        raise HTTPException(404, "This report does not exist.")
    return case


def _case_out(db: Session, case: Case, user: User) -> CaseOut:
    out = CaseOut.model_validate(case)
    names = dict(db.query(Zone.id, Zone.name).all())
    for match in out.matches:
        match.zone_name = names.get(match.zone_id)
    out.matches.sort(key=lambda m: ({"pending": 0, "confirmed": 1, "rejected": 2}[m.decision], -m.score))
    out.under_review = sum(m.decision == "pending" for m in out.matches)
    if user.role != "admin":
        out.matches = [m for m in out.matches if m.decision == "confirmed"]
        out.staff_notes = ""
    return out


# ---- Routes ---------------------------------------------------------------------------------------------


@router.post("/cases/check-photo", response_model=PhotoCheck)
async def check_photo(_: CurrentUser, photo: Annotated[UploadFile, File()]):
    """Tell the reporter at once whether a photo is good enough to search with."""
    return _check(await run_in_threadpool(faces.find_faces, await read_image(photo)))


@router.post("/cases", response_model=CaseOut, status_code=201)
async def create_case(
    user: CurrentUser,
    db: Db,
    kind: Annotated[Literal["missing", "found"], Form()],
    consent: Annotated[bool, Form()],
    name: Annotated[str, Form(max_length=80)] = "",
    age: Annotated[int | None, Form(ge=0, le=120)] = None,
    gender: Annotated[Literal["", "female", "male", "other"], Form()] = "",
    clothing: Annotated[str, Form(max_length=200)] = "",
    description: Annotated[str, Form(max_length=2000)] = "",
    place: Annotated[str, Form(max_length=120)] = "",
    lat: Annotated[float | None, Form(ge=-90, le=90)] = None,
    lon: Annotated[float | None, Form(ge=-180, le=180)] = None,
    seen_at: Annotated[datetime | None, Form()] = None,
    contact_phone: Annotated[str, Form(max_length=20)] = "",
    photos: Annotated[list[UploadFile] | None, File()] = None,
):
    photos = photos or []
    if not consent:
        raise HTTPException(422, "Please agree to the use of the photo and details for this search.")
    if len(photos) > MAX_PHOTOS:
        raise HTTPException(422, f"Please add at most {MAX_PHOTOS} photos.")
    if not photos and not (clothing or description) and (age is None or not gender):
        raise HTTPException(422, "Without a photo, please give the age and gender, or describe the person.")
    prepared = await _prepare_photos(photos, [])
    case = Case(
        reporter_id=user.id,
        kind=kind,
        name=name.strip(),
        age=age,
        gender=gender,
        clothing=clothing.strip(),
        description=description.strip(),
        place=place.strip(),
        lat=lat,
        lon=lon,
        seen_at=seen_at,
        contact_phone=contact_phone or user.phone,
        photos=prepared,
    )
    db.add(case)
    db.commit()
    await run_in_threadpool(run_matching, db, case)
    _notify_case(case)
    return _case_out(db, case, user)


@router.get("/cases", response_model=list[CaseOut])
def list_cases(user: CurrentUser, db: Db, kind: str = "", status: str = "", q: str = ""):
    query = db.query(Case)
    if user.role != "admin":
        query = query.filter_by(reporter_id=user.id)
    if kind:
        query = query.filter_by(kind=kind)
    if status:
        query = query.filter_by(status=status)
    if q:
        text = f"%{q}%"
        query = query.filter(
            or_(
                Case.name.ilike(text),
                Case.clothing.ilike(text),
                Case.description.ilike(text),
                Case.place.ilike(text),
            )
        )
    cases = query.order_by(Case.id.desc()).limit(200).all()
    return [_case_out(db, case, user) for case in cases]


@router.get("/cases/{case_id}", response_model=CaseOut)
def get_case(case_id: int, user: CurrentUser, db: Db):
    return _case_out(db, _get_case(db, case_id, user), user)


@router.post("/cases/{case_id}/photos", response_model=CaseOut)
async def add_photos(case_id: int, user: CurrentUser, db: Db, photos: Annotated[list[UploadFile], File()]):
    case = _get_case(db, case_id, user)
    if len(case.photos) + len(photos) > MAX_PHOTOS:
        raise HTTPException(422, f"A report can have at most {MAX_PHOTOS} photos.")
    case.photos.extend(await _prepare_photos(photos, [p.embedding for p in case.photos]))
    db.commit()
    if case.status == "open":
        await run_in_threadpool(run_matching, db, case)
    return _case_out(db, case, user)


@router.patch("/cases/{case_id}", response_model=CaseOut)
def update_case(case_id: int, body: CaseUpdate, user: CurrentUser, db: Db):
    case = _get_case(db, case_id, user)
    changes = body.model_dump(exclude_unset=True, exclude_none=True)
    if user.role != "admin":
        changes.pop("staff_notes", None)
        if changes.get("status") == "located":
            raise HTTPException(403, "Only staff can mark a person as located.")
    for field, value in changes.items():
        setattr(case, field, value)
    db.commit()
    if case.status == "open" and changes.keys() & {"status", "clothing", "description"}:
        run_matching(db, case)
    _notify_case(case)
    return _case_out(db, case, user)


@router.delete("/cases/{case_id}", status_code=204)
def delete_case(case_id: int, user: CurrentUser, db: Db):
    """Remove a report with its photos, embeddings and matches."""
    case = _get_case(db, case_id, user)
    for photo in case.photos:
        delete_image(photo.file)
    kept = {file for (file,) in db.query(SeenFace.file)}
    kept |= {file for (file,) in db.query(Match.file).filter(Match.case_id != case.id)}
    for match in case.matches:
        if match.seen_face_id and match.file not in kept:
            delete_image(match.file)
    db.query(Match).filter_by(other_case_id=case.id).delete()
    db.delete(case)
    db.commit()


@router.post("/matches/{match_id}/decision", response_model=CaseOut)
def decide(match_id: int, body: Decision, admin: Admin, db: Db):
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(404, "This match does not exist.")
    case = db.get(Case, match.case_id)
    pairs = [(case, match)]
    if match.other_case_id:
        other = db.get(Case, match.other_case_id)
        mirror = next((m for m in other.matches if m.other_case_id == case.id), None)
        if mirror:
            pairs.append((other, mirror))
    for one, its_match in pairs:
        its_match.decision = body.decision
        if body.decision == "confirmed":
            one.status = "located"
        elif one.status == "located" and not any(m.decision == "confirmed" for m in one.matches):
            one.status = "open"
    db.commit()
    for one, its_match in pairs:
        _notify_case(one)
        if body.decision == "confirmed" and one.reporter_id:
            _tell_reporter(db, one, its_match)
    return _case_out(db, case, admin)


def _tell_reporter(db: Session, case: Case, match: Match) -> None:
    if match.other_case_id:
        other = db.get(Case, match.other_case_id)
        where = f"Place: {other.place or 'ask at the help desk'}. Phone: {other.contact_phone or 'not given'}."
    else:
        zone = db.get(Zone, match.zone_id) if match.zone_id else None
        where = f"Seen at {zone.name if zone else match.source}. Go to the nearest help desk."
    who = case.name or "the person you reported"
    title = f"Good news: we have located {who}" if case.kind == "missing" else f"The family of {who} was found"
    raise_alert(db, "lost_found", "critical", title, where, link=f"/lost-found/{case.id}", user_id=case.reporter_id)


@router.post("/faces/search", response_model=list[SearchHit])
async def search_faces(_: Admin, db: Db, photo: Annotated[UploadFile, File()]):
    """Compare one photo with every open report and recent footage, without opening a report."""
    found = await run_in_threadpool(faces.find_faces, await read_image(photo))
    if not found:
        raise HTTPException(422, "No clear face found. Try another photo.")
    probe = found[0].embedding
    hits = []
    for case in db.query(Case).filter(Case.status == "open").all():
        if case.photos:
            score = faces.similarity([p.embedding for p in case.photos], probe)
            hits.append(
                (
                    score,
                    case.kind,
                    case.id,
                    case.name or f"Report {case.id}",
                    case.photos[0].file,
                    case.created_at,
                )
            )
    for face in db.query(SeenFace).all():
        hits.append((float(face.embedding @ probe), "footage", None, face.source, face.file, face.seen_at))
    hits.sort(key=lambda h: -h[0])
    return [
        SearchHit(
            kind=kind,
            case_id=case_id,
            label=label,
            file=file,
            score=round(score, 3),
            strength=faces.strength(score),
            seen_at=seen,
        )
        for score, kind, case_id, label, file, seen in hits[:20]
        if faces.strength(score)
    ]


@router.get("/media/{name}")
def get_media(name: str, user: CurrentUser, db: Db):
    """Staff can open every picture. Reporters can open their own photos and confirmed matches."""
    if user.role != "admin":
        own = db.query(CasePhoto).join(Case, CasePhoto.case_id == Case.id)
        matched = db.query(Match).join(Case, Match.case_id == Case.id)
        allowed = (
            own.filter(CasePhoto.file == name, Case.reporter_id == user.id).first()
            or matched.filter(Match.file == name, Match.decision == "confirmed", Case.reporter_id == user.id).first()
        )
        if not allowed:
            raise HTTPException(404, "This picture does not exist.")
    path = get_settings().media_dir / name
    if not re.fullmatch(r"[\w-]+\.jpg", name) or not path.is_file():
        raise HTTPException(404, "This picture does not exist.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})
