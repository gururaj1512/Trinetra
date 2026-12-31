"""Emergency video calls: ringing, one winner, the connection between two browsers, and what happens when it fails."""

import base64
import hashlib
import hmac
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from starlette.websockets import WebSocketDisconnect

from app import db
from app.services import accounts, calls, housekeeping

from .conftest import sign_in

CALL = {"reason": "injury", "phone": "+91 00000 00000", "details": "Fell on the steps", "lat": 25.43, "lon": 81.88}


def cookie(client, role: str) -> dict:
    """Headers for one person, so several can be signed in during the same test."""
    client.cookies.clear()
    sign_in(client, role)
    value = client.cookies["trinetra_session"]
    client.cookies.clear()
    return {"Cookie": f"trinetra_session={value}"}


def until(line, kind: str, **wanted) -> dict:
    """Read messages up to the one that fits. A missing message makes the test hang, so keep the list short."""
    for _ in range(12):
        message = line.receive_json()
        body = message.get("call", message)
        if message["type"] == kind and all(body.get(k) == v for k, v in wanted.items()):
            return message
    raise AssertionError(f"no {kind} message with {wanted}")


def ringing(line, count: int) -> list[dict]:
    for _ in range(12):
        message = line.receive_json()
        if message["type"] == "ringing" and len(message["calls"]) == count:
            return message["calls"]
    raise AssertionError("the list of ringing calls never fitted")


def test_everyone_rings_and_the_first_to_pick_up_wins(client):
    first = cookie(client, "medical")
    accounts.create("Second", "second@test.example", "second-test", "medical")
    client.post("/api/session", json={"email": "second@test.example", "password": "second-test"})
    second = {"Cookie": f"trinetra_session={client.cookies['trinetra_session']}"}
    client.cookies.clear()
    with client.websocket_connect("/api/calls/team", headers=first) as a, \
            client.websocket_connect("/api/calls/team", headers=second) as b:
        ringing(a, 0)
        ringing(b, 0)
        assert client.get("/api/calls/duty").json() == {"on_duty": 2, "free": 2}
        made = client.post("/api/calls", json=CALL)
        assert made.status_code == 201
        url = f"/api/calls/{made.json()['reference']}"
        for line in (a, b):
            [shown] = ringing(line, 1)
            assert (shown["details"], shown["phone"]) == (CALL["details"], CALL["phone"])
            assert "token_hash" not in shown
        with ThreadPoolExecutor(2) as pool:  # both press the button together
            answers = list(pool.map(lambda who: client.post(f"{url}/answer", headers=who), (first, second)))
        assert sorted(r.status_code for r in answers) == [200, 409]
        assert "already took this call" in next(r for r in answers if r.status_code == 409).json()["detail"]
        ringing(a, 0)
        ringing(b, 0)
        assert client.get("/api/calls/duty").json() == {"on_duty": 2, "free": 1}


def test_two_browsers_exchange_connection_messages(client):
    doctor = cookie(client, "medical")
    with client.websocket_connect("/api/calls/team", headers=doctor):
        made = client.post("/api/calls", json=CALL).json()
        url = f"/api/calls/{made['reference']}"
        with client.websocket_connect(f"{url}/line") as caller:
            caller.send_json({"token": made["token"]})
            seen = until(caller, "call", status="ringing")
            assert seen["other_connected"] is False
            assert "phone" not in seen["call"]
            assert client.post(f"{url}/answer", headers=doctor).status_code == 200
            assert until(caller, "call", status="active")["call"]["doctor"] == "Medical"
            with client.websocket_connect(f"{url}/line", headers=doctor) as medic:
                medic.send_json({"token": None})
                assert until(medic, "call", status="active")["other_connected"] is True
                caller.send_json({"sdp": "offer"})
                assert until(medic, "signal")["data"] == {"sdp": "offer"}
                medic.send_json({"sdp": "answer"})
                assert until(caller, "signal")["data"] == {"sdp": "answer"}
                advice = client.patch(url, json={"advice": "Keep the leg still"}, headers=doctor)
                assert advice.status_code == 200
                assert until(caller, "call", advice="Keep the leg still")
                token = {"X-Call-Token": made["token"]}
                assert client.post(f"{url}/end", headers=token).status_code == 204
                assert until(medic, "call", status="ended")["call"]["ended_by"] == "caller"
    assert client.get(url, headers=token).json()["status"] == "ended"
    assert client.get(f"{url}/ice", headers=token).status_code == 409


