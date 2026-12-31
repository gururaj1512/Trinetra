"""Lost & Found: public reports and status, staff review."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import db, media
from ..permissions import allows
from ..security import MaybeUser, new_reference, new_token, owns, rate_limit, require
from ..services import lost_found as service
from ..services.alerts import raise_alert, resolve
from ..services.notifications import log, notify

router = APIRouter(prefix="/api/lost-found", tags=["lost and found"])
MAX_PHOTOS = 4
Viewer = Annotated[dict, require("cases.view")]
Reviewer = Annotated[dict, require("cases.review")]
# Volunteers recognise people; only reviewers may contact a family or see how a match was judged.
REVIEW_ONLY = ("contact_name", "contact_phone", "staff_notes", "sightings")
Text = Annotated[str | None, Form(max_length=500)]
Short = Annotated[str | None, Form(max_length=120)]


# The photo endpoints are plain functions, so FastAPI runs them on worker threads. Face detection can take
# seconds, or wait for footage analysis, and must not stop the server from answering everyone else.
def _read(photo: UploadFile) -> bytes:
    return photo.file.read(media.MAX_IMAGE_BYTES + 1)


@router.post("/photo-check", dependencies=[rate_limit("photo", 40, 300)])
def check_photo(photo: Annotated[UploadFile, File()]) -> dict:
    """Find the faces in a photo so the reporter can pick the right one. Nothing is stored."""
    try:
        image, faces = service.inspect_photo(_read(photo))
    except service.PhotoError as error:
        raise HTTPException(422, str(error)) from error
    height, width = image.shape[:2]
    return {"faces": [
        {"x": f.x / width, "y": f.y / height, "w": f.w / width, "h": f.h / height,
         "quality": service.photo_quality(f)}
        for f in faces[:20]
    ]}


@router.post("/cases", status_code=201, dependencies=[rate_limit("report", 10, 600)])
def create_case(
    user: MaybeUser,
    kind: Annotated[Literal["missing", "found"], Form()],
    photos: Annotated[list[UploadFile], File()],
    consent: Annotated[bool, Form()],
    contact_phone: Annotated[str, Form(min_length=5, max_length=25, pattern=r"^[0-9+()\-\s]+$")],
    contact_name: Annotated[str, Form(min_length=1, max_length=120)],
    face_index: Annotated[list[int] | None, Form()] = None,
    name: Short = None, gender: Short = None, languages: Short = None, place: Short = None,
    description: Text = None, clothing: Text = None,
    age: Annotated[int | None, Form(ge=0, le=120)] = None,
    lat: Annotated[float | None, Form(ge=-90, le=90)] = None,
    lon: Annotated[float | None, Form(ge=-180, le=180)] = None,
    seen_at: Annotated[datetime | None, Form()] = None,
) -> dict:
    if not consent:
        raise HTTPException(422, "Please confirm that the photos may be used for this search")
    if not 1 <= len(photos) <= MAX_PHOTOS:
        raise HTTPException(422, f"Add between 1 and {MAX_PHOTOS} photos")
    contents = [_read(photo) for photo in photos]
    token, token_hash = new_token()
    stamp = db.now()
    case_id = db.insert(
        "cases", reference=new_reference("M" if kind == "missing" else "F"), token_hash=token_hash,
        user_id=user["id"] if user else None, kind=kind, status="draft",
        name=name or None, age=age, gender=gender or None,
        description=description or None, clothing=clothing or None, languages=languages or None,
        place=place or None, lat=lat, lon=lon, seen_at=seen_at.isoformat() if seen_at else None,
        contact_name=contact_name, contact_phone=contact_phone, created_at=stamp, updated_at=stamp,
    )
    qualities, problems = [], []
    for index, data in enumerate(contents):
        chosen = face_index[index] if face_index and index < len(face_index) else 0
        try:
            qualities.append(service.add_photo(case_id, data, chosen))
        except (service.PhotoError, HTTPException) as error:
            problems.append(f"Photo {index + 1}: {getattr(error, 'detail', None) or error}")
        except BaseException:
            _discard(case_id)
            raise
    if not qualities:
        _discard(case_id)
        raise HTTPException(422, " ".join(problems))
    db.update("cases", case_id, status="open")
    matches = service.compare_reports(case_id)
    case = db.row("SELECT * FROM cases WHERE id = ?", case_id)
    child = age is not None and age < 18
    raise_alert(
        "lost_person", "warning" if child else "info",
        f"New {kind} report: {service.case_label(case)}{', child' if child else ''}",
        key=f"case:{case_id}", detail=place, link=f"/lost-found?case={case_id}",
    )
    return {
        "reference": case["reference"], "token": token, "photo_quality": qualities,
        "warnings": problems, "possible_matches": matches,
    }


def _discard(case_id: int) -> None:
    service.delete_case_media(case_id)
    db.execute("DELETE FROM cases WHERE id = ?", case_id)


CaseToken = Annotated[str | None, Header(alias="X-Case-Token")]


def _own_case(reference: str, token: str | None, user: dict | None) -> dict:
    case = db.row("SELECT * FROM cases WHERE reference = ?", reference.strip().upper())
    if not owns(case, token, user):
        raise HTTPException(404, "No report matches this reference and code")
    return case


@router.get("/track/{reference}", dependencies=[rate_limit("track", 60, 300)])
def track(reference: str, user: MaybeUser, x_case_token: CaseToken = None) -> dict:
    """What a reporter may see: confirmed sightings only, and never another person's details."""
    case = _own_case(reference, x_case_token, user)
    confirmed = db.rows(
        "SELECT source, seen_at, place, lat, lon, reviewed_at FROM sightings "
        "WHERE case_id = ? AND status = 'confirmed' ORDER BY COALESCE(seen_at, created_at) DESC", case["id"],
    )
    pending = db.row(
        "SELECT COUNT(*) AS n FROM sightings WHERE case_id = ? AND status = 'pending'", case["id"]
    )["n"]
    fields = ("reference", "kind", "status", "name", "place", "created_at", "updated_at")
    return {k: case[k] for k in fields} | {"confirmed_sightings": confirmed, "being_reviewed": pending}


