"""Family tracking, medical requests and alerts."""

from datetime import timedelta

from trinetra.db import Alert, Location, now


def share(client, lat, lon, accuracy=5):
    return client.put("/api/family/location", json={"lat": lat, "lon": lon, "accuracy_m": accuracy})


def family(owner, *others, **settings):
    group = owner.post("/api/family", json={"name": "Home", **settings}).json()
    for other in others:
        assert other.post("/api/family/join", json={"code": group["code"].lower()}).status_code == 200
    return group


def test_members_apart_are_alerted_once(account, db):
    asha, ravi = account("Asha"), account("Ravi")
    family(asha, ravi)
    share(asha, 25.4300, 81.8800)
    share(ravi, 25.4320, 81.8800)  # about 220 m
    assert asha.get("/api/alerts").json() == []
    share(ravi, 25.4400, 81.8800)  # about 1.1 km
    share(ravi, 25.4401, 81.8800)
    assert [a["title"] for a in asha.get("/api/alerts").json()] == ["Ravi is more than 500 m away from you"]
    assert len(ravi.get("/api/alerts").json()) == 1
    members = asha.get("/api/family").json()[0]["members"]
    assert members[0]["name"] == "Asha" and 1050 < members[1]["distance_m"] < 1180


def test_poor_gps_and_old_positions_raise_no_alert(account, db):
    asha, ravi = account("Asha"), account("Ravi")
    family(asha, ravi)
    share(asha, 25.4300, 81.8800, accuracy=900)
    share(ravi, 25.4400, 81.8800)
    assert db.query(Alert).count() == 0
    db.get(Location, asha.user_id).updated_at = now() - timedelta(hours=1)
    db.get(Location, asha.user_id).accuracy_m = 5
    db.commit()
    share(ravi, 25.4400, 81.8801)
    assert db.query(Alert).count() == 0
    member = next(m for m in ravi.get("/api/family").json()[0]["members"] if m["name"] == "Asha")
    assert member["fresh"] is False


def test_unknown_position_is_not_invented_and_sharing_can_stop(account):
    asha, ravi = account("Asha"), account("Ravi")
    family(asha, ravi)
    assert asha.get("/api/family").json()[0]["members"][1]["lat"] is None
    share(ravi, 25.43, 81.88)
    assert asha.get("/api/family").json()[0]["members"][1]["lat"] == 25.43
    ravi.delete("/api/family/location")
    assert asha.get("/api/family").json()[0]["members"][1]["lat"] is None


def test_groups_are_private(account):
    asha, ravi, eve = account("Asha"), account("Ravi"), account("Eve")
    group = family(asha, ravi)
    assert eve.get("/api/family").json() == []
    assert eve.post("/api/family/join", json={"code": "AAAAAAAA"}).status_code == 404
    assert ravi.delete(f"/api/family/{group['id']}/members/{asha.user_id}").status_code == 403
    assert asha.delete(f"/api/family/{group['id']}/members/{ravi.user_id}").status_code == 204
    assert ravi.get("/api/family").json() == []
    asha.delete(f"/api/family/{group['id']}/members/{asha.user_id}")
    assert asha.get("/api/family").json() == []


def test_sos_to_arrival(account):
    asha, medic = account("Asha"), account("Doc", "medical")
    spot = {"lat": 25.43, "lon": 81.88}
    request = asha.post("/api/medical/requests", json=spot).json()
    assert asha.post("/api/medical/requests", json=spot).json()["id"] == request["id"]
    assert medic.get("/api/alerts").json()[0]["title"] == "SOS from Asha"

    van = medic.post("/api/medical/ambulances", json={"name": "Van 1", "phone": "9", "lat": 25.45, "lon": 81.88}).json()
    url = f"/api/medical/requests/{request['id']}"
    assert asha.post(f"{url}/assign", json={"ambulance_id": van["id"]}).status_code == 403
    assert medic.post(f"{url}/status", json={"status": "arrived"}).status_code == 409
    assigned = medic.post(f"{url}/assign", json={"ambulance_id": van["id"]}).json()
    assert assigned["eta_minutes"] == 10  # 2.2 km in a straight line
    assert medic.get("/api/medical/ambulances").json()[0]["busy"] is True

    medic.post(f"{url}/status", json={"status": "en_route"})
    medic.put(f"/api/medical/ambulances/{van['id']}/position", json={"lat": 25.432, "lon": 81.88})
    mine = asha.get("/api/medical/requests").json()[0]
    assert mine["eta_minutes"] == 1 and mine["ambulance"]["name"] == "Van 1"
    for status in ("arrived", "completed"):
        assert medic.post(f"{url}/status", json={"status": status}).status_code == 200
    assert medic.get("/api/medical/ambulances").json()[0]["busy"] is False
    assert [h["status"] for h in asha.get("/api/medical/requests").json()[0]["history"]] == [
        "pending",
        "assigned",
        "en_route",
        "arrived",
        "completed",
    ]


def test_requests_are_private_and_one_ambulance_does_one_job(account):
    asha, ravi, medic = account("Asha"), account("Ravi"), account("Doc", "medical")
    spot = {"lat": 25.43, "lon": 81.88}
    first, second = (c.post("/api/medical/requests", json=spot).json() for c in (asha, ravi))
    assert [r["id"] for r in ravi.get("/api/medical/requests").json()] == [second["id"]]
    assert ravi.post(f"/api/medical/requests/{first['id']}/cancel").status_code == 404
    van = medic.post("/api/medical/ambulances", json={"name": "Van 1"}).json()
    body = {"ambulance_id": van["id"]}
    assert medic.post(f"/api/medical/requests/{first['id']}/assign", json=body).json()["eta_minutes"] is None
    assert medic.post(f"/api/medical/requests/{second['id']}/assign", json=body).status_code == 409
    assert asha.post(f"/api/medical/requests/{first['id']}/cancel").json()["status"] == "cancelled"
    assert medic.post(f"/api/medical/requests/{second['id']}/assign", json=body).status_code == 200


def test_broadcast_reaches_everyone_and_staff_alerts_do_not(account):
    admin, asha = account("Boss", "admin"), account("Asha")
    assert asha.post("/api/alerts/broadcast", json={"title": "Fake"}).status_code == 403
    notice = admin.post("/api/alerts/broadcast", json={"title": "Bridge 3 closed", "severity": "warning"}).json()
    assert asha.get("/api/alerts").json()[0]["title"] == "Bridge 3 closed"
    assert asha.post(f"/api/alerts/{notice['id']}/acknowledge").status_code == 403
    assert admin.post(f"/api/alerts/{notice['id']}/acknowledge").json()["acknowledged"] is True
