"""Sign-in, roles, ownership of records and administration."""

from types import SimpleNamespace

import httpx
import pytest

from app import db, manage
from app.permissions import PERMISSIONS, ROLE_PERMISSIONS
from app.services import accounts, assistant, housekeeping

from .conftest import sign_in
from .test_api import SOS

PERSON = {"name": "Asha Test", "email": "Asha@test.example", "password": "river-boat-7"}

# One address per permission, so a route that forgets its check fails here.
GUARDED = {
    "cases.view": ("get", "/api/lost-found/cases"), "cases.review": ("patch", "/api/lost-found/sightings/1"),
    "footage.use": ("get", "/api/cameras"), "alerts.view": ("get", "/api/alerts"),
    "alerts.manage": ("patch", "/api/alerts/1"), "zones.manage": ("post", "/api/zones"),
    "sos.view": ("get", "/api/medical/sos"), "sos.manage": ("patch", "/api/medical/sos/1"),
    "camps.manage": ("post", "/api/camps"), "calls.answer": ("put", "/api/calls/duty"),
    "incidents.work": ("get", "/api/incidents"),
    "incidents.manage": ("get", "/api/incidents/assignees"), "announcements.manage": ("post", "/api/announcements"),
    "overview.view": ("get", "/api/admin/overview"), "exports.create": ("get", "/api/admin/export/cases.csv"),
    "users.manage": ("get", "/api/admin/users"), "audit.view": ("get", "/api/admin/audit"),
    "system.view": ("get", "/api/admin/system"),
}


@pytest.mark.parametrize("role", ["pilgrim", "volunteer", "medical", "control", "admin"])
def test_each_role_reaches_exactly_its_own_pages(client, role):
    assert set(GUARDED) == set(PERMISSIONS)
    sign_in(client, role)
    bodies = {"alerts.manage": {"status": "open"}, "zones.manage": {"name": "Z", "lat": 1, "lon": 1},
              "sos.manage": {}, "calls.answer": {"on_duty": True}, "cases.review": {"status": "pending"},
              "camps.manage": {"name": "C", "lat": 1, "lon": 1},
              "announcements.manage": {"title": "T"}}
    for permission, (method, url) in GUARDED.items():
        extra = {"json": bodies[permission]} if permission in bodies else {}
        code = getattr(client, method)(url, **extra).status_code
        assert (code != 403) == (permission in ROLE_PERMISSIONS[role]), (role, permission, code)


def test_registration_gives_only_the_pilgrim_role(client, settings, monkeypatch):
    user = client.post("/api/account", json=PERSON | {"role": "admin"}).json()["user"]
    assert (user["role"], user["email"], user["permissions"]) == ("pilgrim", "asha@test.example", [])
    assert "password_hash" not in user
    assert client.get("/api/session").json()["user"]["name"] == "Asha Test"
    assert client.post("/api/account", json=PERSON).status_code == 422  # already registered
    short = PERSON | {"email": "b@test.example", "password": "short"}
    assert client.post("/api/account", json=short).status_code == 422
    monkeypatch.setattr(settings, "allow_registration", False)
    assert client.post("/api/account", json=PERSON | {"email": "c@test.example"}).status_code == 403


def test_sign_in_and_out(client):
    assert client.post("/api/session", json={"email": "nobody@test.example", "password": "x"}).status_code == 401
    assert client.post("/api/session", json={"email": "admin@trinetra.local", "password": "x"}).status_code == 401
    sign_in(client, "medical")
    old = client.cookies["trinetra_session"]
    client.delete("/api/session")
    assert client.get("/api/session").json() == {"user": None}
    client.cookies.set("trinetra_session", old)
    assert client.get("/api/medical/sos").status_code == 401  # the server forgot the session too


def test_sessions_expire(client):
    sign_in(client, "medical")
    db.execute("UPDATE sessions SET expires_at = '2020-01-01T00:00:00+00:00'")
    assert client.get("/api/medical/sos").status_code == 401


