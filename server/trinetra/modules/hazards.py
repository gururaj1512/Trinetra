"""Hazard outlook from real public data, scored with published thresholds.

Every hazard shows the measured value and the rule behind its level. Nothing here is random or learned.
It supports planning and does not replace official warnings (IMD, CWC, NDMA).
"""

import math
from datetime import timedelta
from statistics import median
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import Zone, now
from ..external import Unavailable, fetch_json
from ..security import Db

router = APIRouter(tags=["hazards"])

LEVELS = ("low", "moderate", "high", "severe")
Level = Literal["low", "moderate", "high", "severe"]
EARTH_KM = 6371.0


class Hazard(BaseModel):
    kind: str
    level: Level
    value: str
    reason: str
    source: str
    advice: str = ""


class Outlook(BaseModel):
    level: Level | None  # None when nothing is wrong so far but a source is missing
    summary: str
    hazards: list[Hazard]
    unavailable: list[str]
    current: dict | None
    hours: list[dict]
    river: list[dict]
    earthquakes: list[dict]
    data_age_seconds: int


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    half = math.sin((p2 - p1) / 2) ** 2
    half += math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * EARTH_KM * math.asin(math.sqrt(half))


def _grade(value: float, limits: tuple[float, float, float]) -> Level:
    """limits are where moderate, high and severe begin."""
    return LEVELS[sum(value >= limit for limit in limits)]


ADVICE = {
    "heat": "Open shade and drinking water points and tell people to rest at midday.",
    "cold": "Open warming shelters and give out blankets, mainly for older people and children.",
    "rain": "Check drains, tents and electrics, and keep people away from slippery ghats.",
    "wind": "Secure tents, banners and scaffolding, and stop boats.",
    "storm": "Stop bathing and boats and move people indoors until the storm passes.",
    "fog": "Slow down traffic and boats and add lights and stewards on the main routes.",
    "river": "Move people and tents back from the water and check the pontoon bridges.",
    "earthquake": "Check temporary structures and bridges for damage.",
    "crowd": "Hold new arrivals, open extra exits and send stewards to the full zones.",
}


def weather_hazards(data: dict) -> list[Hazard]:
    """Grade the next 24 hours."""
    hourly = data["hourly"]
    times = hourly["time"]
    start = next((i for i, t in enumerate(times) if t >= data["current"]["time"][:13]), 0)

    def ahead(name: str) -> list[float]:
        return [v for v in hourly[name][start : start + 24] if v is not None] or [0.0]

    feels = ahead("apparent_temperature")
    rain, gust, codes, sight = (
        sum(ahead("precipitation")),
        max(ahead("wind_gusts_10m")),
        ahead("weather_code"),
        ahead("visibility"),
    )
    storm_hours = sum(code >= 95 for code in codes)
    lowest_sight = min(sight)
    fog = LEVELS[sum(lowest_sight < limit for limit in (1000, 200, 50))] if any(sight) else "low"
    source = "Open-Meteo forecast, next 24 hours"
    rows = [
        (
            "heat",
            _grade(max(feels), (32, 41, 54)),
            f"Feels like up to {max(feels):.0f} °C",
            "Heat index bands: 32, 41 and 54 °C.",
        ),
        (
            "cold",
            _grade(-min(feels), (-8, -4, 0)),
            f"Feels like down to {min(feels):.0f} °C",
            "Cold bands: 8, 4 and 0 °C.",
        ),
        (
            "rain",
            _grade(rain, (15.6, 64.5, 115.6)),
            f"{rain:.0f} mm in 24 hours",
            "IMD daily rainfall bands: 15.6, 64.5 and 115.6 mm.",
        ),
        ("wind", _grade(gust, (40, 62, 89)), f"Gusts up to {gust:.0f} km/h", "Beaufort bands: 40, 62 and 89 km/h."),
        (
            "storm",
            LEVELS[min(2, storm_hours and 1 + (storm_hours >= 3))],
            f"{storm_hours} hours with thunderstorms" if storm_hours else "No thunderstorms expected",
            "High when 3 or more hours are forecast.",
        ),
        (
            "fog",
            fog,
            f"Visibility down to {lowest_sight / 1000:.1f} km" if any(sight) else "No visibility data",
            "IMD fog bands: 1000, 200 and 50 m.",
        ),
    ]
    return [Hazard(kind=k, level=lv, value=v, reason=r, source=source) for k, lv, v, r in rows]


def river_hazard(data: dict, today: str) -> Hazard | None:
    """Compare the forecast flow with the last 90 days, because the model's absolute flow can be off."""
    pairs = [
        (d, v) for d, v in zip(data["daily"]["time"], data["daily"]["river_discharge"], strict=True) if v is not None
    ]
    past = [v for d, v in pairs if d < today]
    ahead = [v for d, v in pairs if d >= today]
    if len(past) < 30 or not ahead or median(past) <= 0:
        return None
    peak, usual, highest = max(ahead), median(past), max(past)
    ratio = peak / usual
    level = _grade(ratio, (1.5, 2.5, 4))
    if peak <= highest and level in ("high", "severe"):
        level = LEVELS[LEVELS.index(level) - 1]  # the river already carried this much recently
    return Hazard(
        kind="river",
        level=level,
        value=f"Peak flow {peak:,.0f} m³/s, {ratio:.1f} times the 90-day median",
        reason="Bands: 1.5, 2.5 and 4 times the median, one lower if the last 90 days saw as much.",
        source="GloFAS model through Open-Meteo, next 7 days",
    )


