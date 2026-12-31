import json
import threading
import time

import httpx
import pytest

from app import db, media, security
from app.services import alerts, assistant, conditions, housekeeping, lost_found


@pytest.mark.parametrize(("method", "url"), [
    ("get", "/api/alerts"), ("get", "/api/cameras"), ("get", "/api/analysis"), ("get", "/api/lost-found/cases"),
    ("get", "/api/lost-found/cases/1"), ("patch", "/api/lost-found/sightings/1"), ("get", "/api/medical/sos"),
    ("get", "/api/media/cases/x.jpg"), ("post", "/api/zones"), ("post", "/api/analysis"),
])
def test_staff_pages_need_sign_in(client, method, url):
    assert getattr(client, method)(url).status_code == 401


def test_roles_and_sessions(client):
    assert client.post("/api/session", json={"role": "admin", "password": "wrong"}).status_code == 401
    client.post("/api/session", json={"role": "medical", "password": "medical-test"})
    assert client.get("/api/session").json() == {"role": "medical"}
    assert client.get("/api/medical/sos").status_code == 200
    assert client.get("/api/lost-found/cases").status_code == 403
    client.delete("/api/session")
    assert client.get("/api/medical/sos").status_code == 401


def test_session_cannot_be_forged(settings, monkeypatch):
    value = security.create_session("medical")
    assert security.read_session(value) == "medical"
    assert security.read_session(value.replace("medical", "admin")) is None
    monkeypatch.setattr(settings, "session_hours", -1)
    assert security.read_session(security.create_session("admin")) is None


def test_empty_password_disables_sign_in(client, settings, monkeypatch):
    monkeypatch.setattr(settings, "admin_password", "")
    assert client.post("/api/session", json={"role": "admin", "password": ""}).status_code == 401


def test_login_attempts_are_limited(client):
    codes = [client.post("/api/session", json={"role": "admin", "password": "x"}).status_code for _ in range(12)]
    assert codes[-1] == 429


def test_media_cannot_escape_its_folder(admin, settings):
    (settings.data_dir / "secret.jpg").write_bytes(b"x")
    assert media.media_path("../secret.jpg") is None
    assert admin.get("/api/media/%2e%2e/secret.jpg").status_code == 404


def test_uploads_are_checked(admin, settings, monkeypatch):
    def upload(name, data):
        return admin.post("/api/analysis", files={"file": (name, data)}).status_code

    assert upload("run.exe", b"x") == 415
    assert upload("empty.mp4", b"") == 400
    monkeypatch.setattr(settings, "max_upload_mb", 0)
    assert upload("big.mp4", b"x" * 100) == 413
    assert list(settings.uploads_dir.iterdir()) == []


def test_stream_addresses_are_limited(admin):
    def add(source):
        return admin.post("/api/cameras", json={"name": "c", "kind": "stream", "source": source,
                                                "checks": ["crowd"]}).status_code
    assert add("/etc/passwd") == add("file:///etc/passwd") == 422
    assert add("rtsp://camera.local/stream") == 201


SOS = {"need": "ambulance", "phone": "+91 00000 00000", "lat": 25.42, "lon": 81.88}


def test_sos_from_request_to_completion(client):
    created = client.post("/api/sos", json=SOS).json()
    headers = {"X-Sos-Token": created["token"]}
    url = f"/api/sos/{created['reference']}"
    assert client.get(url).status_code == 404
    assert client.get(url, headers=headers).json()["status"] == "requested"

    client.post("/api/session", json={"role": "medical", "password": "medical-test"})
    [request] = client.get("/api/medical/sos").json()
    assert any(a["kind"] == "sos" for a in client.get("/api/alerts").json())
    change = f"/api/medical/sos/{request['id']}"
    assert client.patch(change, json={"status": "completed"}).status_code == 409
    assert client.patch(change, json={"status": "dispatched"}).status_code == 422
    client.patch(change, json={"status": "dispatched", "ambulance": "UP70-1", "eta_minutes": 8})
    seen = client.get(url, headers=headers).json()
    assert (seen["ambulance"], seen["eta_minutes"]) == ("UP70-1", 8)
    client.patch(change, json={"status": "arrived"})
    assert client.delete(url, headers=headers).status_code == 409
    client.patch(change, json={"status": "completed"})
    assert client.get("/api/medical/sos").json() == []
    assert client.get("/api/alerts").json() == []
    assert client.get("/api/medical/summary").json()["average_dispatch_minutes"] is not None