def test_a_newer_page_replaces_the_older_one(client):
    doctor = cookie(client, "medical")
    with client.websocket_connect("/api/calls/team", headers=doctor):
        made = client.post("/api/calls", json=CALL).json()
        url = f"/api/calls/{made['reference']}/line"
        with client.websocket_connect(url) as old:
            old.send_json({"token": made["token"]})
            until(old, "call")
            with client.websocket_connect(url) as new:
                new.send_json({"token": made["token"]})
                until(new, "call")
                with pytest.raises(WebSocketDisconnect) as closed:
                    until(old, "nothing more")
                assert closed.value.code == 4001


def test_strangers_cannot_listen_or_act(client):
    doctor = cookie(client, "medical")
    for headers in ({}, cookie(client, "volunteer")):
        with client.websocket_connect("/api/calls/team", headers=headers) as line, pytest.raises(WebSocketDisconnect):
            line.receive_json()
    with client.websocket_connect("/api/calls/team", headers=doctor):
        made = client.post("/api/calls", json=CALL).json()
        url = f"/api/calls/{made['reference']}"
        for hello in ('{"token": "wrong"}', '{"token": 5}', "[]", "nonsense"):
            with client.websocket_connect(f"{url}/line") as line, pytest.raises(WebSocketDisconnect):
                line.send_text(hello)
                line.receive_json()
        for method, path in (("get", ""), ("get", "/ice"), ("post", "/end")):
            assert getattr(client, method)(url + path).status_code == 404
        assert client.post(f"{url}/sos", json={}).status_code == 404
        assert client.post(f"{url}/answer", headers=cookie(client, "control")).status_code == 403
        assert client.get("/api/calls", headers=cookie(client, "volunteer")).status_code == 403


def test_nobody_on_duty(client):
    assert client.post("/api/calls", json=CALL).status_code == 409
    doctor = cookie(client, "medical")
    with client.websocket_connect("/api/calls/team", headers=doctor) as line:
        ringing(line, 0)
        assert client.put("/api/calls/duty", json={"on_duty": False}, headers=doctor).status_code == 200
        assert client.post("/api/calls", json=CALL).status_code == 409
        client.put("/api/calls/duty", json={"on_duty": True}, headers=doctor)
        assert client.post("/api/calls", json=CALL).status_code == 201
    with client.websocket_connect("/api/calls/team", headers=cookie(client, "admin")) as line:
        ringing(line, 0)  # administrators take calls only after switching it on
        assert client.get("/api/calls/duty").json()["on_duty"] == 0


def test_unanswered_and_abandoned_calls_are_closed(client, monkeypatch):
    doctor = cookie(client, "medical")
    with client.websocket_connect("/api/calls/team", headers=doctor) as line:
        missed = client.post("/api/calls", json=CALL).json()["reference"]
        abandoned = client.post("/api/calls", json=CALL).json()["reference"]
        ringing(line, 2)
        db.execute("UPDATE calls SET created_at = '2020-01-01T00:00:00+00:00' WHERE reference = ?", missed)
        calls.sweep()
        for key in calls._left:
            calls._left[key] -= calls.HANG_UP_SECONDS + 1
        calls.sweep()
        ringing(line, 0)
    states = {r["reference"]: r["status"] for r in db.rows("SELECT reference, status FROM calls")}
    assert states == {missed: "missed", abandoned: "cancelled"}
    [alert] = [a for a in client.get("/api/alerts", headers=doctor).json() if a["kind"] == "call"]
    assert alert["severity"] == "critical"
    assert client.get("/api/calls", headers=doctor).json()["to_call_back"] == 1
    assert client.patch(f"/api/calls/{missed}", json={"called_back": True}, headers=doctor).status_code == 200
    assert client.get("/api/calls", headers=doctor).json()["to_call_back"] == 0
    assert not [a for a in client.get("/api/alerts", headers=doctor).json() if a["kind"] == "call"]


def test_a_waiting_caller_still_rings_when_a_doctor_becomes_free(client):
    def waited(reference: str, seconds: int) -> str:
        stamp = (datetime.now(UTC) - timedelta(seconds=seconds)).isoformat(timespec="seconds")
        db.execute("UPDATE calls SET created_at = ? WHERE reference = ?", stamp, reference)
        calls.sweep()
        return db.row("SELECT status FROM calls WHERE reference = ?", reference)["status"]

    doctor = cookie(client, "medical")
    with client.websocket_connect("/api/calls/team", headers=doctor) as line:
        current = f"/api/calls/{client.post('/api/calls', json=CALL).json()['reference']}"
        client.post(f"{current}/answer", headers=doctor)
        waiting = client.post("/api/calls", json=CALL).json()["reference"]
        assert waited(waiting, 100) == "ringing"  # the only doctor is in a call
        client.post(f"{current}/end", headers=doctor)
        ringing(line, 1)
        assert waited(waiting, 105) == "ringing"  # free since a moment ago, so it rings for a full minute
        calls._queue["last_full"] -= timedelta(seconds=calls.RING_SECONDS + 1)
        assert waited(waiting, 170) == "missed"


