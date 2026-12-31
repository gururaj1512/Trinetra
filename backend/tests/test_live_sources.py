"""Official warnings, air quality, traffic and driving time, with recorded answer formats."""

from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app import db
from app.services import conditions, http_cache, official_warnings, traffic
from app.services.http_cache import SourceUnavailable

from .conftest import sign_in
from .test_api import SOS

AROUND = "25.0,81.0 26.0,81.0 26.0,82.5 25.0,82.5 25.0,81.0"
ELSEWHERE = "10.0,76.0 11.0,76.0 11.0,77.0 10.0,77.0 10.0,76.0"


def answer(content, status=200):
    return httpx.Response(status, text=content, request=httpx.Request("GET", "http://x"))


def cap(severity="Severe", kind="Alert", status="Actual", hours=6, references=""):
    expires = (datetime.now(UTC) + timedelta(hours=hours)).isoformat(timespec="seconds")
    return f"""<?xml version="1.0"?><cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">
    <cap:identifier>1</cap:identifier><cap:sender>Uttar-Pradesh-SDMA</cap:sender>
    <cap:sent>2026-12-30T21:38:19+05:30</cap:sent><cap:status>{status}</cap:status><cap:msgType>{kind}</cap:msgType>
    <cap:references>{references}</cap:references>
    <cap:info><cap:language>HI</cap:language><cap:event>कोहरा</cap:event><cap:headline>घना कोहरा</cap:headline>
      <cap:severity>{severity}</cap:severity><cap:expires>{expires}</cap:expires></cap:info>
    <cap:info><cap:language>en-IN</cap:language><cap:event>Dense Fog</cap:event><cap:severity>{severity}</cap:severity>
      <cap:headline>Dense fog tonight</cap:headline><cap:instruction>Drive slowly</cap:instruction>
      <cap:expires>{expires}</cap:expires></cap:info></cap:alert>"""


@pytest.fixture
def sachet(client, monkeypatch):
    """A stand-in for the service: {identifier: (message, polygon)}."""
    published = {}
    monkeypatch.setattr(official_warnings, "_waiting", [])
    monkeypatch.setattr(http_cache, "_status", {})

    def check():
        monkeypatch.setattr(official_warnings, "_tried_at", float("-inf"))
        official_warnings.refresh()

    def get(url, **_):
        url = str(url)
        identifier = url.rsplit("=", 1)[-1]
        if "Polygon" in url:
            area = published[identifier][1]
            return answer(f"<alert><identifier>{identifier}</identifier><polygon>{area}</polygon></alert>")
        if "FetchXMLFile" in url:
            return answer(published[identifier][0])
        return answer("".join(
            f'<dd><a href="https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier={i}">Fog</a></dd>'
            for i in reversed(published)))

    monkeypatch.setattr(httpx, "get", get)
    monkeypatch.setattr(official_warnings, "_checked_at", float("-inf"))
    return published, check


def test_only_warnings_for_this_place_count(sachet):
    published, check = sachet
    published.update({"1": (cap("Extreme"), ELSEWHERE), "2": (cap(), AROUND), "3": (cap(hours=-1), AROUND),
                      "4": (cap(status="Test"), AROUND), "5": ("<broken", AROUND)})
    with pytest.raises(SourceUnavailable):
        official_warnings.current()  # never "no warnings" before the first check
    check()
    data = official_warnings.current()
    [warning] = data["items"]
    assert (warning["headline"], warning["headline_hi"], warning["sender"]) == (
        "Dense fog tonight", "घना कोहरा", "Uttar-Pradesh-SDMA")
    assert official_warnings.risk(data) == (65, "Official: Dense fog tonight")


def test_a_cancelled_warning_disappears(sachet):
    published, check = sachet
    published["1"] = (cap(), AROUND)
    check()
    assert len(official_warnings.current()["items"]) == 1
    published["2"] = (cap(kind="Cancel", references="Uttar-Pradesh-SDMA,IN-1_65,2026-12-30T21:38:19+05:30"), AROUND)
    check()
    assert official_warnings.current()["items"] == []


