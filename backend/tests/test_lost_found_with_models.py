from app import media
from tests.test_footage_with_models import report


def test_missing_and_found_reports_match_and_reunite(admin, photo):
    missing = report(admin, photo, "person_a_1", name="Asha", age="9", place="Sangam")
    assert missing["possible_matches"] == 0
    other = report(admin, photo, "person_b_1", kind="found")
    assert other["possible_matches"] == 0
    found = report(admin, photo, "person_a_2", kind="found", place="Arail camp")
    assert found["possible_matches"] == 1

    cases = {c["reference"]: c for c in admin.get("/api/lost-found/cases").json()}
    assert cases[missing["reference"]]["pending"] == cases[found["reference"]]["pending"] == 1
    detail = admin.get(f"/api/lost-found/cases/{cases[missing['reference']]['id']}").json()
    [match] = detail["sightings"]
    assert match["strength"] == "strong"
    assert match["other_reference"] == found["reference"]
    assert "token_hash" not in detail

    # The family sees nothing specific until staff confirm.
    headers = {"X-Case-Token": missing["token"]}
    url = f"/api/lost-found/track/{missing['reference']}"
    before = admin.get(url, headers=headers).json()
    assert before["confirmed_sightings"] == []
    assert before["being_reviewed"] == 1
    admin.patch(f"/api/lost-found/sightings/{match['id']}", json={"status": "confirmed"})
    after = admin.get(url, headers=headers).json()
    assert after["confirmed_sightings"][0]["place"] == "Arail camp"
    assert "contact_phone" not in str(after)

    admin.patch(f"/api/lost-found/cases/{detail['id']}", json={"status": "reunited"})
    statuses = {c["reference"]: c["status"] for c in admin.get("/api/lost-found/cases?status=all").json()}
    assert statuses[missing["reference"]] == statuses[found["reference"]] == "reunited"
    assert statuses[other["reference"]] == "open"


def test_photo_problems_are_explained(client, photo):
    def check(name):
        return client.post("/api/lost-found/photo-check", files={"photo": photo(name)})

    assert len(check("group").json()["faces"]) == 7
    refused = check("fire")
    assert refused.status_code == 422
    assert "No clear face" in refused.json()["detail"]
    bad = client.post("/api/lost-found/photo-check", files={"photo": ("x.jpg", b"nope", "image/jpeg")})
    assert bad.status_code == 415


def test_chosen_face_is_the_one_searched(admin, photo):
    report(admin, photo, "person_a_1")
    faces = admin.post("/api/lost-found/photo-check", files={"photo": photo("group")}).json()["faces"]
    results = [report(admin, photo, "group", kind="found", face_index=str(i))["possible_matches"]
               for i in range(len(faces))]
    assert sum(results) == 1


def test_withdrawing_deletes_face_data(admin, photo, database, settings):
    created = report(admin, photo)
    path = database.row("SELECT path FROM case_photos")["path"]
    assert media.media_path(path)
    url = f"/api/lost-found/track/{created['reference']}"
    admin.delete("/api/session")  # signed in, the reporter would not need the code
    assert admin.delete(url, headers={"X-Case-Token": "wrong"}).status_code == 404
    assert admin.delete(url, headers={"X-Case-Token": created["token"]}).status_code == 200
    assert database.rows("SELECT * FROM case_photos") == []
    assert media.media_path(path) is None


def test_rejected_report_leaves_nothing_behind(client, photo, database):
    response = client.post("/api/lost-found/cases", files=[("photos", photo("fire"))], data={
        "kind": "missing", "consent": "true", "contact_name": "T", "contact_phone": "12345678"})
    assert response.status_code == 422
    assert database.rows("SELECT * FROM cases") == []
