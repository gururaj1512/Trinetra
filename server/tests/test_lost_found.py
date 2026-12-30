from datetime import timedelta

import numpy as np
from conftest import person, photo

from trinetra.db import Case, Match, SeenFace, now
from trinetra.modules import lost_found


def report(client, kind="missing", photos=(), **fields):
    files = [("photos", (f"p{i}.png", data, "image/png")) for i, data in enumerate(photos)]
    return client.post("/api/cases", data={"kind": kind, "consent": "true", **fields}, files=files or None)


def track(seed, noise=0.0, quality=0.8, first=3.0):
    crop = np.zeros((64, 64, 3), np.uint8)
    return {"mean": person(seed, noise, 7), "quality": quality, "first": first, "last": first + 2, "crop": crop}


def test_missing_and_found_reports_of_one_person_match(account, fake_faces):
    admin, parent, helper = account("Boss", "admin"), account("Asha"), account("Ravi")
    missing = report(parent, photos=[photo((1, 0))], name="Meera", age=7).json()
    assert missing["under_review"] == 0
    found = report(helper, "found", [photo((1, 0.5))], place="Gate 4 help desk", contact_phone="555").json()
    report(helper, "found", [photo((2, 0))])

    seen = admin.get(f"/api/cases/{missing['id']}").json()
    assert [m["other_case_id"] for m in seen["matches"]] == [found["id"]]
    assert seen["matches"][0]["strength"] == "strong"


def test_reporter_learns_the_place_only_after_staff_confirm(account, fake_faces):
    admin, parent, helper = account("Boss", "admin"), account("Asha"), account("Ravi")
    case_id = report(parent, photos=[photo((1, 0))], name="Meera").json()["id"]
    report(helper, "found", [photo((1, 0.5))], place="Gate 4 help desk", contact_phone="555")

    mine = parent.get(f"/api/cases/{case_id}").json()
    assert mine["matches"] == [] and mine["under_review"] == 1
    assert parent.get("/api/alerts").json() == []

    match = admin.get(f"/api/cases/{case_id}").json()["matches"][0]
    assert parent.get(f"/api/media/{match['file']}").status_code == 404
    assert parent.post(f"/api/matches/{match['id']}/decision", json={"decision": "confirmed"}).status_code == 403
    admin.post(f"/api/matches/{match['id']}/decision", json={"decision": "confirmed"})

    mine = parent.get(f"/api/cases/{case_id}").json()
    assert mine["status"] == "located" and len(mine["matches"]) == 1
    assert parent.get(f"/api/media/{match['file']}").status_code == 200
    alert = parent.get("/api/alerts").json()[0]
    assert "Meera" in alert["title"] and "Gate 4" in alert["body"] and "555" in alert["body"]
    assert helper.get("/api/cases").json()[0]["status"] == "located"


def test_rejected_match_is_not_suggested_again(account, fake_faces):
    admin, parent, helper = account("Boss", "admin"), account("Asha"), account("Ravi")
    case_id = report(parent, photos=[photo((1, 0))]).json()["id"]
    report(helper, "found", [photo((1, 0.5))])
    match = admin.get(f"/api/cases/{case_id}").json()["matches"][0]
    admin.post(f"/api/matches/{match['id']}/decision", json={"decision": "rejected"})
    parent.post(f"/api/cases/{case_id}/photos", files=[("photos", ("b.png", photo((1, 0.2)), "image/png"))])
    after = admin.get(f"/api/cases/{case_id}").json()
    assert [m["decision"] for m in after["matches"]] == ["rejected"] and after["status"] == "open"


def test_footage_is_searched_for_open_cases_and_for_later_reports(account, fake_faces, db):
    admin, parent = account("Boss", "admin"), account("Asha")
    first = report(parent, photos=[photo((1, 0))], name="Meera").json()["id"]
    at = now() - timedelta(hours=1)
    hits = lost_found.record_faces(
        db, [track(1, 0.4), track(5), track(9, quality=0.05)], source="gate.mp4", zone_id=None, recorded_at=at
    )
    assert [h["case_id"] for h in hits] == [first]
    assert db.query(SeenFace).count() == 2  # the unusable face is not stored

    second = report(parent, photos=[photo((5, 0.3))]).json()["id"]
    match = admin.get(f"/api/cases/{second}").json()["matches"][0]
    assert match["source"] == "gate.mp4" and match["first_second"] == 3.0
    assert match["seen_at"].startswith((at + timedelta(seconds=3)).strftime("%Y-%m-%dT%H:%M:%S"))


