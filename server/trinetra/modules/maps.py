"""Places, walking and driving routes, hospitals and search, all from OpenStreetMap services."""

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query

from ..config import get_settings
from ..db import Advisory, Zone, now
from ..external import Unavailable, fetch_json
from ..security import CurrentUser, Db
from .hazards import distance_km

router = APIRouter(prefix="/map", tags=["map"])

AVOID_METRES = 120
Lat = Annotated[float, Query(ge=-90, le=90)]
Lon = Annotated[float, Query(ge=-180, le=180)]


@lru_cache(maxsize=1)
def places() -> list[dict]:
    return json.loads((Path(__file__).parent.parent / "data" / "places.json").read_text("utf-8"))


@router.get("/places")
def list_places() -> dict:
    settings = get_settings()
    return {
        "event": {"name": settings.event_name, "lat": settings.event_lat, "lon": settings.event_lon},
        "places": places(),
    }


def _blockers(db: Db) -> list[tuple[str, float, float]]:
    """Places a route should stay away from: closures, and zones measured as very full in the last 30 minutes."""
    closed = db.query(Advisory).filter_by(kind="closure").all()
    full = db.query(Zone).filter(Zone.level.in_(("high", "critical"))).all()
    recent = [z for z in full if z.measured_at and (now() - z.measured_at).total_seconds() < 1800]
    return [(f"Closed: {a.title}", a.lat, a.lon) for a in closed] + [
        (f"Dense crowd: {z.name}", z.lat, z.lon) for z in recent
    ]


def _warnings(points: list[list[float]], blockers: list[tuple[str, float, float]]) -> list[str]:
    return [
        name
        for name, lat, lon in blockers
        if min(distance_km(lat, lon, p[1], p[0]) for p in points) * 1000 < AVOID_METRES
    ]


@router.get("/route")
def route(
    db: Db,
    from_lat: Lat,
    from_lon: Lon,
    to_lat: Lat,
    to_lon: Lon,
    mode: Literal["foot", "car"] = "foot",
) -> dict:
    if distance_km(from_lat, from_lon, to_lat, to_lon) > 300:
        raise HTTPException(422, "Routes can be at most 300 km long.")
    settings = get_settings()
    path = f"{from_lon:.6f},{from_lat:.6f};{to_lon:.6f},{to_lat:.6f}"
    try:
        answer = fetch_json(
            f"{settings.routing_url}/routed-{mode}/route/v1/driving/{path}",
            {"overview": "full", "geometries": "geojson", "steps": "true", "alternatives": "true"},
            ttl=86400,
        ).value
    except Unavailable as error:
        raise HTTPException(503, "The route service is not answering. Please try again soon.") from error
    if not answer.get("routes"):
        raise HTTPException(404, "No route found between these places.")
    blockers = _blockers(db)
    options = []
    for option in answer["routes"]:
        points = option["geometry"]["coordinates"]
        options.append((_warnings(points, blockers), option["duration"], option))
    # The fastest route that passes the fewest closures and dense zones.
    warnings, _, best = min(options, key=lambda o: (len(o[0]), o[1]))
    return {
        "mode": mode,
        "distance_m": round(best["distance"]),
        "duration_s": round(best["duration"]),
        "geometry": best["geometry"],
        "warnings": warnings,
        "avoided": sorted({w for o in options for w in o[0]} - set(warnings)),
        "steps": [_step(s) for leg in best["legs"] for s in leg["steps"]],
    }


def _step(step: dict) -> dict:
    move = step["maneuver"]
    return {
        "type": move["type"],
        "turn": move.get("modifier", ""),
        "road": step.get("name", ""),
        "distance_m": round(step["distance"]),
        "lon": move["location"][0],
        "lat": move["location"][1],
    }


@router.get("/hospitals")
def hospitals(lat: Lat, lon: Lon) -> list[dict]:
    """Hospitals and clinics within 8 km, nearest first."""
    lat, lon = round(lat, 2), round(lon, 2)  # nearby people share one cached answer, and it hides the exact spot
    query = (
        "[out:json][timeout:20];"
        f'nwr["amenity"~"^(hospital|clinic)$"]["name"](around:8000,{lat},{lon});'
        "out center tags 80;"
    )
    try:
        answer = fetch_json(get_settings().overpass_url, ttl=86400, method="POST", data={"data": query}).value
    except Unavailable:
        listed = [p for p in places() if p["kind"] == "hospital"]
        return _by_distance([{**p, "phone": "", "emergency": False} for p in listed], lat, lon)
    rows = []
    for item in answer["elements"]:
        spot, tags = item.get("center", item), item["tags"]
        rows.append(
            {
                "name": tags.get("name:en") or tags["name"],
                "lat": spot["lat"],
                "lon": spot["lon"],
                "phone": tags.get("phone") or tags.get("contact:phone") or "",
                "emergency": tags.get("emergency") == "yes",
            }
        )
    return _by_distance(rows, lat, lon)


def _by_distance(rows: list[dict], lat: float, lon: float) -> list[dict]:
    for row in rows:
        row["distance_km"] = round(distance_km(lat, lon, row["lat"], row["lon"]), 1)
    return sorted(rows, key=lambda r: r["distance_km"])[:30]


@router.get("/search")
def search(_: CurrentUser, q: Annotated[str, Query(min_length=3, max_length=100)]) -> list[dict]:
    """Known places first, then OpenStreetMap search around the event."""
    text = q.lower()
    known = [p for p in places() if text in p["name"].lower() or text in p.get("name_hi", "")]
    if len(known) >= 3:
        return known[:8]
    settings = get_settings()
    lat, lon = settings.event_lat, settings.event_lon
    try:
        found = fetch_json(
            settings.geocoding_url,
            {
                "q": q,
                "format": "jsonv2",
                "limit": 5,
                "viewbox": f"{lon - 0.6},{lat + 0.6},{lon + 0.6},{lat - 0.6}",
                "bounded": 1,
            },
            ttl=86400,
        ).value
    except Unavailable:
        return known
    others = [
        {
            "name": f["display_name"].split(",")[0],
            "detail": f["display_name"],
            "lat": float(f["lat"]),
            "lon": float(f["lon"]),
            "kind": "place",
        }
        for f in found
    ]
    return known + others
