"""Matching missing people against found people, footage and cameras.

The system only ever suggests matches. A staff member confirms or rejects each one.
"""

from dataclasses import dataclass

import cv2
import numpy as np

from .. import db, media
from ..vision.faces import Face, find_faces, limit_size
from .alerts import raise_alert

# Cosine similarity. Measured on the test photos, the same person scored 0.61 and
# above and different people 0.13 and below. Crowd footage is harder, so matches
# from 0.40 are still shown, labelled "possible".
POSSIBLE = 0.40
STRONG = 0.55
PHOTO_SIDE = 1600
MIN_FACE = 40


class PhotoError(ValueError):
    """The photo cannot be used; the message says what to do instead."""


@dataclass
class Match:
    face: Face
    case_id: int
    score: float


def strength(score: float) -> str:
    return "strong" if score >= STRONG else "possible"


def photo_quality(face: Face) -> str:
    if min(face.w, face.h) < 60 or face.sharpness < 60 or face.score < 0.8:
        return "poor"
    return "good" if min(face.w, face.h) >= 100 and face.sharpness >= 150 else "fair"


def inspect_photo(data: bytes) -> tuple[np.ndarray, list[Face]]:
    image = limit_size(media.decode_image(data), PHOTO_SIDE)
    faces = find_faces(image, MIN_FACE)
    if not faces:
        raise PhotoError("No clear face found. Use a photo where the face is visible and well lit.")
    return image, faces


def crop_face(image: np.ndarray, face: Face, margin: float = 0.45) -> np.ndarray:
    pad = int(max(face.w, face.h) * margin)
    top, left = max(face.y - pad, 0), max(face.x - pad, 0)
    crop = image[top : face.y + face.h + pad, left : face.x + face.w + pad]
    return limit_size(crop, 320)


def add_photo(case_id: int, data: bytes, face_index: int = 0) -> str:
    """Store only the chosen face, so bystanders in the photo are not kept."""
    image, faces = inspect_photo(data)
    if not 0 <= face_index < len(faces):
        raise PhotoError("That face is not in the photo. Please choose the face again.")
    face = faces[face_index]
    quality = photo_quality(face)
    path = media.save_image(crop_face(image, face), "cases", quality=90)
    db.insert(
        "case_photos", case_id=case_id, path=path, quality=quality,
        embedding=face.embedding.tobytes(),
    )
    return quality


def _gallery(kind: str | None) -> tuple[np.ndarray, np.ndarray]:
    found = db.connect().execute(
        "SELECT p.case_id, p.embedding FROM case_photos p JOIN cases c ON c.id = p.case_id "
        "WHERE c.status = 'open' AND (? IS NULL OR c.kind = ?)", (kind, kind),
    ).fetchall()
    ids = np.array([r["case_id"] for r in found], np.int64)
    if not found:
        return ids, np.empty((0, 128), np.float32)
    return ids, np.stack([np.frombuffer(r["embedding"], np.float32) for r in found])


class Matcher:
    """Open cases of one kind, held in memory for the length of one analysis."""

    def __init__(self, kind: str = "missing") -> None:
        self.case_ids, self.vectors = _gallery(kind)

    def __len__(self) -> int:
        return len(set(self.case_ids.tolist()))

    def match(self, faces: list[Face]) -> list[Match]:
        """Best case per face, and best face per case: nobody is in two places at once."""
        if not faces or not len(self.case_ids):
            return []
        scores = np.stack([f.embedding for f in faces]) @ self.vectors.T
        pairs = [
            Match(faces[i], int(self.case_ids[j]), float(scores[i, j]))
            for i, j in zip(*np.where(scores >= POSSIBLE), strict=True)
        ]
        pairs.sort(key=lambda match: -match.score)
        used_faces, used_cases, best = set(), set(), []
        for match in pairs:
            if id(match.face) in used_faces or match.case_id in used_cases:
                continue
            used_faces.add(id(match.face))
            used_cases.add(match.case_id)
            best.append(match)
        return best


def case_label(case: dict) -> str:
    return case["name"] or f"{case['kind']} person {case['reference']}"


def _announce(case_id: int, score: float, where: str) -> None:
    case = db.row("SELECT * FROM cases WHERE id = ?", case_id)
    raise_alert(
        "lost_person", "critical" if score >= STRONG else "warning",
        f"{strength(score).capitalize()} match for {case_label(case)}",
        key=f"match:{case_id}", detail=f"{where}. Please review before contacting the family.",
        link=f"/lost-found?case={case_id}",
    )