def test_live_camera_keeps_one_entry_per_person(account, fake_faces, db):
    for variant in range(4):
        tracks = [track(3, 0.3, quality=0.5 + variant / 10)]
        lost_found.record_faces(db, tracks, source="Live: Gate", zone_id=None, recorded_at=now())
    assert db.query(SeenFace).count() == 1
    assert round(db.query(SeenFace).one().quality, 1) == 0.8


def test_old_faces_are_deleted_with_their_pictures(account, fake_faces, db, media):
    old = now() - timedelta(hours=100)
    lost_found.record_faces(db, [track(3)], source="old.mp4", zone_id=None, recorded_at=old)
    file = media / db.query(SeenFace).one().file
    assert file.exists()
    lost_found.purge_old_faces(db)
    assert db.query(SeenFace).count() == 0 and not file.exists()


def test_report_without_photo_matches_on_details(account):
    admin, parent, helper = account("Boss", "admin"), account("Asha"), account("Ravi")
    details = {"name": "Kamla Devi", "age": 70, "gender": "female", "clothing": "green saree white shawl"}
    case_id = report(parent, **details).json()["id"]
    report(helper, "found", name="Kamla", age=66, gender="female", clothing="green saree")
    report(helper, "found", name="Kamal", age=68, gender="male", clothing="green kurta")
    report(helper, "found", age=30, gender="female", clothing="green saree")
    matches = admin.get(f"/api/cases/{case_id}").json()["matches"]
    assert len(matches) == 1 and matches[0]["strength"] == "details"


def test_photo_problems_are_explained(account, fake_faces):
    parent = account("Asha")
    empty = parent.post("/api/cases/check-photo", files={"photo": ("a.png", photo(), "image/png")}).json()
    assert not empty["ok"] and "No clear face" in empty["advice"][0]
    crowd = report(parent, photos=[photo((1, 0), (2, 0))])
    assert crowd.status_code == 422 and "More than one person" in crowd.json()["detail"]
    mixed = report(parent, photos=[photo((1, 0)), photo((2, 0))])
    assert mixed.status_code == 422 and "different person" in mixed.json()["detail"]
    assert report(parent, photos=[b"not a photo"]).status_code == 400
    assert report(parent).status_code == 422


def test_consent_is_required(account, fake_faces):
    assert report(account("Asha"), photos=[photo((1, 0))], consent="false").status_code == 422


def test_reports_are_private_and_deletable(account, fake_faces, db, media):
    parent, stranger = account("Asha"), account("Eve")
    case = report(parent, photos=[photo((1, 0))]).json()
    file = case["photos"][0]["file"]
    assert stranger.get(f"/api/cases/{case['id']}").status_code == 404
    assert stranger.get(f"/api/media/{file}").status_code == 404
    assert stranger.delete(f"/api/cases/{case['id']}").status_code == 404
    assert parent.get(f"/api/media/{file}").status_code == 200
    assert parent.delete(f"/api/cases/{case['id']}").status_code == 204
    assert not (media / file).exists() and db.query(Case).count() == 0


def test_deleting_one_side_removes_the_match_from_the_other(account, fake_faces, db):
    parent, helper = account("Asha"), account("Ravi")
    first = report(parent, photos=[photo((1, 0))]).json()["id"]
    report(helper, "found", [photo((1, 0.3))])
    assert db.query(Match).count() == 2
    parent.delete(f"/api/cases/{first}")
    assert db.query(Match).count() == 0


def test_quick_search_ranks_reports_and_footage(account, fake_faces, db):
    admin, parent = account("Boss", "admin"), account("Asha")
    report(parent, photos=[photo((1, 0))], name="Meera")
    lost_found.record_faces(db, [track(1, 0.8), track(4)], source="gate.mp4", zone_id=None, recorded_at=now())
    files = {"photo": ("a.png", photo((1, 0.1)), "image/png")}
    hits = admin.post("/api/faces/search", files=files).json()
    assert [h["kind"] for h in hits] == ["missing", "footage"]
    assert parent.post("/api/faces/search", files=files).status_code == 403