def test_login_attempts_are_limited_per_account(client):
    body = {"email": "admin@trinetra.local", "password": "x"}
    assert [client.post("/api/session", json=body).status_code for _ in range(9)] == [401] * 8 + [429]


def test_no_default_admin_without_a_password(database, settings, monkeypatch):
    monkeypatch.setattr(settings, "admin_password", "")
    assert accounts.ensure_admin() is False
    monkeypatch.setattr(settings, "admin_password", "admin-test")
    assert accounts.ensure_admin() is accounts.ensure_admin() is True
    assert len(db.rows("SELECT id FROM users")) == 1


def test_changing_a_password_signs_out_other_devices(client):
    client.post("/api/account", json=PERSON)
    other = client.cookies["trinetra_session"]
    client.cookies.clear()
    client.post("/api/session", json={"email": PERSON["email"], "password": PERSON["password"]})
    change = {"current": "wrong", "new": "another-boat-8"}
    assert client.put("/api/account/password", json=change).status_code == 403
    assert client.put("/api/account/password", json=change | {"current": PERSON["password"]}).status_code == 200
    assert client.get("/api/me").status_code == 200
    client.cookies.clear()
    client.cookies.set("trinetra_session", other)
    assert client.get("/api/me").status_code == 401


def test_admin_creates_staff_who_must_choose_a_password(admin):
    new = admin.post("/api/admin/users", json={"name": "Dr Test", "email": "d@test.example", "role": "medical"}).json()
    admin.post("/api/session", json={"email": "d@test.example", "password": new["temporary_password"]})
    assert admin.get("/api/medical/sos").status_code == 403
    admin.put("/api/account/password", json={"current": new["temporary_password"], "new": "own-password-1"})
    assert admin.get("/api/medical/sos").status_code == 200


def test_role_change_and_deactivation_apply_at_once(client):
    sign_in(client, "volunteer")
    volunteer = client.cookies["trinetra_session"]
    client.cookies.clear()
    me = sign_in(client, "admin")
    target = next(u for u in client.get("/api/admin/users").json() if u["role"] == "volunteer")
    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "pilgrim"}).status_code == 409
    assert client.patch(f"/api/admin/users/{target['id']}", json={"is_active": False}).json()["is_active"] == 0
    log = client.get("/api/admin/audit").json()
    assert log[0]["action"] == "turned an account off"
    client.cookies.clear()
    client.cookies.set("trinetra_session", volunteer)
    assert client.get("/api/incidents").status_code == 401
    client.cookies.clear()
    answer = client.post("/api/session", json={"email": "volunteer@test.example", "password": "volunteer-test"})
    assert answer.status_code == 403


def test_records_follow_the_account(client):
    before = client.post("/api/sos", json=SOS).json()
    client.post("/api/account", json=PERSON)
    assert client.get(f"/api/sos/{before['reference']}").status_code == 404
    claim = [{"kind": "sos", "token": before["token"]}, {"kind": "sos", "token": "wrong"}]
    assert client.post("/api/me/claim", json=claim).json() == {"added": 1}
    during = client.post("/api/sos", json=SOS).json()
    client.post("/api/family", json={"member_name": "Asha", "family_name": "F"})
    mine = client.get("/api/me").json()
    assert {s["reference"] for s in mine["sos"]} == {before["reference"], during["reference"]}
    assert mine["family"]["members"] == 1
    assert client.get(f"/api/sos/{during['reference']}").status_code == 200  # no private code needed
    assert client.get("/api/family").json()["name"] == "F"
    client.cookies.clear()
    sign_in(client, "pilgrim")
    assert client.get("/api/me").json()["sos"] == []
    assert client.get(f"/api/sos/{during['reference']}").status_code == 404
    assert client.post("/api/me/claim", json=claim).json() == {"added": 0}  # it belongs to someone already


