"""People counting, heatmap, crowd level and movement."""

import cv2
import numpy as np

from .detector import Boxes, detect

LEVELS = ("low", "moderate", "high", "critical")
# People per square metre. Above about 4 people per m² a crowd stops moving freely.
_DENSITY_LIMITS = (1.0, 2.5, 4.0)
# Share of the picture covered by people, used only when the visible ground area is unknown.
_COVER_LIMITS = (0.15, 0.35, 0.60)
HEAT_WIDTH = 160


def count_people(image: np.ndarray, detail: str = "standard") -> Boxes:
    return detect("people", image, threshold=0.2, class_ids=(0,), detail=detail)


def coverage(boxes: Boxes, shape: tuple[int, ...]) -> float:
    """Share of the frame covered by at least one person box."""
    scale = HEAT_WIDTH / shape[1]
    mask = np.zeros((max(1, int(shape[0] * scale)), HEAT_WIDTH), np.uint8)
    for x, y, w, h in (boxes.xywh * scale).astype(int):
        cv2.rectangle(mask, (x, y), (x + w, y + h), 1, -1)
    return float(mask.mean())


def crowd_level(people: float, cover: float, area_m2: float | None) -> dict:
    if area_m2:
        density = people / area_m2
        return {
            "level": LEVELS[int(np.searchsorted(_DENSITY_LIMITS, density, "right"))],
            "density": round(density, 2),
            "basis": "density",
        }
    return {
        "level": LEVELS[int(np.searchsorted(_COVER_LIMITS, cover, "right"))],
        "density": None,
        "basis": "coverage",
    }


class Heatmap:
    """Adds up where people stand over all sampled frames, on a small grid."""

    def __init__(self, shape: tuple[int, ...]) -> None:
        self.scale = HEAT_WIDTH / shape[1]
        self.grid = np.zeros((max(1, int(shape[0] * self.scale)), HEAT_WIDTH), np.float32)

    def add(self, boxes: Boxes) -> None:
        for x, y, w, h in boxes.xywh * self.scale:
            # The feet mark the spot a person occupies better than the middle of the body.
            col = int(np.clip(x + w / 2, 0, self.grid.shape[1] - 1))
            row = int(np.clip(y + h * 0.9, 0, self.grid.shape[0] - 1))
            self.grid[row, col] += 1

    def render(self, image: np.ndarray) -> np.ndarray:
        heat = cv2.GaussianBlur(self.grid, (0, 0), HEAT_WIDTH / 32)
        heat = heat / heat.max() if heat.max() > 0 else heat
        heat = cv2.resize(heat, (image.shape[1], image.shape[0]))
        colour = cv2.applyColorMap((heat * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)
        alpha = (np.clip(heat * 1.6, 0, 0.65))[..., None]
        return (image * (1 - alpha) + colour * alpha).astype(np.uint8)


_DIRECTIONS = ("right", "down", "left", "up")


def movement(first: np.ndarray, second: np.ndarray, seconds: float) -> dict | None:
    """Main direction of travel in the picture between two close frames, and how much moves against it.

    Works for a fixed camera. A camera that pans makes the whole scene seem to move.
    """
    width = 320
    size = (width, max(16, int(first.shape[0] * width / first.shape[1])))
    a, b = (cv2.cvtColor(cv2.resize(f, size), cv2.COLOR_BGR2GRAY) for f in (first, second))
    flow = cv2.calcOpticalFlowFarneback(a, b, None, 0.5, 3, 15, 3, 5, 1.2, 0)
    speed = np.linalg.norm(flow, axis=2)
    moving = speed > 0.4
    if moving.mean() < 0.02 or seconds <= 0:
        return None
    vectors = flow[moving]
    weights = speed[moving]
    quarter = np.round(np.arctan2(vectors[:, 1], vectors[:, 0]) / (np.pi / 2)).astype(int) % 4
    share = np.bincount(quarter, weights, minlength=4) / weights.sum()
    main = int(share.argmax())
    return {
        "direction": _DIRECTIONS[main],
        "share": float(share[main]),
        "against": float(share[(main + 2) % 4]),
        "speed": float(np.median(weights) / width / seconds),  # frame widths per second
        "moving": float(moving.mean()),
    }
