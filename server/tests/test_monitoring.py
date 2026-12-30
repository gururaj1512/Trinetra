import cv2
import numpy as np
import pytest
from conftest import photo

from trinetra.config import get_settings
from trinetra.db import Analysis
from trinetra.modules import monitoring
from trinetra.vision import crowd, faces, pipeline, weapons
from trinetra.vision.detector import Boxes
from trinetra.vision.models import store


def boxes(rows, scores=None, classes=None):
    n = len(rows)
    return Boxes(
        np.array(rows, float).reshape(-1, 4),
        np.array(scores or [0.9] * n),
        np.array(classes or [0] * n, int),
    )


@pytest.fixture
def fake_models(monkeypatch, fake_faces):
    people = [[20 * i, 40, 15, 50] for i in range(6)]
    monkeypatch.setattr(crowd, "count_people", lambda image, detail="standard": boxes(people))
    monkeypatch.setattr(weapons, "find_weapons", lambda image: boxes([[5, 5, 20, 20]], [0.8], [1]))


@pytest.fixture
def video(tmp_path):
    """Four seconds of a white block moving right."""
    path = tmp_path / "walk.avi"
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter.fourcc(*"MJPG"), 10, (320, 240))
    noise = np.random.default_rng(0).integers(0, 255, (80, 80, 3), np.uint8)
    noise = cv2.GaussianBlur(noise, (0, 0), 3)
    for i in range(40):
        frame = np.zeros((240, 320, 3), np.uint8)
        frame[80:160, 20 + 5 * i : 100 + 5 * i] = noise
        writer.write(frame)
    writer.release()
    return path


def upload(admin, path, **fields):
    with path.open("rb") as file:
        return admin.post("/api/analyses", files={"file": (path.name, file)}, data=fields)


def test_video_is_read_once_for_every_check(account, fake_models, video):
    admin = account("Boss", "admin")
    zone = admin.post("/api/zones", json={"name": "Gate", "lat": 25, "lon": 81, "visible_area_m2": 2}).json()
    created = upload(admin, video, zone_id=zone["id"])
    assert created.status_code == 202 and created.json()["status"] == "queued"
    monitoring.run_analysis(created.json()["id"])

    done = admin.get(f"/api/analyses/{created.json()['id']}").json()
    assert done["status"] == "done", done["error"]
    result = done["result"]
    assert result["kind"] == "video" and result["frames"] == 4
    assert result["crowd"]["peak"] == 6 and result["crowd"]["basis"] == "density"
    assert result["crowd"]["density"] == 3.0 and result["crowd"]["level"] == "high"
    assert result["crowd"]["movement"]["direction"] == "right"
    assert result["weapons"][0]["label"] == "blade" and result["weapons"][0]["samples"] == 4
    assert admin.get(f"/api/media/{result['crowd']['heatmap_image']}").status_code == 200

    updated = admin.get("/api/zones").json()[0]
    assert updated["people"] == 6 and updated["level"] == "high"
    assert {a["kind"] for a in admin.get("/api/alerts").json()} == {"crowd", "security"}
    assert list(get_settings().upload_dir.iterdir()) == []  # the footage itself is not kept

    assert admin.delete(f"/api/analyses/{done['id']}").status_code == 204
    assert admin.get(f"/api/media/{result['crowd']['heatmap_image']}").status_code == 404


def test_unreadable_file_fails_with_a_reason(account, db, tmp_path):
    admin = account("Boss", "admin")
    path = tmp_path / "x.mp4"
    path.write_bytes(b"hello")
    item = upload(admin, path).json()
    monitoring.run_analysis(item["id"])
    done = admin.get(f"/api/analyses/{item['id']}").json()
    assert done["status"] == "failed" and "not a photo or video" in done["error"]


def test_bad_requests_are_refused(account, video):
    admin, pilgrim = account("Boss", "admin"), account("Asha")
    assert upload(pilgrim, video).status_code == 403
    assert upload(admin, video, checks="nothing").status_code == 422
    assert upload(admin, video, zone_id=99).status_code == 404


def test_too_large_upload_leaves_nothing_behind(account, video, monkeypatch, db):
    monkeypatch.setattr(get_settings(), "max_upload_mb", 0)
    assert upload(account("Boss", "admin"), video).status_code == 413
    assert list(get_settings().upload_dir.iterdir()) == [] and db.query(Analysis).count() == 0