def test_deleting_an_account_removes_personal_records(client, settings):
    user = client.post("/api/account", json=PERSON).json()["user"]
    client.post("/api/family", json={"member_name": "Asha", "family_name": "F"})
    stamp = db.now()
    case = db.insert("cases", reference="M-1", token_hash="x", kind="missing", user_id=user["id"],
                     created_at=stamp, updated_at=stamp)
    db.insert("case_photos", case_id=case, path="cases/a.jpg", embedding=b"", quality="good")
    (settings.media_dir / "cases").mkdir()
    (settings.media_dir / "cases/a.jpg").write_bytes(b"x")
    assert client.post("/api/account/delete", json={"password": "wrong"}).status_code == 403
    assert client.post("/api/account/delete", json={"password": PERSON["password"]}).status_code == 204
    for table in ("cases", "case_photos", "members", "families", "sessions"):
        assert db.rows(f"SELECT * FROM {table}") == [], table  # noqa: S608
    assert not (settings.media_dir / "cases/a.jpg").exists()
    sign_in(client, "admin")
    assert client.post("/api/account/delete", json={"password": "admin-test"}).status_code == 409


def test_sos_progress_reaches_the_bell(client):
    client.post("/api/account", json=PERSON)
    client.post("/api/sos", json=SOS)
    sign_in(client, "medical")
    [sos] = client.get("/api/medical/sos").json()
    client.patch(f"/api/medical/sos/{sos['id']}", json={"status": "dispatched", "ambulance": "A1", "eta_minutes": 9})
    client.post("/api/session", json={"email": PERSON["email"], "password": PERSON["password"]})
    bell = client.get("/api/notifications").json()
    assert (bell["unread"], bell["items"][0]["title"]) == (1, "A1 is on the way, about 9 minutes")
    client.post("/api/notifications/read")
    assert client.get("/api/notifications").json()["unread"] == 0


def test_control_room_sees_sos_but_cannot_dispatch(client):
    client.post("/api/sos", json=SOS)
    sign_in(client, "control")
    [sos] = client.get("/api/medical/sos").json()
    assert client.patch(f"/api/medical/sos/{sos['id']}", json={"status": "accepted"}).status_code == 403


def test_overview_status_and_exports(admin):
    admin.post("/api/sos", json=SOS | {"details": "=cmd()"})
    figures = admin.get("/api/admin/overview").json()
    assert figures["sos"] == {"requested": 1}
    assert len(figures["days"]) == 14
    assert figures["days"][-1]["sos"] == 1
    status = admin.get("/api/admin/system").json()
    assert status["memory_mb"] > 0
    assert status["keys"] == {"Gemini": False, "TomTom": False}
    text = admin.get("/api/admin/export/sos.csv").text
    assert "ambulance,1,requested" in text
    assert SOS["phone"] not in text


def test_announcements_reach_the_right_people(client):
    sign_in(client, "control")
    for title, audience in (("Gate 3 closed", "everyone"), ("Shift change", "staff"), ("Old", "everyone")):
        client.post("/api/announcements", json={"title": title, "audience": audience, "severity": "warning"})
    db.execute("UPDATE announcements SET expires_at = '2020-01-01T00:00:00+00:00' WHERE title = 'Old'")
    assert [a["title"] for a in client.get("/api/announcements").json()] == ["Shift change", "Gate 3 closed"]
    client.delete("/api/session")
    [seen] = client.get("/api/announcements").json()
    assert seen["title"] == "Gate 3 closed"


def test_old_records_are_cleaned(client, settings, monkeypatch):
    sign_in(client, "admin")
    client.post("/api/account", json=PERSON)
    for table in ("audit", "notifications", "users"):
        db.execute(f"UPDATE {table} SET created_at = '2020-01-01T00:00:00+00:00'")  # noqa: S608
    db.execute("UPDATE sessions SET expires_at = '2020-01-01T00:00:00+00:00'")
    housekeeping.clean()
    assert db.rows("SELECT * FROM audit") == db.rows("SELECT * FROM sessions") == []
    assert len(db.rows("SELECT id FROM users")) == 2
    monkeypatch.setattr(settings, "demo_mode", True)
    housekeeping.clean()
    assert [u["role"] for u in db.rows("SELECT role FROM users")] == ["admin"]


