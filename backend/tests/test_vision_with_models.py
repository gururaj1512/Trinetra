"""Accuracy floor on openly licensed photos. See fixtures/SOURCES.md."""

import cv2
import numpy as np
import pytest

from app.services.lost_found import POSSIBLE, STRONG
from app.vision.crowd import classify, measure_crowd
from app.vision.faces import find_faces
from app.vision.threats import find_scene_threats, find_weapons

pytestmark = pytest.mark.usefixtures("settings")


def test_same_person_matches_and_different_people_do_not(image):
    a1, a2, b1, b2 = (
        find_faces(image(n))[0].embedding for n in ("person_a_1", "person_a_2", "person_b_1", "person_b_2")
    )
    assert a1 @ a2 > STRONG
    assert b1 @ b2 > STRONG
    assert max(a1 @ b1, a1 @ b2, a2 @ b1, a2 @ b2) < POSSIBLE - 0.1


def test_person_is_found_in_a_group_photo(image):
    target = find_faces(image("person_a_1"))[0].embedding
    scores = sorted((f.embedding @ target for f in find_faces(image("group"))), reverse=True)
    assert scores[0] > POSSIBLE
    assert scores[1] < POSSIBLE


@pytest.mark.parametrize("person", ["crowd_person_a", "crowd_person_b"])
def test_person_is_found_in_a_crowd_without_a_second_suggestion(image, person):
    target = find_faces(image(person))[0].embedding
    crowd = find_faces(image("crowd_people"))
    assert len(crowd) > 50
    scores = sorted((f.embedding @ target for f in crowd), reverse=True)
    assert scores[0] > STRONG
    assert scores[1] < POSSIBLE


def test_counts_separate_people_exactly(image):
    assert measure_crowd(image("person_b_1")).people == 1
    result = measure_crowd(image("group"))
    assert (result.people, result.method, result.level) == (7, "detection", "low")


def test_dense_crowd_uses_the_density_model(image):
    result = measure_crowd(image("crowd_dense"))
    assert result.method == "density"
    assert result.people > 200


def test_firearm_is_found_and_everyday_scenes_are_not_flagged(image):
    assert [t.kind for t in find_weapons(image("firearm"))] == ["firearm"]
    for scene in ("street", "crowd_dense", "aarti", "group"):
        assert find_weapons(image(scene)) == []


def test_firearm_is_found_in_a_wide_frame_and_marked_in_the_right_place(image):
    photo = cv2.resize(image("firearm"), (566, 720))
    frame = np.full((720, 1280, 3), 90, np.uint8)
    frame[:, 600:1166] = photo
    [threat] = find_weapons(frame)
    assert threat.kind == "firearm"
    x, _, width, _ = threat.box
    assert x >= 590
    assert x + width <= 1176


def test_fire_is_found_and_aarti_lamps_are_not(image):
    assert [t.kind for t in find_scene_threats(image("fire"))] == ["fire"]
    for scene in ("aarti", "street", "crowd_dense"):
        assert find_scene_threats(image(scene)) == []


def test_level_uses_density_when_the_area_is_known():
    assert classify(300, None) == ("high", None)
    assert classify(300, 1000) == ("low", 0.3)
    assert classify(300, 50) == ("critical", 6.0)
