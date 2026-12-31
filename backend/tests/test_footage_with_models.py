import time

import cv2
import numpy as np
import pytest

from app import db, media
from app.services import cameras, jobs


def report(client, photo, person="person_a_1", kind="missing", **extra):
    response = client.post("/api/lost-found/cases", files=[("photos", photo(person))], data={
        "kind": kind, "consent": "true", "contact_name": "Test", "contact_phone": "+91 00000 00000", **extra,
    })
    assert response.status_code == 201, response.text
    return response.json()


def analyse(client, path, **data):
    with path.open("rb") as handle:
        response = client.post("/api/analysis", files={"file": (path.name, handle)}, data=data)
    assert response.status_code == 202, response.text
    jobs.run(response.json()["id"])
    return client.get(f"/api/analysis/{response.json()['id']}").json()


def test_one_pass_runs_every_check(admin, photo, make_video, settings):
    zone = admin.get("/api/zones").json()[0]
    report(admin, photo, name="Asha")
    path = make_video(("street", 2), ("group", 3), ("firearm", 3))
    job = analyse(admin, path, zone_id=zone["id"], recorded_at="2025-01-29T06:00:00+05:30")
    assert job["status"] == "done", job["error"]
    result = job["result"]

    assert result["crowd"]["peak"] >= 7
    assert [t["kind"] for t in result["threats"]] == ["firearm"]
    assert 4.5 <= result["threats"][0]["start"] <= 6.5
    assert result["risk"] == "high"

    [sighting] = result["lost_people"]["sightings"]
    assert sighting["case_name"] == "Asha"
    assert 1.5 <= sighting["start_seconds"] <= 2.5
    assert sighting["frames"] >= 4  # one sighting, not one per frame
    assert sighting["seen_at"].startswith("2025-01-29T06:00:02")
    assert sighting["place"] == zone["name"]

    assert list(settings.uploads_dir.iterdir()) == []  # raw footage is deleted
    assert admin.get(f"/api/media/{result['crowd']['heatmap']}").status_code == 200
    video = cv2.VideoCapture(str(media.media_path(result["crowd"]["video"])))
    assert video.get(cv2.CAP_PROP_FRAME_COUNT) >= 6 or video.read()[0]
    kinds = {a["kind"] for a in admin.get("/api/alerts").json()}
    assert {"firearm", "lost_person"} <= kinds


def test_long_video_is_sampled_within_the_limit(admin, make_video, settings, monkeypatch):
    monkeypatch.setattr(settings, "max_frames_per_job", 5)
    job = analyse(admin, make_video(("street", 20), fps=5), checks="scenes")
    assert job["status"] == "done"
    assert 4 <= job["result"]["frames"] <= 6
    assert job["result"]["timeline"][-1]["seconds"] >= 15  # reaches the end, not only the start


def test_photo_and_broken_file(admin, photo, tmp_path):
    from tests.conftest import FIXTURES

    job = analyse(admin, FIXTURES / "group.jpg", checks="crowd")
    assert job["result"]["crowd"]["peak"] == 7
    assert job["result"]["crowd"]["video"] is None
    broken = tmp_path / "broken.mp4"
    broken.write_bytes(b"not a video")
    job = analyse(admin, broken)
    assert job["status"] == "failed"
    assert "could not be read" in job["error"]


def test_browser_camera_feeds_zone_alerts_and_sightings(admin, photo, image):
    report(admin, photo, name="Asha")
    zone = next(z for z in admin.get("/api/zones").json() if z["name"] == "Sangam Nose")
    camera = admin.post("/api/cameras", json={
        "name": "Gate 1", "kind": "browser", "zone_id": zone["id"], "checks": ["crowd", "faces"],
    }).json()
    from app.services.lost_found import Matcher

    def push(name):
        assert admin.post(f"/api/cameras/{camera['id']}/frame", files={"file": photo(name)}).status_code == 202
        cameras.visit(db.row("SELECT * FROM cameras WHERE id = ?", camera["id"]), Matcher())

    push("crowd_dense")
    [live] = admin.get("/api/cameras").json()
    assert live["status"] == "live"
    assert live["last_result"]["level"] == "high"
    assert admin.get("/api/crowd").json()["worst"] == "high"
    assert any(a["kind"] == "crowd" for a in admin.get("/api/alerts").json())
    assert admin.get(f"/api/cameras/{camera['id']}/preview").headers["content-type"] == "image/jpeg"

    push("group")
    push("group")
    assert not any(a["kind"] == "crowd" for a in admin.get("/api/alerts").json())  # clears itself
    [case] = admin.get("/api/lost-found/cases").json()
    [sighting] = admin.get(f"/api/lost-found/cases/{case['id']}").json()["sightings"]  # not repeated
    assert (sighting["source"], sighting["place"]) == ("camera", "Sangam Nose")


def test_models_unload_when_idle(settings, image):
    from app.vision.faces import find_faces
    from app.vision.runtime import pool

    find_faces(image("person_a_1"))
    assert "faces" in pool.loaded()
    assert pool.unload_idle(60) == []
    time.sleep(0.05)
    assert "faces" in pool.unload_idle(0.01)
    assert "faces" not in pool.loaded()


@pytest.mark.parametrize("name", ["clip.webm", "clip.mp4"])
def test_reads_common_formats(admin, make_video, name):
    assert analyse(admin, make_video(("street", 2), name=name), checks="scenes")["result"]["frames"] >= 2


def test_vision_process_returns_errors_and_stops_when_idle(settings, image, monkeypatch):
    from app.vision import worker as module
    from app.vision.faces import find_faces

    monkeypatch.setattr(module, "_inside", False)
    monkeypatch.delenv("TRINETRA_VISION_INLINE")
    try:
        assert len(find_faces(image("group"))) == 7
        assert module.worker.loaded() == ["faces"]
        process = module.worker._process
        with pytest.raises(AttributeError):
            find_faces(None)
        with pytest.raises(RuntimeError, match="OpenCV"):
            find_faces(np.zeros((9, 9, 7), np.uint8))
        assert process.is_alive()  # an ordinary error does not end it
        process.kill()
        process.join()
        assert len(find_faces(image("group"))) == 7  # a crash is recovered from
        assert not module.worker.stop_if_idle(60)
        process = module.worker._process
        assert module.worker.stop_if_idle(0)
        assert not process.is_alive()
        assert module.worker.loaded() == []
    finally:
        module.worker.stop()
