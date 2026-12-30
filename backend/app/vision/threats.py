"""Weapons, fire and fighting, found by matching images against text prompts.

Weapons: OWL-ViT (Apache-2.0) returns boxes. Fire and fighting: CLIP (MIT) scores
the whole frame. Both only suggest where a person should look; see docs/models.md
for the measured scores behind these thresholds.
"""

import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from ..config import get_settings
from .models import model_path
from .runtime import pool
from .worker import isolated

MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)
WEAPON_THRESHOLD = 0.28
SCENE_THRESHOLDS = {"fire": 0.9, "fighting": 0.75}


@dataclass(frozen=True)
class Threat:
    kind: str  # firearm, knife, fire or fighting
    score: float
    box: tuple[int, int, int, int] | None = None


@lru_cache
def _prompts() -> dict[str, np.ndarray]:
    with np.load(Path(__file__).with_name("prompts.npz")) as data:
        return {key: data[key] for key in data.files}


def _session(name: str):
    import onnxruntime as ort  # heavy, and only the helper process needs it

    options = ort.SessionOptions()
    options.intra_op_num_threads = get_settings().inference_threads
    options.enable_cpu_mem_arena = False
    path = str(model_path(name))
    return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def _tensor(image: np.ndarray, size: int) -> np.ndarray:
    resized = cv2.resize(image, (size, size), interpolation=cv2.INTER_AREA)
    rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB).astype(np.float32) / 255
    return ((rgb - MEAN) / STD).transpose(2, 0, 1)[None]


def _square_views(image: np.ndarray) -> list[tuple[np.ndarray, int, int]]:
    """The whole frame padded to a square, plus overlapping square tiles of wide or tall frames.

    Squashing a wide frame into the model's square input distorts objects enough to miss them,
    and tiles keep a distant weapon large enough to see. Returns (view, x offset, y offset).
    """
    height, width = image.shape[:2]
    short, long = min(height, width), max(height, width)
    whole = cv2.copyMakeBorder(image, 0, long - height, 0, long - width, cv2.BORDER_CONSTANT, value=(114,) * 3)
    views = [(whole, 0, 0)]
    if long >= 1.2 * short:
        for offset in np.linspace(0, long - short, max(2, math.ceil(long / short))).astype(int):
            if width > height:
                views.append((image[:, offset:offset + short], int(offset), 0))
            else:
                views.append((image[offset:offset + short], 0, int(offset)))
    return views


@isolated
def find_weapons(image: np.ndarray) -> list[Threat]:
    found = [hit for view, x, y in _square_views(image) for hit in _weapons_in(view, x, y)]
    if not found:
        return []
    kept = cv2.dnn.NMSBoxes([f[2] for f in found], [f[1] for f in found], WEAPON_THRESHOLD, 0.3)
    return [Threat(found[i][0], found[i][1], tuple(found[i][2])) for i in np.array(kept).flatten()]


def _weapons_in(view: np.ndarray, left: int, top_edge: int) -> list[tuple[str, float, list[int]]]:
    prompts = _prompts()
    ids, groups = prompts["weapon_ids"], prompts["weapon_groups"]
    with pool.use("weapon_detector") as session:
        logits, boxes = session.run(
            ["logits", "pred_boxes"],
            {
                "input_ids": ids,
                "attention_mask": (ids > 0).astype(np.int64),
                "pixel_values": _tensor(view, 768),
            },
        )
    scores = 1 / (1 + np.exp(-logits[0]))
    best = scores.argmax(axis=1)
    top = scores[np.arange(len(best)), best]
    size = view.shape[0]
    found: list[tuple[str, float, list[int]]] = []
    for index in np.flatnonzero((top >= WEAPON_THRESHOLD) & (groups[best] != "other")):
        cx, cy, w, h = boxes[0][index] * size
        box = [int(max(cx - w / 2, 0)) + left, int(max(cy - h / 2, 0)) + top_edge, int(w), int(h)]
        found.append((str(groups[best[index]]), float(top[index]), box))
    return found


def scene_scores(image: np.ndarray) -> dict[str, float]:
    prompts = _prompts()
    with pool.use("scene_classifier") as session:
        vector = session.run(["image_embeds"], {"pixel_values": _tensor(image, 224)})[0][0]
    logits = 100 * (prompts["scene_vectors"] @ (vector / np.linalg.norm(vector)))
    weights = np.exp(logits - logits.max())
    weights /= weights.sum()
    return {
        str(group): float(weights[prompts["scene_groups"] == group].sum())
        for group in np.unique(prompts["scene_groups"])
    }


@isolated
def find_scene_threats(image: np.ndarray) -> list[Threat]:
    scores = scene_scores(image)
    return [Threat(k, scores[k]) for k, limit in SCENE_THRESHOLDS.items() if scores[k] >= limit]


pool.register("weapon_detector", lambda: _session("weapon_detector"))
pool.register("scene_classifier", lambda: _session("scene_classifier"))
