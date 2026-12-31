"""Places and walking routes from OpenStreetMap services (ODbL data)."""

import json
import math
import re
from contextlib import suppress
from functools import lru_cache
from pathlib import Path

import httpx

from .. import db
from ..config import get_settings
from .conditions import distance_km
from .http_cache import SourceUnavailable, fetch

RADIUS_M = 6000
PLACE_FILTERS = {
    "hospital": '["amenity"~"^(hospital|clinic)$"]',
    "police": '["amenity"="police"]',
    "toilets": '["amenity"="toilets"]',
    "water": '["amenity"="drinking_water"]',
    "worship": '["amenity"="place_of_worship"]["name"]',
    "ghat": '["name"~"Ghat"]["highway"!~"."]',
    "station": '["railway"="station"]',
    "pharmacy": '["amenity"="pharmacy"]',
}
CROWD_COST = {"moderate": 1.15, "high": 1.6, "critical": 3.0}


@lru_cache
def _bundled() -> list[dict]:
    """Places within 6 km of the Sangam from an OpenStreetMap copy of 27 December 2026."""
    return json.loads((Path(__file__).parents[1] / "data" / "places.json").read_text("utf-8"))


def _from_bundle(category: str) -> list[dict]:
    settings = get_settings()
    blank = dict.fromkeys(("local_name", "phone", "hours", "religion", "deity", "website", "address"))
    found = []
    for index, place in enumerate(_bundled()):
        distance = distance_km(settings.event_lat, settings.event_lon, place["lat"], place["lon"])
        if place["category"] == category and distance * 1000 <= RADIUS_M:
            found.append(blank | place | {
                "id": f"saved/{index}", "emergency": False, "distance_km": round(distance, 2)})
    return sorted(found, key=lambda place: place["distance_km"])


def nearby(category: str) -> list[dict]:
    """Places from the live service once it has answered, and from the bundled copy until then.

    The public server can take 20 seconds or refuse, so visitors do not wait for it. See refresh().
    """
    if not db.row("SELECT 1 FROM cache WHERE key = ?", f"places:{category}") and (saved := _from_bundle(category)):
        return saved
    return _live(category)


def refresh(category: str) -> None:
    """Fetch one list in the background. Does nothing while the stored answer is recent."""
    with suppress(SourceUnavailable):
        _live(category)


def _live(category: str) -> list[dict]:
    settings = get_settings()
    around = f"(around:{RADIUS_M},{settings.event_lat},{settings.event_lon})"
    query = f"[out:json][timeout:18];nwr{around}{PLACE_FILTERS[category]};out center tags 2000;"
    data, _ = fetch(
        "places", settings.overpass_url, {"data": query}, key=f"places:{category}",
        max_age=7 * 86400, timeout=20,
    )
    found, seen = [], set()
    for item in data["elements"]:
        tags, point = item.get("tags", {}), item.get("center", item)
        if "lat" not in point:
            continue
        name = tags.get("name:en") or tags.get("name")
        identity = (name, round(point["lat"], 3), round(point["lon"], 3))
        if name and identity in seen:
            continue
        seen.add(identity)
        address = [tags.get(k) for k in ("addr:street", "addr:suburb", "addr:city")]
        found.append({
            "id": f"{item['type']}/{item['id']}", "category": category, "name": name,
            "local_name": tags.get("name") if tags.get("name") != name else None,
            "lat": point["lat"], "lon": point["lon"],
            "phone": tags.get("phone") or tags.get("contact:phone"),
            "hours": tags.get("opening_hours"), "religion": tags.get("religion"),
            "deity": tags.get("deity"), "website": _safe_url(tags.get("website")),
            "address": ", ".join(a for a in address if a) or None,
            "emergency": tags.get("emergency") == "yes",
            "distance_km": round(distance_km(
                settings.event_lat, settings.event_lon, point["lat"], point["lon"]), 2),
        })
    return sorted(found, key=lambda place: place["distance_km"])


def _safe_url(value: str | None) -> str | None:
    return value if value and re.match(r"https?://", value) else None


def search(text: str) -> list[dict]:
    """Search near the event only, which also keeps results relevant."""
    settings = get_settings()
    text = " ".join(text.lower().split())
    lat, lon = settings.event_lat, settings.event_lon
    data, _ = fetch("search", settings.geocoding_url, {
        "q": text, "format": "jsonv2", "limit": 6, "bounded": 1, "accept-language": "en",
        "viewbox": f"{lon - 0.3},{lat + 0.3},{lon + 0.3},{lat - 0.3}",
    }, key=f"search:{text}", max_age=30 * 86400)
    return [
        {"name": r["name"] or r["display_name"].split(",")[0], "address": r["display_name"],
         "lat": float(r["lat"]), "lon": float(r["lon"])}
        for r in data
    ]