def test_live_frame(account, fake_models):
    admin = account("Boss", "admin")
    zone = admin.post("/api/zones", json={"name": "Gate", "lat": 25, "lon": 81}).json()
    files = {"frame": ("f.png", photo((1, 0)), "image/png")}
    result = admin.post("/api/live/frame", files=files, data={"zone_id": zone["id"]}).json()
    assert result["crowd"]["people"] == 6 and result["crowd"]["basis"] == "coverage"
    assert len(result["crowd"]["boxes"][0]) == 4 and result["weapons"][0]["label"] == "blade"
    assert len(result["faces"]["boxes"]) == 1
    assert len(admin.get(f"/api/zones/{zone['id']}/history").json()) == 1


def test_connected_camera_is_checked_and_its_address_stays_private(account, fake_models, video, monkeypatch):
    admin = account("Boss", "admin")
    body = {"name": "Gate", "lat": 25, "lon": 81, "camera_url": "rtsp://user:secret@192.0.2.1/1"}
    zone = admin.post("/api/zones", json=body).json()
    assert admin.post("/api/zones", json={**body, "name": "B", "camera_url": "file:///etc/passwd"}).status_code == 422
    assert "secret" not in account("Asha").get("/api/zones").text

    real = cv2.VideoCapture
    monkeypatch.setattr(monitoring, "NEEDS", dict.fromkeys(monitoring.CHECKS, "people"))
    monkeypatch.setattr(store, "available", lambda name: True)
    monkeypatch.setattr(monitoring.cv2, "VideoCapture", lambda url, api, limits: real(str(video)))
    monitoring.cameras.check_all()
    assert admin.get("/api/zones").json()[0]["people"] == 6
    assert admin.get(f"/api/zones/{zone['id']}/picture").headers["content-type"] == "image/jpeg"

    monkeypatch.setattr(monitoring.cv2, "VideoCapture", lambda url, api, limits: real("missing.avi"))
    monitoring.cameras.check_all()
    assert admin.get("/api/zones/cameras").json()[0]["camera_error"] == "The camera does not answer."


def test_crowd_level_uses_density_when_the_area_is_known():
    assert crowd.crowd_level(50, 0.9, 100)["level"] == "low"
    assert crowd.crowd_level(450, 0.1, 100)["level"] == "critical"
    assert crowd.crowd_level(50, 0.4, None)["level"] == "high"


def test_staffing_is_a_stated_ratio():
    assert monitoring.staffing(250, "low")["officers"] == 3
    assert monitoring.staffing(250, "critical")["officers"] == 4


def test_one_weak_weapon_hit_is_not_called_likely():
    check = pipeline._WeaponCheck()
    image = np.zeros((100, 100, 3), np.uint8)
    answers = iter([boxes([[1, 1, 9, 9]], [0.45]), boxes([]), boxes([[1, 1, 9, 9]], [0.9])])
    original, weapons.find_weapons = weapons.find_weapons, lambda _: next(answers)
    try:
        for second in range(3):
            check.add(pipeline.Frame(second, image))
    finally:
        weapons.find_weapons = original
    report = pipeline.Report()
    check.finish(report)
    assert [e["likely"] for e in report.weapons] == [True, False]


def test_one_person_in_many_frames_is_one_track(fake_faces):
    tracks = faces.FaceTracks()
    image = cv2.imdecode(np.frombuffer(photo((1, 0.2), (2, 0)), np.uint8), cv2.IMREAD_COLOR)
    for second in range(5):
        tracks.add(image, second, faces.find_faces(image))
    assert len(tracks.tracks) == 2 and tracks.tracks[0]["last"] == 4


@pytest.mark.skipif(not store.available("people"), reason="models not downloaded")
def test_real_models_run_and_are_released():
    blank = np.full((480, 640, 3), 127, np.uint8)
    assert len(crowd.count_people(blank)) == 0
    assert faces.find_faces(blank) == []
    assert "people" in store.loaded
    store._loaded = {name: (net, -1e9) for name, (net, _) in store._loaded.items()}
    store.release_idle()
    assert store.loaded == []
