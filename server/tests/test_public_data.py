"""Hazards, maps and assistant with recorded-shape answers instead of the real services."""

from datetime import date, timedelta

import httpx
import pytest

from trinetra import external
from trinetra.config import get_settings
from trinetra.db import Zone, now
from trinetra.modules import assistant, hazards, maps

TODAY = date(2026, 1, 14)


def weather(**changes):
    hours = [f"2026-01-14T{h:02d}:00" for h in range(24)] + [f"2026-01-15T{h:02d}:00" for h in range(24)]
    calm = {
        "temperature_2m": 20,
        "apparent_temperature": 20,
        "precipitation": 0,
        "weather_code": 1,
        "wind_gusts_10m": 10,
        "visibility": 20000,
    }
    current = {"time": "2026-01-14T06:15", "temperature_2m": 18.4, "relative_humidity_2m": 60, "wind_speed_10m": 7}
    return {"current": current, "hourly": {"time": hours, **{k: [v] * 48 for k, v in (calm | changes).items()}}}


def river(past, ahead):
    days = [(TODAY + timedelta(days=i)).isoformat() for i in range(-len(past), len(ahead))]
    return {"daily": {"time": days, "river_discharge": [*past, *ahead]}}


def level(rows, kind):
    return next(h.level for h in rows if h.kind == kind)


@pytest.mark.parametrize(
    ("kind", "changes", "expected"),
    [
        ("rain", {}, "low"),
        ("rain", {"precipitation": 3}, "high"),
        ("rain", {"precipitation": 6}, "severe"),
        ("heat", {"apparent_temperature": 42}, "high"),
        ("cold", {"apparent_temperature": 3}, "high"),
        ("cold", {"apparent_temperature": -2}, "severe"),
        ("wind", {"wind_gusts_10m": 65}, "high"),
        ("fog", {"visibility": 150}, "high"),
        ("storm", {"weather_code": 95}, "high"),
        ("storm", {}, "low"),
    ],
)
def test_weather_bands(kind, changes, expected):
    assert level(hazards.weather_hazards(weather(**changes)), kind) == expected


def test_river_is_judged_against_its_own_recent_past():
    today = TODAY.isoformat()
    assert hazards.river_hazard(river([1000] * 90, [1100] * 7), today).level == "low"
    assert hazards.river_hazard(river([1000] * 90, [3000] * 7), today).level == "high"
    assert hazards.river_hazard(river([1000] * 80 + [3500] * 10, [3000] * 7), today).level == "moderate"
    assert hazards.river_hazard(river([1000] * 5, [3000] * 7), today) is None


def test_far_or_weak_earthquakes_stay_low():
    def rate(magnitude, km):
        return hazards.earthquake_hazard([{"magnitude": magnitude, "distance_km": km}]).level

    assert rate(4.0, 400) == "low" and rate(6.5, 60) == "high" and rate(7.0, 15) == "severe"
    assert hazards.earthquake_hazard([]).level == "low"


@pytest.fixture
def services(monkeypatch):
    """Answer by host name. A missing host fails like a service that is down."""
    answers, calls = {}, []

    def handle(request):
        calls.append(request)
        answer = answers.get(request.url.host)
        return httpx.Response(200, json=answer) if answer is not None else httpx.Response(503)

    monkeypatch.setattr(external, "_client", httpx.Client(transport=httpx.MockTransport(handle)))
    return answers, calls


def test_missing_sources_are_named_not_invented(account, services):
    view = account("Asha").get("/api/hazards").json()
    assert view["unavailable"] == ["weather", "river", "earthquakes"]
    assert view["hazards"] == [] and view["current"] is None
    assert view["level"] is None


def test_dense_crowd_in_bad_weather_raises_the_level(account, services, db):
    answers, calls = services
    answers["api.open-meteo.com"] = weather(precipitation=3)
    answers["earthquake.usgs.gov"] = {"features": []}
    client = account("Asha")
    assert client.get("/api/hazards").json()["level"] == "high"
    db.add(Zone(name="Gate", lat=25, lon=81, people=900, level="critical", measured_at=now()))
    db.commit()
    view = client.get("/api/hazards").json()
    assert view["level"] == "severe" and view["unavailable"] == ["river"]
    assert sum(c.url.host == "api.open-meteo.com" for c in calls) == 1  # the second view came from memory


