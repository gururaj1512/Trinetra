import numpy as np

from app.vision.crowd import _near_people
from app.vision.objects import Detection


def test_density_far_from_every_person_is_not_counted():
    """The density model sees heads in leaves and flowers, so only density beside people counts."""
    heat = np.zeros((60, 80), np.float32)
    heat[30, 40] = 5  # beside a detected person
    heat[5, 5] = 200  # a tree
    person = Detection(x=300, y=200, w=30, h=60, score=0.9, class_id=0)
    assert _near_people(heat, [person], (480, 640)).sum() == 5
    assert _near_people(heat, [], (480, 640)).sum() == 0
