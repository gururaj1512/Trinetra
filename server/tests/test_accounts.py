from fastapi.testclient import TestClient

from trinetra.main import app


def test_sign_up_cannot_choose_a_role():
    client = TestClient(app)
    body = {"email": "a@example.org", "name": "A", "password": "long enough", "role": "admin"}
    assert client.post("/api/auth/register", json=body).json()["role"] == "pilgrim"
    assert client.get("/api/analyses").status_code == 403


def test_login_logout_and_wrong_password(account):
    account("Asha")
    client = TestClient(app)
    assert (
        client.post("/api/auth/login", json={"email": "asha@example.org", "password": "wrong password"}).status_code
        == 401
    )
    assert client.get("/api/auth/me").status_code == 401
    assert (
        client.post("/api/auth/login", json={"email": "ASHA@example.org", "password": "correct horse"}).status_code
        == 200
    )
    assert client.get("/api/auth/me").json()["name"] == "Asha"
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401


def test_repeated_logins_are_slowed_down():
    client = TestClient(app)
    body = {"email": "x@example.org", "password": "wrong password"}
    codes = [client.post("/api/auth/login", json=body).status_code for _ in range(11)]
    assert codes[:10] == [401] * 10 and codes[10] == 429


def test_only_admins_change_roles(account):
    admin, asha = account("Boss", "admin"), account("Asha")
    assert asha.patch(f"/api/users/{asha.user_id}", json={"role": "admin"}).status_code == 403
    assert admin.patch(f"/api/users/{asha.user_id}", json={"role": "medical"}).json()["role"] == "medical"
    assert admin.patch(f"/api/users/{admin.user_id}", json={"role": "pilgrim"}).status_code == 400


def test_changes_from_other_websites_are_refused(account):
    reply = account("Asha").post("/api/auth/logout", headers={"Sec-Fetch-Site": "cross-site"})
    assert reply.status_code == 403


def test_errors_never_repeat_the_password():
    reply = TestClient(app).post("/api/auth/login", json={"email": "bad", "password": "secret1"})
    assert reply.status_code == 422 and "secret1" not in reply.text


def test_files_outside_the_web_app_are_not_served():
    client = TestClient(app)
    assert "root:" not in client.get("/..%2f..%2f..%2f..%2f..%2fetc/passwd").text
    assert client.get("/api/nothing").status_code == 404