def osrm(*options):
    return {
        "code": "Ok",
        "routes": [
            {
                "distance": 1000,
                "duration": seconds,
                "geometry": {"type": "LineString", "coordinates": points},
                "legs": [
                    {"steps": [{"maneuver": {"type": "depart", "location": points[0]}, "name": "A", "distance": 10}]}
                ],
            }
            for seconds, points in options
        ],
    }


def test_route_prefers_the_way_around_a_closure(account, services):
    answers, _ = services
    short, detour = [[81.0, 25.0], [81.01, 25.0], [81.02, 25.0]], [[81.0, 25.0], [81.01, 25.01], [81.02, 25.0]]
    answers["routing.openstreetmap.de"] = osrm((600, short), (900, detour))
    admin = account("Boss", "admin")
    url = "/api/map/route?from_lat=25&from_lon=81&to_lat=25&to_lon=81.02"
    assert admin.get(url).json()["duration_s"] == 600
    admin.post("/api/advisories", json={"kind": "closure", "title": "Bridge", "lat": 25.0, "lon": 81.01})
    best = admin.get(url).json()
    assert best["duration_s"] == 900 and best["avoided"] == ["Closed: Bridge"] and best["warnings"] == []


def test_route_service_down_says_so(account, services):
    url = "/api/map/route?from_lat=25&from_lon=81&to_lat=25&to_lon=81.02"
    assert account("Asha").get(url).status_code == 503


def test_hospitals_are_sorted_and_the_exact_position_is_not_sent(account, services):
    answers, calls = services
    answers["overpass-api.de"] = {
        "elements": [
            {"lat": 25.5, "lon": 81.9, "tags": {"name": "Far"}},
            {"center": {"lat": 25.43, "lon": 81.88}, "tags": {"name": "पास", "name:en": "Near", "phone": "1"}},
        ]
    }
    rows = account("Asha").get("/api/map/hospitals?lat=25.431234&lon=81.881234").json()
    assert [r["name"] for r in rows] == ["Near", "Far"]
    assert b"25.431234" not in calls[-1].content


@pytest.mark.parametrize(
    ("text", "intent"),
    [
        ("My son is lost near the ghat", "lost"),
        ("मेरा बेटा खो गया है", "lost"),
        ("I need an ambulance", "emergency"),
        ("मौसम कैसा है", "weather"),
        ("¿Dónde hay un hospital?", "hospital"),
        ("混雑していますか", "crowd"),
        ("கூட்டம் எப்படி", "crowd"),
        ("tell me a joke", None),
    ],
)
def test_intents(text, intent):
    assert assistant.find_intent(text) == intent


def test_every_language_answers_every_intent(monkeypatch):
    values = dict.fromkeys(("zones", "weather", "hospital", "ghats"), "X")
    for language in assistant.NAMES:
        for intent in [*assistant.phrases()["keywords"], None]:
            question = assistant.Question(text="x", language=language)
            assert "{" not in assistant.built_in(question, values, intent)


def test_assistant_uses_live_data_without_a_key(account, services, db):
    client = account("Asha")
    ask = {"text": "Is it crowded?"}
    assert "No zone has been measured" in client.post("/api/assistant", json=ask).json()["text"]
    db.add(Zone(name="Gate", lat=25, lon=81, people=9, level="moderate", measured_at=now()))
    db.commit()
    reply = client.post("/api/assistant", json=ask).json()
    assert "Gate: moderate" in reply["text"] and reply["source"] == "built-in"


def test_gemini_gets_no_personal_data_and_emergencies_skip_it(account, services, monkeypatch):
    answers, calls = services
    answers["generativelanguage.googleapis.com"] = {"candidates": [{"content": {"parts": [{"text": "Hi there"}]}}]}
    monkeypatch.setattr(get_settings(), "gemini_api_key", "test-key")
    client = account("Asha")
    reply = client.post("/api/assistant", json={"text": "tell me a story", "lat": 25.4312, "lon": 81.8812}).json()
    assert reply["text"] == "Hi there" and reply["source"] == "gemini"
    sent = next(c for c in calls if c.url.host.startswith("generative"))
    assert b"Asha" not in sent.content and b"25.4312" not in sent.content and "test-key" not in str(sent.url)
    assert client.post("/api/assistant", json={"text": "ambulance"}).json()["source"] == "built-in"


def test_place_list_is_complete():
    for place in maps.places():
        assert {"name", "kind", "lat", "lon"} <= place.keys()
        distance = hazards.distance_km(place["lat"], place["lon"], get_settings().event_lat, get_settings().event_lon)
        assert distance < 40, place["name"]