def _crowd_near(path: list[list[float]], zones: list[dict]) -> list[dict]:
    """Zones with a recent crowd reading that the path passes within 250 m of."""
    return [
        zone for zone in zones
        if zone["level"] in CROWD_COST
        and any(distance_km(lat, lon, zone["lat"], zone["lon"]) < 0.25 for lat, lon in path[::3] + path[-1:])
    ]


def routes(start: tuple[float, float], end: tuple[float, float], mode: str, zones: list[dict]) -> list[dict]:
    """Walking or cycling routes, least crowded first.

    Requests are not cached, because they contain a person's location.
    """
    settings = get_settings()
    profile = {"walk": "routed-foot/route/v1/foot", "cycle": "routed-bike/route/v1/bike"}[mode]
    points = f"{start[1]:.5f},{start[0]:.5f};{end[1]:.5f},{end[0]:.5f}"
    try:
        response = httpx.get(
            f"{settings.routing_url}/{profile}/{points}", timeout=15,
            params={"overview": "full", "geometries": "geojson", "steps": "true", "alternatives": 3},
            headers={"User-Agent": settings.http_user_agent},
        )
        data = response.json()
    except (httpx.HTTPError, ValueError) as error:
        raise SourceUnavailable("The routing service is not answering. Please try again shortly.") from error
    if data.get("code") != "Ok":
        raise SourceUnavailable("No route was found between these two places.")
    options = []
    for route in data["routes"]:
        path = [[lat, lon] for lon, lat in route["geometry"]["coordinates"]]
        crowded = _crowd_near(path, zones)
        cost = route["duration"] * math.prod(CROWD_COST[z["level"]] for z in crowded)
        options.append({
            "distance_m": round(route["distance"]), "minutes": max(1, round(route["duration"] / 60)),
            "path": path,
            # The nearest path can end short of a place in a river or on private land.
            "gap_m": round(distance_km(*path[-1], *end) * 1000),
            "crowded": [{"name": z["name"], "level": z["level"]} for z in crowded],
            "steps": [_describe(s) for leg in route["legs"] for s in leg["steps"]], "cost": cost,
        })
    options.sort(key=lambda option: option["cost"])
    for option in options:
        del option["cost"]
    return options


def drive_minutes(start: tuple[float, float], end: tuple[float, float]) -> int:
    """Driving time without traffic. Rounded points only, and nothing is cached: one end is a person."""
    settings = get_settings()
    points = f"{start[1]:.4f},{start[0]:.4f};{end[1]:.4f},{end[0]:.4f}"
    try:
        response = httpx.get(f"{settings.routing_url}/routed-car/route/v1/driving/{points}", timeout=8,
                             params={"overview": "false"}, headers={"User-Agent": settings.http_user_agent})
        return max(1, round(response.json()["routes"][0]["duration"] / 60))
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as error:
        raise SourceUnavailable("The routing service is not answering.") from error


def _describe(step: dict) -> dict:
    kind, side = step["maneuver"]["type"], step["maneuver"].get("modifier", "")
    road = f" onto {step['name']}" if step.get("name") else ""
    if kind == "depart":
        text = f"Start{road.replace('onto', 'on')}"
    elif kind == "arrive":
        text = "You have arrived"
    elif kind in ("roundabout", "rotary"):
        text = f"Go through the roundabout{road}"
    elif side in ("", "straight"):
        text = f"Continue straight{road}"
    else:
        text = f"Turn {side}{road}" if side[:1] != "u" else "Turn around"
    return {"text": text, "distance_m": round(step["distance"])}


def seed_zones() -> None:
    """First-run places. Coordinates are from OpenStreetMap; staff can edit them."""
    if db.row("SELECT 1 FROM zones"):
        return
    for name, kind, lat, lon in (
        ("Sangam Nose", "crowd", 25.42660, 81.88758),
        ("Arail Ghat", "crowd", 25.42078, 81.88075),
        ("Saraswati Ghat", "crowd", 25.43059, 81.86865),
        ("Prayagraj Junction", "crowd", 25.44543, 81.82596),
        ("Parade Ground", "assembly", 25.43822, 81.87467),
    ):
        db.insert("zones", name=name, kind=kind, lat=lat, lon=lon)