@router.delete("/track/{reference}", dependencies=[rate_limit("track", 60, 300)])
def withdraw(reference: str, user: MaybeUser, x_case_token: CaseToken = None) -> dict:
    """A reporter can withdraw at any time. Face data is deleted immediately."""
    case = _own_case(reference, x_case_token, user)
    _close(case["id"], "withdrawn")
    service.delete_case_media(case["id"])
    return {"status": "withdrawn"}


def _close(case_id: int, status: str) -> None:
    stamp = db.now()
    case = db.row("SELECT * FROM cases WHERE id = ?", case_id)
    if status in ("reunited", "closed") and case["status"] == "open":
        notify(case["user_id"], "Reunited" if status == "reunited" else "Your report was closed",
               f"{service.case_label(case)} ({case['reference']})", "/account")
    db.update("cases", case_id, status=status, closed_at=stamp, updated_at=stamp)
    db.execute(
        "UPDATE sightings SET status = 'rejected', reviewed_at = ? "
        "WHERE status = 'pending' AND (case_id = ? OR matched_case_id = ?)", stamp, case_id, case_id,
    )
    resolve(f"match:{case_id}")
    resolve(f"case:{case_id}")


@router.get("/cases")
def list_cases(
    user: Viewer,
    status: Literal["open", "closed", "all"] = "open",
    kind: Literal["missing", "found"] | None = None, q: str = "",
) -> list[dict]:
    reviewer = allows(user["role"], "cases.review")
    if not reviewer:
        status = "open"
    condition = {"open": "c.status = 'open'", "closed": "c.status NOT IN ('open', 'draft')",
                 "all": "c.status != 'draft'"}[status]
    pattern = "%" + q.replace("%", "").replace("_", "") + "%"
    found = db.rows(
        "SELECT c.id, c.reference, c.kind, c.status, c.name, c.age, c.gender, c.place, c.clothing, "  # noqa: S608
        "c.created_at, (SELECT path FROM case_photos WHERE case_id = c.id LIMIT 1) AS photo, "
        "(SELECT COUNT(*) FROM sightings s JOIN cases o ON o.id = s.case_id WHERE s.status = 'pending' "
        " AND (s.case_id = c.id OR s.matched_case_id = c.id)) AS pending "
        f"FROM cases c WHERE {condition} AND (? IS NULL OR c.kind = ?) AND "
        "(COALESCE(c.name,'') || c.reference || COALESCE(c.place,'') || COALESCE(c.clothing,'')) LIKE ? "
        "ORDER BY pending DESC, c.id DESC LIMIT 200", kind, kind, pattern,
    )
    return found if reviewer else [case | {"pending": 0} for case in found]


def _case_detail(case_id: int) -> dict:
    case = db.row("SELECT * FROM cases WHERE id = ? AND status != 'draft'", case_id)
    if case is None:
        raise HTTPException(404, "Report not found")
    del case["token_hash"], case["user_id"]
    case["photos"] = db.rows("SELECT id, path, quality FROM case_photos WHERE case_id = ?", case_id)
    case["sightings"] = db.rows(
        "SELECT s.*, cam.name AS camera_name, o.id AS other_id, o.reference AS other_reference, "
        "o.name AS other_name, o.contact_name AS other_contact, o.contact_phone AS other_phone, "
        "(SELECT path FROM case_photos WHERE case_id = o.id LIMIT 1) AS other_photo "
        "FROM sightings s LEFT JOIN cameras cam ON cam.id = s.camera_id "
        "LEFT JOIN cases o ON o.id = CASE WHEN s.case_id = ? THEN s.matched_case_id ELSE s.case_id END "
        "WHERE s.case_id = ? OR s.matched_case_id = ? "
        "ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END, s.score DESC",
        case_id, case_id, case_id,
    )
    return case