def test_family_distance_alert(client):
    first = client.post("/api/family", json={"member_name": "A", "family_name": "F"}).json()
    second = client.post(f"/api/family/{first['code'].lower()}/join", json={"member_name": "B"}).json()
    a, b = ({"X-Member-Token": t["token"]} for t in (first, second))
    client.put("/api/family/location", headers=a, json={"lat": 25.4222, "lon": 81.8923, "accuracy_m": 10})

    def other(lat, accuracy=10):
        client.put("/api/family/location", headers=b, json={"lat": lat, "lon": 81.8923, "accuracy_m": accuracy})
        return next(m for m in client.get("/api/family", headers=a).json()["members"] if not m["is_me"])

    assert other(25.4232)["separated"] is False
    far = other(25.4272)
    assert 540 < far["distance_m"] < 570
    assert far["separated"] is True
    assert other(25.4272, accuracy=100)["separated"] is False  # within position error
    client.delete("/api/family/location", headers=b)
    assert next(m for m in client.get("/api/family", headers=a).json()["members"] if not m["is_me"])["lat"] is None
    assert client.get("/api/family", headers={"X-Member-Token": "nope"}).status_code == 401
    assert client.post("/api/family/FAM-000000/join", json={"member_name": "X"}).status_code == 404


def test_alerts_are_not_repeated_and_reopen_when_worse(database):
    first = alerts.raise_alert("crowd", "warning", "Busy", key="k")
    db.update("alerts", first, status="acknowledged")
    assert alerts.raise_alert("crowd", "warning", "Busy", key="k") == first
    assert db.row("SELECT status FROM alerts")["status"] == "acknowledged"
    alerts.raise_alert("crowd", "critical", "Packed", key="k")
    assert db.row("SELECT status FROM alerts")["status"] == "open"
    alerts.resolve("k")
    assert alerts.raise_alert("crowd", "warning", "Busy", key="k") != first


def hour(**changes):
    return {"rain": 0, "gusts": 10, "feels_like": 25, "visibility": 10000, "code": 0} | changes


@pytest.mark.parametrize(("changes", "score", "words"), [
    ({}, 5, "No severe"), ({"rain": 8}, 85, "rain"), ({"gusts": 70}, 65, "gusts"), ({"feels_like": 43}, 70, "43"),
    ({"code": 95}, 80, "Thunderstorm"), ({"visibility": 100}, 60, "Fog"), ({"feels_like": 3}, 35, "down to 3"),
    ({"feels_like": -1}, 60, "down to -1"),
])
def test_weather_risk(changes, score, words):
    result, reason = conditions.weather_risk({"now": hour(**changes), "hours": [hour(**changes)] * 12})
    assert result == score
    assert words in reason


def test_missing_sources_are_reported_not_invented(client):
    result = client.get("/api/conditions").json()
    assert result["score"] is None
    assert all(f["score"] is None and f["reason"] for f in result["factors"])
    assert client.get("/api/places?category=water").status_code == 503  # none in the bundled copy
    hospitals = client.get("/api/places?category=hospital").json()
    assert len(hospitals) > 50
    assert [h["distance_km"] for h in hospitals] == sorted(h["distance_km"] for h in hospitals)


def test_risk_is_not_called_low_without_weather_data(client, monkeypatch):
    calm, flood = {"ratio": 1.0}, {"ratio": 4.0}
    monkeypatch.setattr(conditions, "earthquakes", lambda: {"events": []})
    monkeypatch.setattr(conditions, "river", lambda: calm)
    assert conditions.risk()["level"] is None
    monkeypatch.setattr(conditions, "river", lambda: flood)
    assert conditions.risk()["level"] == "high"  # a known danger is still shown


def test_stale_answer_is_used_with_its_age(client, monkeypatch):
    payload = {"features": []}
    monkeypatch.setattr(httpx, "get", lambda *a, **k: httpx.Response(200, json=payload, request=httpx.Request("GET", "http://x")))
    assert conditions.earthquakes()["age_seconds"] == 0
    db.execute("UPDATE cache SET stored_at = ?", time.time() - 7200)
    monkeypatch.setattr(httpx, "get", lambda *a, **k: (_ for _ in ()).throw(httpx.ConnectError("down")))
    assert 7190 < conditions.earthquakes()["age_seconds"] < 7210


def test_river_step_between_model_runs_does_not_hide_a_rise(client, monkeypatch):
    from datetime import datetime, timedelta

    start = datetime.now(conditions.IST).date() - timedelta(days=60)
    days = [(start + timedelta(days=i)).isoformat() for i in range(74)]
    flow = [1200] * 40 + [600] * 20 + [600] * 7 + [1900] * 7
    monkeypatch.setattr(httpx, "get", lambda *a, **k: httpx.Response(
        200, json={"daily": {"time": days, "river_discharge": flow}}, request=httpx.Request("GET", "http://x")))
    data = conditions.river()
    assert (data["today"], data["usual"]) == (600, 600)
    assert conditions._river_risk(data)[0] == 65