def compare_reports(case_id: int) -> int:
    """Compare a new report with every open report of the opposite kind."""
    case = db.row("SELECT * FROM cases WHERE id = ?", case_id)
    other_kind = "found" if case["kind"] == "missing" else "missing"
    ids, vectors = _gallery(other_kind)
    own = db.connect().execute(
        "SELECT embedding FROM case_photos WHERE case_id = ?", (case_id,)
    ).fetchall()
    if not own or not len(ids):
        return 0
    mine = np.stack([np.frombuffer(r["embedding"], np.float32) for r in own])
    scores = (mine @ vectors.T).max(axis=0)
    created = 0
    for other_id in np.unique(ids):
        score = float(scores[ids == other_id].max())
        if score < POSSIBLE:
            continue
        missing_id, found_id = (
            (case_id, int(other_id)) if case["kind"] == "missing" else (int(other_id), case_id)
        )
        known = db.row(
            "SELECT id, score FROM sightings WHERE case_id = ? AND matched_case_id = ?",
            missing_id, found_id,
        )
        if known:
            if score > known["score"]:
                db.update("sightings", known["id"], score=score, strength=strength(score))
            continue
        found = db.row("SELECT * FROM cases WHERE id = ?", found_id)
        db.insert(
            "sightings", case_id=missing_id, source="report", matched_case_id=found_id,
            score=score, strength=strength(score), seen_at=found["seen_at"],
            place=found["place"], lat=found["lat"], lon=found["lon"], created_at=db.now(),
        )
        _announce(missing_id, score, f"Matches found-person report {found['reference']}")
        created += 1
    return created


def draw_match(image: np.ndarray, face: Face) -> np.ndarray:
    marked = image.copy()
    corner = (face.x + face.w, face.y + face.h)
    cv2.rectangle(marked, (face.x, face.y), corner, (22, 115, 249), 3)
    return limit_size(marked, 960)


class SightingTracker:
    """Joins matches in neighbouring frames into one sighting per appearance."""

    def __init__(self, gap_seconds: float, **details) -> None:
        self.gap = gap_seconds
        self.details = details  # columns shared by every sighting, such as place
        self.active: dict[int, dict] = {}
        self.finished: list[dict] = []

    def add(self, seconds: float, image: np.ndarray, matches: list[Match]) -> None:
        for match in matches:
            current = self.active.get(match.case_id)
            if current and seconds - current["end"] > self.gap:
                self.finished.append(self.active.pop(match.case_id))
                current = None
            if current is None:
                current = self.active[match.case_id] = {
                    "case_id": match.case_id, "start": seconds, "frames": 0, "score": 0.0,
                }
            current["end"] = seconds
            current["frames"] += 1
            if match.score > current["score"]:
                current["score"] = match.score
                current["snapshot"] = draw_match(image, match.face)
                current["face"] = crop_face(image, match.face)

    def save(self, seen_at_for=lambda seconds: None) -> list[int]:
        saved = []
        for item in [*self.finished, *self.active.values()]:
            # The case may have been closed while the footage was being analysed.
            if not db.row("SELECT 1 FROM cases WHERE id = ? AND status = 'open'", item["case_id"]):
                continue
            saved.append(db.insert(
                "sightings", case_id=item["case_id"], score=item["score"],
                strength=strength(item["score"]), frames=item["frames"],
                start_seconds=item["start"], end_seconds=item["end"],
                seen_at=seen_at_for(item["start"]),
                snapshot=media.save_image(item["snapshot"], "sightings"),
                face=media.save_image(item["face"], "sightings"),
                created_at=db.now(), **self.details,
            ))
            place = self.details.get("place")
            _announce(item["case_id"], item["score"], f"Seen at {place}" if place else "Seen in footage")
        self.active.clear()
        self.finished.clear()
        return saved


def delete_case_media(case_id: int) -> None:
    """Remove a case's face data. The case row stays as a record without biometrics."""
    for photo in db.rows("SELECT path FROM case_photos WHERE case_id = ?", case_id):
        media.delete_media(photo["path"])
    db.execute("DELETE FROM case_photos WHERE case_id = ?", case_id)
    for sighting in db.rows("SELECT id, snapshot, face FROM sightings WHERE case_id = ?", case_id):
        media.delete_media(sighting["snapshot"], sighting["face"])
        db.update("sightings", sighting["id"], snapshot=None, face=None)
