"""Object detection with YOLOX (Apache-2.0, COCO classes) on ONNX Runtime."""

from dataclasses import dataclass

import cv2
import numpy as np

from ..config import get_settings
from .models import model_path
from .runtime import pool

PERSON = 0
# COCO has no firearm class. These are the only weapon-like classes it covers.
COCO_WEAPONS = {34: "baseball bat", 43: "knife", 76: "scissors"}
INPUT_SIZE = 640


@dataclass(frozen=True)
class Detection:
    x: float
    y: float
    w: float
    h: float
    score: float
    class_id: int


class YoloxDetector:
    def __init__(self) -> None:
        import onnxruntime as ort  # heavy, and only the helper process needs it

        options = ort.SessionOptions()
        options.intra_op_num_threads = get_settings().inference_threads
        options.enable_cpu_mem_arena = False  # return memory between runs
        self.session = ort.InferenceSession(
            str(model_path("person_detector")), options, providers=["CPUExecutionProvider"]
        )
        self.input_name = self.session.get_inputs()[0].name
        self.grid, self.strides = self._anchors()

    @staticmethod
    def _anchors() -> tuple[np.ndarray, np.ndarray]:
        grids, strides = [], []
        for stride in (8, 16, 32):
            size = INPUT_SIZE // stride
            ys, xs = np.meshgrid(np.arange(size), np.arange(size), indexing="ij")
            grids.append(np.stack((xs, ys), axis=2).reshape(-1, 2))
            strides.append(np.full((size * size, 1), stride))
        return np.concatenate(grids), np.concatenate(strides)

    def raw(self, image: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Return xywh boxes in image pixels, and per-class scores."""
        height, width = image.shape[:2]
        ratio = min(INPUT_SIZE / height, INPUT_SIZE / width)
        resized = cv2.resize(image, (round(width * ratio), round(height * ratio)))
        canvas = np.full((INPUT_SIZE, INPUT_SIZE, 3), 114, dtype=np.uint8)
        canvas[: resized.shape[0], : resized.shape[1]] = resized
        tensor = canvas.transpose(2, 0, 1)[None].astype(np.float32)
        output = self.session.run(None, {self.input_name: tensor})[0][0]
        centres = (output[:, :2] + self.grid) * self.strides
        sizes = np.exp(output[:, 2:4]) * self.strides
        boxes = np.concatenate((centres - sizes / 2, sizes), axis=1) / ratio
        return boxes, output[:, 4:5] * output[:, 5:]


def _tiles(width: int, height: int, grid: int) -> list[tuple[int, int, int, int]]:
    """Overlapping tiles that cover the image, plus the full frame for large subjects."""
    regions = [(0, 0, width, height)]
    if grid > 1:
        tile_w, tile_h = int(width / grid * 1.2), int(height / grid * 1.2)
        for row in range(grid):
            for col in range(grid):
                x = min(int(col * width / grid), width - tile_w)
                y = min(int(row * height / grid), height - tile_h)
                regions.append((max(x, 0), max(y, 0), tile_w, tile_h))
    return regions


def _is_fragment(box: np.ndarray, whole: np.ndarray) -> bool:
    """True when a tile found part of a subject the full frame already saw whole."""
    if not len(whole):
        return False
    overlap_w = np.minimum(box[0] + box[2], whole[:, 0] + whole[:, 2]) - np.maximum(box[0], whole[:, 0])
    overlap_h = np.minimum(box[1] + box[3], whole[:, 1] + whole[:, 3]) - np.maximum(box[1], whole[:, 1])
    covered = np.maximum(overlap_w, 0) * np.maximum(overlap_h, 0) / max(box[2] * box[3], 1)
    return bool((covered > 0.7).any())


def detect(
    image: np.ndarray, class_ids: set[int], threshold: float = 0.35, grid: int = 1
) -> list[Detection]:
    height, width = image.shape[:2]
    wanted = sorted(class_ids)
    boxes, scores, classes = [], [], []
    with pool.use("person_detector") as detector:
        for index, (x0, y0, w, h) in enumerate(_tiles(width, height, grid)):
            tile_boxes, tile_scores = detector.raw(image[y0 : y0 + h, x0 : x0 + w])
            subset = tile_scores[:, wanted]
            best = subset.argmax(axis=1)
            score = subset[np.arange(len(best)), best]
            keep = score >= threshold
            if index > 0:
                # Drop boxes cut by an inner tile edge; the neighbouring tile or
                # the full frame sees that subject whole.
                bx, by, bw, bh = tile_boxes.T
                keep &= (bx > 2) | (x0 == 0)
                keep &= (by > 2) | (y0 == 0)
                keep &= (bx + bw < w - 2) | (x0 + w >= width)
                keep &= (by + bh < h - 2) | (y0 + h >= height)
            boxes.append(tile_boxes[keep] + (x0, y0, 0, 0))
            scores.append(score[keep])
            classes.append(np.asarray(wanted)[best[keep]])
    all_boxes, all_scores = np.concatenate(boxes), np.concatenate(scores)
    all_classes = np.concatenate(classes)
    if not len(all_boxes):
        return []
    kept = cv2.dnn.NMSBoxesBatched(
        all_boxes.tolist(), all_scores.tolist(), all_classes.tolist(), threshold, 0.5
    )
    from_full_frame = np.arange(len(all_boxes)) < len(boxes[0])
    order = np.asarray(kept).flatten()
    whole = all_boxes[order[from_full_frame[order]]]
    return [
        Detection(*(float(v) for v in all_boxes[i]), float(all_scores[i]), int(all_classes[i]))
        for i in order
        if from_full_frame[i] or not _is_fragment(all_boxes[i], whole)
    ]


pool.register("person_detector", YoloxDetector)
