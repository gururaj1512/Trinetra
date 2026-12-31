"""Face detection (YuNet, MIT) and face embeddings (SFace, Apache-2.0)."""

from dataclasses import dataclass

import cv2
import numpy as np

from ..config import get_settings
from .models import model_path
from .runtime import pool
from .worker import isolated

EMBEDDING_SIZE = 128


@dataclass
class Face:
    x: int
    y: int
    w: int
    h: int
    score: float
    embedding: np.ndarray | None = None
    sharpness: float = 0.0
    raw: np.ndarray | None = None


class FaceModels:
    def __init__(self) -> None:
        cv2.setNumThreads(get_settings().inference_threads)
        self.detector = cv2.FaceDetectorYN.create(
            str(model_path("face_detector")), "", (320, 320), 0.7, 0.3, 5000
        )
        self.embedder = cv2.FaceRecognizerSF.create(str(model_path("face_embedder")), "")


def limit_size(image: np.ndarray, side: int) -> np.ndarray:
    scale = side / max(image.shape[:2])
    if scale >= 1:
        return image
    return cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)


@isolated
def find_faces(image: np.ndarray, min_size: int = 24) -> list[Face]:
    """Detect faces and embed them, largest first."""
    with pool.use("faces") as models:
        height, width = image.shape[:2]
        models.detector.setInputSize((width, height))
        _, rows = models.detector.detect(image)
        faces = []
        for row in rows if rows is not None else []:
            x, y, w, h = (int(v) for v in row[:4])
            if min(w, h) < min_size:
                continue
            aligned = models.embedder.alignCrop(image, row)
            vector = models.embedder.feature(aligned).flatten().astype(np.float32)
            vector /= np.linalg.norm(vector) or 1.0
            grey = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
            sharpness = float(cv2.Laplacian(grey, cv2.CV_64F).var())
            faces.append(Face(x, y, w, h, float(row[-1]), vector.copy(), sharpness, row))
    return sorted(faces, key=lambda face: face.w * face.h, reverse=True)


pool.register("faces", FaceModels)