@router.get("/cases/{case_id}")
def get_case(case_id: int, user: Viewer) -> dict:
    case = _case_detail(case_id)
    if allows(user["role"], "cases.review"):
        return case
    if case["status"] != "open":
        raise HTTPException(404, "Report not found")
    return {k: v for k, v in case.items() if k not in REVIEW_ONLY} | {"sightings": []}


class Tip(BaseModel):
    place: str = Field(min_length=1, max_length=120)
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    note: str | None = Field(None, max_length=300)


@router.post("/cases/{case_id}/tips", status_code=201, dependencies=[rate_limit("tip", 30, 600)])
def add_tip(case_id: int, body: Tip, user: Viewer) -> dict:
    """Someone on the ground thinks they saw this person. It waits for review like a computer match."""
    case = db.row("SELECT * FROM cases WHERE id = ? AND status = 'open'", case_id)
    if case is None:
        raise HTTPException(404, "Report not found")
    stamp = db.now()
    db.insert("sightings", case_id=case_id, source="report", strength="possible", score=0, seen_at=stamp,
              place=body.place, lat=body.lat, lon=body.lon, note=body.note, reported_by=user["name"],
              created_at=stamp)
    raise_alert("lost_person", "warning", f"{user['name']} may have seen {service.case_label(case)}",
                key=f"match:{case_id}", detail=body.place, link=f"/lost-found?case={case_id}")
    log(user, "reported a sighting", case["reference"])
    return {"status": "sent"}


class CaseUpdate(BaseModel):
    status: Literal["open", "reunited", "closed"] | None = None
    staff_notes: str | None = Field(None, max_length=2000)


@router.patch("/cases/{case_id}")
def update_case(case_id: int, body: CaseUpdate, user: Reviewer) -> dict:
    case = _case_detail(case_id)
    if body.staff_notes is not None:
        db.update("cases", case_id, staff_notes=body.staff_notes, updated_at=db.now())
    if body.status in ("reunited", "closed"):
        _close(case_id, body.status)
        if body.status == "reunited":
            # A confirmed report match means the other family's case is solved too.
            for item in case["sightings"]:
                if item["status"] == "confirmed" and item["other_id"]:
                    _close(item["other_id"], "reunited")
    elif body.status == "open":
        if not case["photos"]:
            raise HTTPException(409, "The photos were already deleted. Please create a new report.")
        db.update("cases", case_id, status="open", closed_at=None, updated_at=db.now())
        service.compare_reports(case_id)
    if body.status:
        log(user, f"marked a report as {body.status}", case["reference"])
    return _case_detail(case_id)


@router.post("/cases/{case_id}/photos", status_code=201, dependencies=[require("cases.review")])
def add_photo(
    case_id: int, photo: Annotated[UploadFile, File()], face_index: Annotated[int, Form()] = 0
) -> dict:
    case = _case_detail(case_id)
    if case["status"] != "open":
        raise HTTPException(409, "This report is closed")
    if len(case["photos"]) >= MAX_PHOTOS:
        raise HTTPException(409, f"A report can hold {MAX_PHOTOS} photos")
    try:
        service.add_photo(case_id, _read(photo), face_index)
    except service.PhotoError as error:
        raise HTTPException(422, str(error)) from error
    service.compare_reports(case_id)
    return _case_detail(case_id)


class Review(BaseModel):
    status: Literal["confirmed", "rejected", "pending"]


@router.patch("/sightings/{sighting_id}")
def review(sighting_id: int, body: Review, user: Reviewer) -> dict:
    sighting = db.row("SELECT * FROM sightings WHERE id = ?", sighting_id)
    if sighting is None:
        raise HTTPException(404, "Sighting not found")
    db.update("sightings", sighting_id, status=body.status, reviewed_at=db.now())
    case = db.row("SELECT * FROM cases WHERE id = ?", sighting["case_id"])
    if body.status == "confirmed" and sighting["status"] != "confirmed":
        for case_id in {sighting["case_id"], sighting["matched_case_id"]} - {None}:
            own = db.row("SELECT * FROM cases WHERE id = ?", case_id)
            notify(own["user_id"], "A match was confirmed", f"{service.case_label(own)}. Staff will contact you.",
                   "/lost-found")
    log(user, f"marked a match as {body.status}", case["reference"])
    waiting = db.row(
        "SELECT 1 FROM sightings WHERE case_id = ? AND status = 'pending'", sighting["case_id"]
    )
    if not waiting:
        resolve(f"match:{sighting['case_id']}")
    return _case_detail(sighting["case_id"])
