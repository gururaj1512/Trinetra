"""Gun and blade detection. Every hit is a prompt for a person to look, never proof."""

import numpy as np

from .detector import Boxes, detect

LABELS = ("gun", "blade")
THRESHOLD = 0.4
CERTAIN = 0.65


def find_weapons(image: np.ndarray) -> Boxes:
    return detect("weapons", image, threshold=THRESHOLD, class_ids=(0, 1), detail="fast", nms_iou=0.5)
