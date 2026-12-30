"""Crowd size and density.

Box detection is accurate when people are separate but misses most heads in a
packed crowd. DM-Count (MIT) is the reverse. Both run, and the scene decides.
DM-Count also sees heads in leaves, flowers and fences, so only the density next
to a detected person is counted.
"""

from dataclasses import dataclass

import cv2
import numpy as np

from ..config import get_settings
from .models import model_path
from .objects import PERSON, Detection, detect
from .runtime import pool
from .worker import isolated

TILE = 512
CELL = 8  # the model outputs one density value per 8x8 pixel cell
SPARSE_LIMIT = 30
DENSE_MINIMUM = 60
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)

LEVELS = ("low", "moderate", "high", "critical")
# People per square metre, used when the visible area is known. Movement becomes
# restricted near 4, and crowd-safety guidance treats 5 and above as dangerous.
DENSITY_STEPS = (2.0, 4.0, 5.0)
# People in view, used when it is not. This is only a relative indication.
COUNT_STEPS = (50, 200, 500)


@dataclass
class CrowdResult:
    people: int
    method: str  # "detection" or "density"
    level: str
    density: float | None  # people per square metre
    heat: np.ndarray  # people per grid cell
    boxes: list[Detection]


class DensityModel:
    def __init__(self) -> None:
        import onnxruntime as ort  # heavy, and only the helper process needs it

        options = ort.SessionOptions()
        options.intra_op_num_threads = get_settings().inference_threads
        options.enable_cpu_mem_arena = False
        self.session = ort.InferenceSession(
            str(model_path("crowd_density")), options, providers=["CPUExecutionProvider"]
        )
        self.input_name = self.session.get_inputs()[0].name

    def __call__(self, image: np.ndarray, side: int = 1024) -> np.ndarray:
        scale = side / max(image.shape[:2])
        image = cv2.resize(image, None, fx=scale, fy=scale)
        height, width = image.shape[:2]
        rows, cols = -(-height // TILE), -(-width // TILE)
        canvas = np.zeros((rows * TILE, cols * TILE, 3), np.uint8)
        canvas[:height, :width] = image
        step = TILE // CELL
        heat = np.zeros((rows * step, cols * step), np.float32)
        for row in range(rows):
            for col in range(cols):
                tile = canvas[row * TILE : (row + 1) * TILE, col * TILE : (col + 1) * TILE]
                rgb = cv2.cvtColor(tile, cv2.COLOR_BGR2RGB).astype(np.float32) / 255
                tensor = ((rgb - MEAN) / STD).transpose(2, 0, 1)[None]
                output = self.session.run(None, {self.input_name: tensor})[0][0, 0]
                heat[row * step : (row + 1) * step, col * step : (col + 1) * step] = output
        return np.maximum(heat[: -(-height // CELL), : -(-width // CELL)], 0)


def classify(people: int, area_m2: float | None) -> tuple[str, float | None]:
    density = people / area_m2 if area_m2 else None
    value, steps = (density, DENSITY_STEPS) if density is not None else (people, COUNT_STEPS)
    return LEVELS[sum(value >= step for step in steps)], density


def _boxes_to_heat(boxes: list[Detection], shape: tuple[int, ...]) -> np.ndarray:
    scale = 128 / max(shape[:2])
    heat = np.zeros((max(1, round(shape[0] * scale)), max(1, round(shape[1] * scale))), np.float32)
    for box in boxes:
        row = min(int((box.y + box.h / 2) * scale), heat.shape[0] - 1)
        col = min(int((box.x + box.w / 2) * scale), heat.shape[1] - 1)
        heat[max(row, 0), max(col, 0)] += 1
    return cv2.GaussianBlur(heat, (0, 0), 3) if boxes else heat


def _near_people(heat: np.ndarray, boxes: list[Detection], shape: tuple[int, ...]) -> np.ndarray:
    """Keep density within one body height of a detected person.

    In a packed crowd some people are always detected, and together these areas cover the crowd.
    """
    mask = np.zeros(heat.shape, np.uint8)
    scale = heat.shape[1] / shape[1]
    for box in boxes:
        left, top = (box.x - box.h) * scale, (box.y - box.h) * scale
        right, bottom = (box.x + box.w + box.h) * scale, (box.y + 2 * box.h) * scale
        cv2.rectangle(mask, (int(left), int(top)), (int(right), int(bottom)), 1, -1)
    return heat * mask


@isolated
def measure_crowd(image: np.ndarray, area_m2: float | None = None) -> CrowdResult:
    boxes = detect(image, {PERSON}, threshold=0.35, grid=3)
    with pool.use("crowd_density") as model:
        heat = _near_people(model(image), boxes, image.shape)
    estimate = float(heat.sum())
    if len(boxes) < SPARSE_LIMIT and estimate < DENSE_MINIMUM:
        people, method, heat = len(boxes), "detection", _boxes_to_heat(boxes, image.shape)
    else:
        people, method = max(round(estimate), len(boxes)), "density"
    level, density = classify(people, area_m2)
    return CrowdResult(people, method, level, density, heat, boxes)


def draw_heatmap(image: np.ndarray, heat: np.ndarray, peak: float | None = None) -> np.ndarray:
    """Overlay density. Pass one `peak` for a whole video so colours stay comparable."""
    smooth = cv2.GaussianBlur(heat, (0, 0), 1.5)
    limit = peak or max(float(smooth.max()), 0.05)
    scaled = (np.clip(smooth / limit, 0, 1) * 255).astype(np.uint8)
    scaled = cv2.resize(scaled, (image.shape[1], image.shape[0]))
    colours = cv2.applyColorMap(scaled, cv2.COLORMAP_TURBO)
    weight = (scaled.astype(np.float32) / 255 * 0.75)[..., None]
    return (image * (1 - weight) + colours * weight).astype(np.uint8)


POSITIONS = (("top", "middle", "bottom"), ("left", "centre", "right"))


def hotspots(heat: np.ndarray) -> list[dict]:
    """Thirds of the frame holding clearly more than an even share of the crowd."""
    total = float(heat.sum())
    if total < 10:
        return []
    found = []
    for r, band in enumerate(np.array_split(heat, 3, axis=0)):
        for c, cell in enumerate(np.array_split(band, 3, axis=1)):
            share = float(cell.sum()) / total
            if share >= 0.2:
                name = f"{POSITIONS[0][r]} {POSITIONS[1][c]}"
                found.append({"area": name, "share": round(share, 2)})
    return sorted(found, key=lambda item: -item["share"])


pool.register("crowd_density", DensityModel)