def test_one_shared_network_does_not_block_other_callers(client):
    with client.websocket_connect("/api/calls/team", headers=cookie(client, "medical")):
        for path in ("/api/calls", "/api/sos"):
            body = CALL if path == "/api/calls" else {"need": "ambulance", "lat": 25.4, "lon": 81.9}
            same = [client.post(path, json=body | {"phone": "+91 00000 00000"}).status_code for _ in range(7)]
            assert same == [201] * 6 + [429]
            assert client.post(path, json=body | {"phone": "+91 00000 00001"}).status_code == 201


def test_a_lost_connection_ends_the_call_after_a_while(client):
    doctor = cookie(client, "medical")
    with client.websocket_connect("/api/calls/team", headers=doctor):
        url = f"/api/calls/{client.post('/api/calls', json=CALL).json()['reference']}"
        client.post(f"{url}/answer", headers=doctor)
        calls.sweep()
        assert client.get(url, headers=doctor).json()["status"] == "active"
        for key in calls._left:
            calls._left[key] -= calls.LOST_SECONDS + 1
        calls.sweep()
        found = client.get(url, headers=doctor).json()
        assert (found["status"], found["ended_by"]) == ("ended", "connection")
        second = f"/api/calls/{client.post('/api/calls', json=CALL).json()['reference']}"
        assert client.post(f"{second}/answer", headers=doctor).status_code == 200  # free again


def test_an_ambulance_from_a_call_is_followed_with_the_same_code(client):
    doctor = cookie(client, "medical")
    with client.websocket_connect("/api/calls/team", headers=doctor):
        made = client.post("/api/calls", json=CALL | {"lat": None, "lon": None}).json()
        url = f"/api/calls/{made['reference']}"
        client.post(f"{url}/answer", headers=doctor)
        assert client.post(f"{url}/sos", json={}, headers=doctor).status_code == 422
        sos = client.post(f"{url}/sos", json={"lat": 25.4, "lon": 81.9}, headers=doctor).json()["reference"]
        assert client.post(f"{url}/sos", json={}, headers=doctor).json()["reference"] == sos  # never two
    followed = client.get(f"/api/sos/{sos}", headers={"X-Sos-Token": made["token"]}).json()
    assert (followed["status"], followed["need"], followed["phone"]) == ("accepted", "ambulance", CALL["phone"])


def test_calls_belong_to_the_account_and_are_deleted(client, settings, monkeypatch):
    doctor, volunteer = cookie(client, "medical"), cookie(client, "volunteer")
    with client.websocket_connect("/api/calls/team", headers=doctor) as line:
        first = client.post("/api/calls", json=CALL, headers=volunteer).json()["reference"]
        client.post("/api/calls", json=CALL, headers=volunteer)
        [shown] = [c for c in ringing(line, 1) if c["reference"] != first] or ringing(line, 1)
        assert shown["caller_role"] == "volunteer"
        url = f"/api/calls/{shown['reference']}"
        client.post(f"{url}/answer", headers=doctor)
        client.patch(url, json={"advice": "Rest in the shade"}, headers=doctor)
        client.post(f"{url}/end", headers=doctor)
    mine = client.get("/api/me", headers=volunteer).json()["calls"]
    assert [(c["status"], c["advice"]) for c in mine] == [("ended", "Rest in the shade"), ("cancelled", None)]
    assert client.get("/api/notifications", headers=volunteer).json()["items"][0]["title"] == "Advice from Medical"
    db.execute("UPDATE calls SET created_at = '2020-01-01T00:00:00+00:00'")
    monkeypatch.setattr(settings, "demo_mode", True)
    housekeeping.clean()
    assert db.rows("SELECT id FROM calls") == []


def test_relay_password_follows_the_turn_standard(client, settings, monkeypatch):
    assert calls.ice_servers("V-1") == [{"urls": ["stun:stun.cloudflare.com:3478"]}]
    monkeypatch.setattr(settings, "turn_host", "turn.example")
    monkeypatch.setattr(settings, "turn_secret", "not-a-real-secret")
    relay = calls.ice_servers("V-1")[1]
    assert relay["urls"][0] == "turn:turn.example:3478?transport=udp"
    expected = hmac.new(b"not-a-real-secret", relay["username"].encode(), hashlib.sha1).digest()
    assert relay["credential"] == base64.b64encode(expected).decode()