@pytest.mark.parametrize("change", [{"kind": "Cancel"}, {"severity": "Extreme"}])
def test_an_update_may_keep_the_same_number(sachet, change):
    published, check = sachet
    published["7"] = (cap(severity="Moderate"), AROUND)
    check()
    assert official_warnings.current()["items"][0]["severity"] == "Moderate"
    severity = change.pop("severity", "Moderate")
    published["7"] = (cap(severity, references="IMD-Lucknow,IN-7_65,2026-12-31T13:22:02+05:30", **change), AROUND)
    check()
    left = [w["severity"] for w in official_warnings.current()["items"]]
    assert left == ([] if "kind" in change else ["Extreme"])


def test_an_expired_warning_is_read_again_only_when_its_entry_changes(sachet, monkeypatch):
    published, check = sachet
    published["8"] = (cap(hours=-1), AROUND)
    check()
    published["8"] = (cap(), AROUND)
    check()
    assert official_warnings.current()["items"] == []  # the list still shows the old entry, so nothing was asked
    monkeypatch.setattr(official_warnings, "_listed", lambda page: {"8": "changed"})
    check()
    assert len(official_warnings.current()["items"]) == 1


def test_a_failed_check_is_not_reported_as_all_clear(sachet, monkeypatch):
    _, check = sachet
    monkeypatch.setattr(httpx, "get", lambda *a, **k: answer("maintenance"))
    check()
    official_warnings.refresh()  # an idle tick between two checks must not look like an answer
    [status] = [s for s in http_cache.health() if s["name"] == "official warnings"]
    assert not status["ok"]
    with pytest.raises(SourceUnavailable):
        official_warnings.current()


@pytest.mark.parametrize(("aqi", "score", "word"), [
    (40, 5, "good"), (120, 25, "sensitive"), (159, 40, "unhealthy"), (240, 60, "very"), (320, 80, "hazardous")])
def test_air_quality(client, monkeypatch, aqi, score, word):
    times = ["2026-12-31T11:00", "2026-12-31T12:00", "2026-12-31T13:00"]
    body = {"current": {"time": times[1], "pm2_5": 51.7, "pm10": 53.2, "us_aqi": aqi},
            "hourly": {"time": times, "us_aqi": [400, aqi, None]}}
    monkeypatch.setattr(httpx, "get", lambda *a, **k: httpx.Response(200, json=body, request=httpx.Request("GET", "http://x")))
    data = conditions.air()
    assert data["hours"] == [{"time": "2026-12-31T12:00", "aqi": aqi}]
    got, reason = conditions._air_risk(data)
    assert got == score
    assert word in reason


def test_traffic_needs_a_key_and_stays_near_the_event(client, settings, monkeypatch):
    calls = []
    monkeypatch.setattr(httpx, "get", lambda url, **k: calls.append((url, k)) or answer("png"))
    x, y = 11915, 6979  # zoom 14 tile over the Sangam
    assert client.get(f"/api/traffic/14/{x}/{y}.png").status_code == 404
    monkeypatch.setattr(settings, "tomtom_api_key", "secret")
    traffic._tiles.clear()
    assert traffic.near_event(14, x, y) is True
    assert client.get("/api/event").json()["traffic"] is True
    for _ in range(2):
        assert client.get(f"/api/traffic/14/{x}/{y}.png").status_code == 200
    assert len(calls) == 1  # the second answer came from memory
    assert "secret" not in calls[0][0]
    assert client.get("/api/traffic/14/100/100.png").status_code == 404
    assert client.get("/api/traffic/2/1/1.png").status_code == 404


def test_nearest_camps_with_driving_time(client, monkeypatch):
    client.post("/api/sos", json=SOS)
    sign_in(client, "medical")
    for name, lat in (("Far", 25.60), ("Near", 25.43)):
        client.post("/api/camps", json={"name": name, "lat": lat, "lon": 81.88})
    [sos] = client.get("/api/medical/sos").json()
    url = f"/api/medical/sos/{sos['id']}/camps"
    assert [(c["name"], c["drive_minutes"]) for c in client.get(url).json()] == [("Near", None), ("Far", None)]
    monkeypatch.setattr(httpx, "get", lambda *a, **k: answer('{"routes": [{"duration": 430}]}'))
    assert client.get(url).json()[0]["drive_minutes"] == 7


def test_system_status_shows_how_sources_behave(admin, monkeypatch):
    monkeypatch.setattr(db, "now", lambda: "2026-12-31T00:00:00+00:00")
    with pytest.raises(SourceUnavailable):
        conditions.air()
    [air] = [s for s in admin.get("/api/admin/system").json()["sources"] if s["name"] == "air quality"]
    assert air["ok"] is False