def test_route_prefers_less_crowded(client, monkeypatch):
    zone = next(z for z in client.get("/api/zones").json() if z["name"] == "Sangam Nose")
    db.insert("readings", zone_id=zone["id"], people=900, level="critical", created_at=db.now())

    def route(points, seconds):
        return {"distance": 900, "duration": seconds, "geometry": {"coordinates": points}, "legs": []}

    crowded = route([[zone["lon"], zone["lat"]], [81.9, 25.43]], 600)
    quiet = route([[81.80, 25.40], [81.9, 25.43]], 900)
    monkeypatch.setattr(httpx, "get", lambda *a, **k: httpx.Response(
        200, content=json.dumps({"code": "Ok", "routes": [crowded, quiet]})))
    trip = {"from_lat": 25.4, "from_lon": 81.8, "to_lat": 25.43, "to_lon": 81.9}
    result = client.post("/api/route", json=trip).json()
    assert [r["minutes"] for r in result] == [15, 10]
    assert result[1]["crowded"] == [{"name": "Sangam Nose", "level": "critical"}]


@pytest.mark.parametrize(("message", "topic"), [
    ("I lost my son", "lost"), ("where is the nearest toilet?", "toilets"), ("my father is hurt", "emergency"),
    ("मेरा बेटा खो गया", "lost"), ("अस्पताल कहाँ है", "hospital"), ("will it rain today", "weather"),
    ("how do I reach the station", "route"), ("hello", None),
    ("my child is missing and injured", "emergency"),
])
def test_assistant_understands(message, topic):
    assert assistant.detect_topic(message) == topic


def test_assistant_answers_in_hindi_without_a_key(client):
    answer = client.post("/api/assistant", json={"message": "मेरा बेटा खो गया"}).json()
    assert answer["language"] == "hi"
    assert "1098" in answer["reply"]
    assert answer["page"] == "/lost-found"


def test_cleanup_removes_only_expired_files(database, settings):
    import os

    keep, old = settings.media_dir / "cases/keep.jpg", settings.media_dir / "analysis/old.jpg"
    new = settings.media_dir / "analysis/new.jpg"
    for path in (keep, old, new):
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(b"x")
    for path in (keep, old):
        os.utime(path, (1, 1))
    stamp = db.now()
    case = db.insert("cases", reference="M-1", token_hash="x", kind="missing", created_at=stamp, updated_at=stamp)
    db.insert("case_photos", case_id=case, path="cases/keep.jpg", embedding=b"", quality="good")
    housekeeping.clean()
    assert keep.exists() and new.exists() and not old.exists()


def test_demo_deletes_what_visitors_entered_after_a_day(client, settings, monkeypatch):
    assert client.get("/api/event").json()["demo"] is False
    path = settings.media_dir / "cases/old.jpg"
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(b"x")
    for reference, stamp in (("M-1", "2020-01-01T00:00:00+00:00"), ("M-2", db.now())):
        case = db.insert("cases", reference=reference, token_hash="x", kind="missing",
                         created_at=stamp, updated_at=stamp)
        db.insert("sos", reference=reference, token_hash="x", need="medical", phone="1", lat=1, lon=1, history=[],
                  created_at=stamp, updated_at=stamp)
        if reference == "M-1":
            db.insert("case_photos", case_id=case, path="cases/old.jpg", embedding=b"", quality="good")
    housekeeping.clean()
    assert len(db.rows("SELECT id FROM cases")) == len(db.rows("SELECT id FROM sos")) == 2
    monkeypatch.setattr(settings, "demo_mode", True)
    housekeeping.clean()
    assert client.get("/api/event").json()["demo"] is True
    for table in ("cases", "sos"):
        assert [r["reference"] for r in db.rows(f"SELECT reference FROM {table}")] == ["M-2"]  # noqa: S608
    assert not path.exists()


def test_interrupted_job_is_resumed(database):
    from app.services import jobs

    db.insert("jobs", id="j1", status="running", filename="a.mp4", path="/missing/a.mp4", params={"checks": ["crowd"]},
              created_at=db.now())
    jobs.run("j1")
    assert db.row("SELECT status FROM jobs")["status"] == "failed"


def test_slow_photo_check_does_not_block_other_visitors(client, photo, monkeypatch):
    started, answered, answered_in_time = threading.Event(), threading.Event(), []

    def slow(_data):
        started.set()
        answered_in_time.append(answered.wait(3))
        raise lost_found.PhotoError("no face")

    monkeypatch.setattr(lost_found, "inspect_photo", slow)
    check = threading.Thread(target=lambda: client.post("/api/lost-found/photo-check", files={"photo": photo("aarti")}))
    check.start()
    assert started.wait(5)
    assert client.get("/api/health").status_code == 200
    answered.set()
    check.join()
    assert answered_in_time == [True]