def earthquake_hazard(events: list[dict]) -> Hazard:
    """Rough shaking estimate: magnitude falling off with distance."""
    worst, felt = None, 0.0
    for quake in events:
        strength = quake["magnitude"] - 1.5 * math.log10(max(quake["distance_km"], 10) / 10)
        if worst is None or strength > felt:
            worst, felt = quake, strength
    text = "None of magnitude 3 or more within 500 km in 30 days"
    if worst:
        text = f"Strongest nearby: M{worst['magnitude']:.1f}, {worst['distance_km']:.0f} km away"
    return Hazard(
        kind="earthquake",
        level=_grade(felt, (3.5, 4.5, 5.5)),
        value=text,
        reason="Past earthquakes only. Nobody can predict the next one.",
        source="USGS earthquake catalogue",
    )


def crowd_hazard(db: Session) -> Hazard | None:
    recent = db.query(Zone).filter(Zone.measured_at > now() - timedelta(hours=1), Zone.level.isnot(None)).all()
    if not recent:
        return None
    scale = {"low": 0, "moderate": 1, "high": 2, "critical": 3}
    worst = max(recent, key=lambda z: scale[z.level])
    return Hazard(
        kind="crowd",
        level=LEVELS[scale[worst.level]],
        value=f"{worst.name}: {worst.level}, about {worst.people} people in view",
        reason="Highest level of any zone measured in the last hour.",
        source="Trinetra crowd monitoring",
    )


def combine(hazards: list[Hazard]) -> tuple[Level, str]:
    """The worst hazard sets the level. A dense crowd in bad conditions raises it one step."""
    if not hazards:
        return "low", "No data available yet."
    ranked = sorted(hazards, key=lambda h: LEVELS.index(h.level), reverse=True)
    top = LEVELS.index(ranked[0].level)
    if top == 0:
        return "low", "No hazard above its first warning band."
    names = " and ".join(h.kind for h in ranked if LEVELS.index(h.level) == top)
    summary = f"Set by {names}."
    crowd = next((h for h in hazards if h.kind == "crowd"), None)
    others = [h for h in hazards if h.kind not in ("crowd", "earthquake") and h.level != "low"]
    if crowd and LEVELS.index(crowd.level) >= 2 and others and top < 3:
        top += 1
        summary += f" Raised one step because a dense crowd meets {others[0].kind}."
    return LEVELS[top], summary


@router.get("/hazards", response_model=Outlook)
def outlook(db: Db):
    settings = get_settings()
    place = {"latitude": settings.event_lat, "longitude": settings.event_lon, "timezone": "auto"}
    hazards: list[Hazard] = []
    unavailable: list[str] = []
    current, hours, river, quakes, ages = None, [], [], [], [0]

    try:
        fields = "temperature_2m,apparent_temperature,precipitation,weather_code,wind_gusts_10m,visibility"
        now_fields = (
            "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m"
        )
        weather = fetch_json(
            settings.weather_url, {**place, "current": now_fields, "hourly": fields, "forecast_days": 3}, ttl=900
        )
        hazards += weather_hazards(weather.value)
        current = weather.value["current"]
        hourly = weather.value["hourly"]
        start = next((i for i, t in enumerate(hourly["time"]) if t >= current["time"][:13]), 0)
        hours = [
            {
                "time": hourly["time"][i],
                "temperature": hourly["temperature_2m"][i],
                "rain": hourly["precipitation"][i],
                "code": hourly["weather_code"][i],
            }
            for i in range(start, min(start + 24, len(hourly["time"])))
        ]
        ages.append(weather.age_seconds)
    except Unavailable:
        unavailable.append("weather")

    try:
        flood = fetch_json(
            settings.flood_url,
            {**place, "daily": "river_discharge", "past_days": 90, "forecast_days": 7},
            ttl=21600,
        )
        today = now().date().isoformat()
        hazard = river_hazard(flood.value, today)
        if hazard:
            hazards.append(hazard)
            daily = flood.value["daily"]
            river = [
                {"date": d, "flow": v, "forecast": d >= today}
                for d, v in zip(daily["time"], daily["river_discharge"], strict=True)
                if v is not None
            ]
            ages.append(flood.age_seconds)
        else:
            unavailable.append("river")
    except Unavailable:
        unavailable.append("river")

    try:
        answer = fetch_json(
            settings.earthquake_url,
            {
                "format": "geojson",
                "latitude": settings.event_lat,
                "longitude": settings.event_lon,
                "maxradiuskm": 500,
                "minmagnitude": 3,
                "starttime": (now() - timedelta(days=30)).date().isoformat(),
            },
            ttl=900,
        )
        for feature in answer.value["features"]:
            lon, lat, depth = feature["geometry"]["coordinates"]
            info = feature["properties"]
            quakes.append(
                {
                    "magnitude": info["mag"],
                    "place": info["place"],
                    "time": info["time"],
                    "depth_km": depth,
                    "distance_km": round(distance_km(settings.event_lat, settings.event_lon, lat, lon)),
                }
            )
        hazards.append(earthquake_hazard(quakes))
        ages.append(answer.age_seconds)
    except Unavailable:
        unavailable.append("earthquakes")

    if crowd := crowd_hazard(db):
        hazards.append(crowd)
    for hazard in hazards:
        if hazard.level != "low":
            hazard.advice = ADVICE[hazard.kind]
    hazards.sort(key=lambda h: LEVELS.index(h.level), reverse=True)
    level, summary = combine(hazards)
    if level == "low" and unavailable:
        level, summary = None, "Some sources are missing, so an overall level would be a guess."
    return Outlook(
        level=level,
        summary=summary,
        hazards=hazards,
        unavailable=unavailable,
        current=current,
        hours=hours,
        river=river[-37:],
        earthquakes=quakes[:10],
        data_age_seconds=max(ages),
    )