def test_command_line_accounts(client, monkeypatch, capsys):
    typed = iter(["first-password", "first-password", "second-password", "second-password", "a", "b"])
    monkeypatch.setattr(manage.getpass, "getpass", lambda _: next(typed))
    assert manage.main(["create-user", "--name", "Ravi", "--email", "ravi@test.example", "--role", "control"]) == 0
    assert manage.main(["reset-password", "--email", "ravi@test.example"]) == 0
    assert manage.main(["reset-password", "--email", "nobody@test.example"]) == 1
    login = {"email": "ravi@test.example", "password": "second-password"}
    assert client.post("/api/session", json=login).json()["user"]["role"] == "control"
    assert manage.main(["reset-password", "--email", "ravi@test.example"]) == 1  # the two entries differ


def test_volunteer_sees_reports_without_contact_details(client):
    stamp = db.now()
    case = {"token_hash": "x", "kind": "missing", "created_at": stamp, "updated_at": stamp}
    case_id = db.insert("cases", reference="M-1", name="Asha", contact_name="Mother", contact_phone="000", **case)
    db.insert("cases", reference="M-2", status="closed", **case)
    sign_in(client, "volunteer")
    assert [c["reference"] for c in client.get("/api/lost-found/cases?status=all").json()] == ["M-1"]
    seen = client.get(f"/api/lost-found/cases/{case_id}").json()
    assert seen["name"] == "Asha"
    assert not {"contact_name", "contact_phone", "staff_notes"} & set(seen)
    tip = {"place": "Sector 4", "note": "Near the tea stall"}
    assert client.post(f"/api/lost-found/cases/{case_id}/tips", json=tip).status_code == 201
    sign_in(client, "control")
    [sighting] = client.get(f"/api/lost-found/cases/{case_id}").json()["sightings"]
    assert (sighting["reported_by"], sighting["place"], sighting["status"]) == ("Volunteer", "Sector 4", "pending")


def test_an_older_database_gets_the_new_columns(settings):
    db.connect().executescript("CREATE TABLE sos (id INTEGER PRIMARY KEY, reference TEXT)")
    db.execute("INSERT INTO sos (reference) VALUES ('S-1')")
    db.init_db()
    db.init_db()
    assert db.row("SELECT reference, user_id FROM sos") == {"reference": "S-1", "user_id": None}


def test_demo_records_can_be_removed_without_touching_others(client, capsys):
    from app import seed_demo

    client.post("/api/sos", json=SOS | {"phone": "+91 11111 11111"})
    before = {t: len(db.rows(f"SELECT * FROM {t}")) for t in ("users", "sos", "alerts", "incidents", "cases")}  # noqa: S608
    assert seed_demo.main(["--password", "demo-pass-1"]) == 0
    assert seed_demo.main([]) == 1
    login = {"email": "control@demo.example", "password": "demo-pass-1"}
    assert client.post("/api/session", json=login).json()["user"]["role"] == "control"
    assert len(client.get("/api/incidents").json()) == 5
    assert seed_demo.main(["--remove"]) == 0
    assert {t: len(db.rows(f"SELECT * FROM {t}")) for t in before} == before  # noqa: S608


def test_key_check_never_prints_the_key(settings, monkeypatch, capsys):
    monkeypatch.setattr(settings, "gemini_api_key", "secret-key")
    monkeypatch.setattr(httpx, "post", lambda url, **k: httpx.Response(400, request=httpx.Request("POST", url)))
    assert manage.main(["check-keys"]) == 1
    out = capsys.readouterr().out
    assert "Gemini: refused with status 400" in out and "TomTom: not set" in out and "secret-key" not in out


def test_key_check_reports_a_model_that_is_too_slow(settings, monkeypatch, capsys):
    monkeypatch.setattr(settings, "gemini_api_key", "secret-key")
    monkeypatch.setattr(assistant, "generate", lambda *a: "नमस्ते")
    clock = iter([0.0, assistant.GEMINI_SECONDS + 1.0])
    monkeypatch.setattr(manage, "time", SimpleNamespace(monotonic=lambda: next(clock)))
    assert manage.main(["check-keys"]) == 1
    assert "too slow" in capsys.readouterr().out
