"""Problem reports from the first report to the solution."""

from app import db
from app.services import housekeeping

from .conftest import sign_in

REPORT = {"kind": "water", "description": "The tap is dry", "lat": 25.42, "lon": 81.88, "place": "Sector 4",
          "phone": "+91 00000 00000"}


def test_from_report_to_solution(client, photo, settings):
    created = client.post("/api/incidents", data=REPORT, files={"photo": photo("street")}).json()
    code = {"X-Incident-Token": created["token"]}
    url = f"/api/incidents/track/{created['reference']}"
    assert client.get(url).status_code == 404
    assert client.get(url, headers=code).json()["status"] == "new"
    assert client.get("/api/incidents/public").json() == []  # not checked yet

    volunteer = sign_in(client, "volunteer")
    assert client.get("/api/incidents").json() == []
    [known] = db.rows("SELECT * FROM incidents")
    change = f"/api/incidents/{known['id']}"
    assert client.patch(change, json={"assigned_to": volunteer["id"]}).status_code == 404

    sign_in(client, "control")
    [seen] = client.get("/api/incidents").json()
    assert (seen["phone"], seen["title"]) == (REPORT["phone"], "No drinking water")
    assert client.get(f"/api/media/{seen['photo']}").status_code == 200
    assert client.get("/api/alerts").json()[0]["title"] == "Reported: No drinking water"
    client.patch(change, json={"status": "verified"})
    [shown] = client.get("/api/incidents/public").json()
    assert set(shown) == {"kind", "title", "place", "lat", "lon", "status", "updated_at"}
    people = client.get("/api/incidents/assignees").json()
    assert people[0]["role"] == "volunteer"
    client.patch(change, json={"assigned_to": volunteer["id"], "note": "Take the repair kit"})

    sign_in(client, "volunteer")
    [task] = client.get("/api/incidents").json()
    assert task["mine"] and task["status"] == "in_progress" and "phone" not in task
    assert client.get("/api/notifications").json()["items"][0]["title"] == "New task for you"
    assert client.patch(change, json={"priority": "urgent"}).status_code == 403
    assert client.patch(change, json={"status": "dismissed"}).status_code == 403
    assert client.patch(change, json={"status": "resolved", "note": "New washer"}).json()["status"] == "resolved"
    assert client.patch(change, json={"status": "resolved"}).status_code in (403, 404, 409)

    steps = client.get(url, headers=code).json()["history"]
    assert [s["status"] for s in steps] == ["new", "verified", "in_progress", "resolved"]
    assert all(set(s) == {"status", "at"} for s in steps)  # no staff names or notes for the reporter
    assert client.get("/api/incidents/public").json() == []

    db.execute("UPDATE incidents SET updated_at = '2020-01-01T00:00:00+00:00'")
    housekeeping.clean()
    assert db.row("SELECT photo, phone FROM incidents") == {"photo": None, "phone": None}


def test_volunteer_takes_and_gives_back_a_task(client):
    client.post("/api/incidents", data=REPORT)
    sign_in(client, "control")
    [item] = client.get("/api/incidents").json()
    change = f"/api/incidents/{item['id']}"
    client.patch(change, json={"status": "verified"})
    me = sign_in(client, "volunteer")
    assert client.patch(change, json={"status": "resolved"}).status_code == 403  # take it first
    assert client.patch(change, json={"assigned_to": me["id"]}).json()["mine"] is True
    assert client.patch(change, json={"assigned_to": None}).json()["status"] == "verified"


def test_private_kinds_never_show_on_the_map(client):
    client.post("/api/incidents", data=REPORT | {"kind": "harassment"})
    sign_in(client, "control")
    [item] = client.get("/api/incidents").json()
    assert item["priority"] == "urgent"
    client.patch(f"/api/incidents/{item['id']}", json={"status": "verified"})
    assert client.get("/api/incidents/public").json() == []


def test_a_pilgrim_cannot_be_given_a_task(client):
    client.post("/api/incidents", data=REPORT)
    pilgrim = sign_in(client, "pilgrim")
    sign_in(client, "control")
    [item] = client.get("/api/incidents").json()
    assert client.patch(f"/api/incidents/{item['id']}", json={"assigned_to": pilgrim["id"]}).status_code == 422


def test_bad_photo_is_refused(client):
    answer = client.post("/api/incidents", data=REPORT, files={"photo": ("a.jpg", b"not a photo", "image/jpeg")})
    assert answer.status_code == 400 or answer.status_code == 415 or answer.status_code == 422
    assert db.rows("SELECT * FROM incidents") == []
