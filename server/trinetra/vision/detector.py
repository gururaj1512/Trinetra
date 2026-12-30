"""YOLOX detection through OpenCV, with optional tiling so small, distant people are not missed."""

from dataclasses import dataclass
from functools import lru_cache

import cv2
import numpy as np

from .models import store

INPUT = 416
TILES = {"fast": 1, "standard": 2, "dense": 3}
_OVERLAP = 0.2
_EDGE = 4  # px: a box touching a tile's inner edge is a cut-off person that the next tile sees whole


@dataclass(frozen=True)
class Boxes:
    xywh: np.ndarray  # (n, 4) in image pixels
    scores: np.ndarray  # (n,)
    classes: np.ndarray  # (n,)

    def __len__(self) -> int:
        return len(self.scores)


@lru_cache(maxsize=1)
def _grid() -> tuple[np.ndarray, np.ndarray]:
    cells, strides = [], []
    for stride in (8, 16, 32):
        n = INPUT // stride
        y, x = np.mgrid[:n, :n]
        cells.append(np.stack([x, y], -1).reshape(-1, 2))
        strides.append(np.full((n * n, 1), stride))
    return np.concatenate(cells).astype(np.float32), np.concatenate(strides).astype(np.float32)


def _run(model: str, image: np.ndarray, threshold: float, class_ids: tuple[int, ...]) -> np.ndarray:
    """Return rows of x, y, w, h, score, class for one image or tile."""
    h, w = image.shape[:2]
    ratio = min(INPUT / h, INPUT / w)
    resized = cv2.resize(image, (max(1, int(w * ratio)), max(1, int(h * ratio))))
    canvas = np.full((INPUT, INPUT, 3), 114, np.uint8)
    canvas[: resized.shape[0], : resized.shape[1]] = resized
    with store.lock:
        net = store.get(model, cv2.dnn.readNet)
        net.setInput(canvas.transpose(2, 0, 1)[None].astype(np.float32))
        out = net.forward()[0]
    class_scores = out[:, 4:5] * out[:, [5 + c for c in class_ids]]
    best = class_scores.argmax(1)
    scores = class_scores[np.arange(len(out)), best]
    keep = scores > threshold
    cells, strides = _grid()
    centre = (out[keep, :2] + cells[keep]) * strides[keep]
    size = np.exp(out[keep, 2:4]) * strides[keep]
    classes = np.asarray(class_ids)[best[keep]]
    return np.column_stack([(centre - size / 2) / ratio, size / ratio, scores[keep], classes])


def _tiles(width: int, height: int, n: int):
    tile_w = int(width / (n - (n - 1) * _OVERLAP))
    tile_h = int(height / (n - (n - 1) * _OVERLAP))
    for row in range(n):
        for col in range(n):
            x = min(int(col * tile_w * (1 - _OVERLAP)), width - tile_w)
            y = min(int(row * tile_h * (1 - _OVERLAP)), height - tile_h)
            yield x, y, tile_w, tile_h


def detect(
    model: str,
    image: np.ndarray,
    threshold: float,
    class_ids: tuple[int, ...] = (0,),
    detail: str = "standard",
    nms_iou: float = 0.55,
) -> Boxes:
    height, width = image.shape[:2]
    rows = [_run(model, image, threshold, class_ids)]
    n = TILES[detail]
    if n > 1:
        for x, y, tw, th in _tiles(width, height, n):
            found = _run(model, image[y : y + th, x : x + tw], threshold, class_ids)
            right, bottom = found[:, 0] + found[:, 2], found[:, 1] + found[:, 3]
            cut = (
                ((found[:, 0] < _EDGE) & (x > 0))
                | ((found[:, 1] < _EDGE) & (y > 0))
                | ((right > tw - _EDGE) & (x + tw < width))
                | ((bottom > th - _EDGE) & (y + th < height))
            )
            found = found[~cut]
            found[:, :2] += (x, y)
            rows.append(found)
    merged = np.concatenate(rows)
    if len(merged):
        kept = cv2.dnn.NMSBoxesBatched(
            merged[:, :4].tolist(),
            merged[:, 4].tolist(),
            merged[:, 5].astype(int).tolist(),
            threshold,
            nms_iou,
        )
        merged = merged[np.asarray(kept, int).reshape(-1)]
    return Boxes(merged[:, :4], merged[:, 4], merged[:, 5].astype(int))
