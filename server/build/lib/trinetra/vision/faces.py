"""Face detection (YuNet), quality checks and matching (SFace)."""

from dataclasses import dataclass

import cv2
import numpy as np

from ..config import get_settings
from .models import store

MAX_SIDE = 1600
MIN_FACE = 24  # px between the outer edges of a face; smaller faces give unreliable matches


@dataclass
class Face:
    box: tuple[int, int, int, int]
    embedding: np.ndarray  # unit length
    quality: float  # 0..1
    issues: list[str]


def _detector(path: str):
    return cv2.FaceDetectorYN.create(path, "", (320, 320), score_threshold=0.7, nms_threshold=0.3, top_k=500)


def _embedder(path: str):
    return cv2.FaceRecognizerSF.create(path, "")


def _embed(net, aligned: np.ndarray) -> np.ndarray:
    # Adding the mirrored face makes the embedding steadier against pose and lighting.
    total = net.feature(aligned)[0] + net.feature(cv2.flip(aligned, 1))[0]
    return total / np.linalg.norm(total)


def _assess(row: np.ndarray, aligned: np.ndarray) -> tuple[float, list[str]]:
    issues = []
    width = min(row[2], row[3])
    size = float(np.clip((width - MIN_FACE) / (100 - MIN_FACE), 0, 1))
    if width < 50:
        issues.append("small")
    grey = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
    sharp = float(np.clip(cv2.Laplacian(grey, cv2.CV_64F).var() / 300, 0, 1))
    if sharp < 0.2:
        issues.append("blurry")
    if not 45 <= grey.mean() <= 210:
        issues.append("lighting")
    right_eye, left_eye, nose = row[4:6], row[6:8], row[8:10]
    eye_gap = np.linalg.norm(left_eye - right_eye) + 1e-6
    turn = abs((nose - (left_eye + right_eye) / 2) @ (left_eye - right_eye)) / eye_gap**2
    front = float(np.clip(1 - turn / 0.6, 0, 1))
    if front < 0.4:
        issues.append("turned")
    return round(0.4 * size + 0.3 * sharp + 0.3 * front, 3), issues


def find_faces(image: np.ndarray) -> list[Face]:
    """Every usable face in the picture, best quality first."""
    scale = min(1.0, MAX_SIDE / max(image.shape[:2]))
    work = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else image
    faces = []
    with store.lock:
        detector = store.get("face_detector", _detector)
        detector.setInputSize((work.shape[1], work.shape[0]))
        _, rows = detector.detect(work)
        if rows is None:
            return []
        embedder = store.get("face_embedder", _embedder)
        for row in rows:
            if min(row[2], row[3]) < MIN_FACE:
                continue
            aligned = embedder.alignCrop(work, row)
            quality, issues = _assess(row, aligned)
            x, y, w, h = (int(v / scale) for v in row[:4])
            faces.append(Face((x, y, w, h), _embed(embedder, aligned), quality, issues))
    return sorted(faces, key=lambda f: f.quality, reverse=True)


def crop(image: np.ndarray, face: Face, margin: float = 0.6, size: int = 224) -> np.ndarray:
    x, y, w, h = face.box
    half = int(max(w, h) * (0.5 + margin))
    cx, cy = x + w // 2, y + h // 2
    y0, x0 = max(0, cy - half), max(0, cx - half)
    patch = image[y0 : cy + half, x0 : cx + half]
    scale = size / max(patch.shape[:2])
    return cv2.resize(patch, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)


def similarity(references: list[np.ndarray], embedding: np.ndarray) -> float:
    """Best single photo, lifted slightly when several photos of the same person agree."""
    scores = np.sort(np.stack(references) @ embedding)[::-1]
    return float(0.75 * scores[0] + 0.25 * scores[:3].mean())


def strength(score: float) -> str | None:
    settings = get_settings()
    if score >= settings.face_match_strong:
        return "strong"
    return "possible" if score >= settings.face_match_possible else None


class FaceTracks:
    """Joins the same face across frames so one person gives one result, not one per frame."""

    JOIN = 0.5

    def __init__(self) -> None:
        self.tracks: list[dict] = []

    def add(self, image: np.ndarray, second: float, faces: list[Face]) -> None:
        used: set[int] = set()
        for face in faces:
            scores = [-1.0 if i in used else float(t["mean"] @ face.embedding) for i, t in enumerate(self.tracks)]
            best = int(np.argmax(scores)) if scores else -1
            if best >= 0 and scores[best] >= self.JOIN:
                track = self.tracks[best]
                track["sum"] = track["sum"] + face.embedding * face.quality
                track["last"] = second
                if face.quality > track["quality"]:
                    track.update(quality=face.quality, crop=crop(image, face))
            else:
                best = len(self.tracks)
                track = {
                    "sum": face.embedding * max(face.quality, 0.01),
                    "first": second,
                    "last": second,
                    "quality": face.quality,
                    "crop": crop(image, face),
                }
                self.tracks.append(track)
            track["mean"] = track["sum"] / np.linalg.norm(track["sum"])
            used.add(best)
