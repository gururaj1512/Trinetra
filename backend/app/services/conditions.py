"""Weather, river, earthquake and crowd conditions, and the risk score built on them.

Sources need no key: Open-Meteo (weather, GloFAS river model, CAMS air quality), USGS and SACHET (NDMA).
"""

import math
from datetime import UTC, datetime, timedelta, timezone
from statistics import median

from .. import db
from ..config import get_settings
from . import official_warnings
from .alerts import raise_alert, resolve
from .analysis import worst_level
from .http_cache import SourceUnavailable, fetch

WEATHER_CODES = {
    0: "Clear sky", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog",
    51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
    61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Light showers", 81: "Showers", 82: "Violent showers", 85: "Snow showers", 86: "Snow showers",
    95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with hail",
}
ALERT_TITLES = {"warnings": "Official warning", "weather": "Weather warning", "air": "Air quality warning",
                "river": "River warning", "earthquake": "Earthquake warning"}
CROWD_SCORES = {"low": 10, "moderate": 35, "high": 70, "critical": 95}
IST = timezone(timedelta(hours=5, minutes=30))
RISK_STEPS = ((80, "critical"), (55, "high"), (30, "moderate"), (0, "low"))
QUAKE_RADIUS_KM = 1000


def weather() -> dict:
    settings = get_settings()
    data, age = fetch("weather", settings.weather_url, {
        "latitude": settings.event_lat, "longitude": settings.event_lon, "timezone": "Asia/Kolkata",
        "current": "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,"
                   "weather_code,wind_speed_10m,wind_gusts_10m",
        "hourly": "temperature_2m,apparent_temperature,precipitation,precipitation_probability,"
                  "weather_code,wind_gusts_10m,visibility",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,"
                 "precipitation_probability_max,wind_gusts_10m_max",
        "forecast_days": 5,
    }, key="weather", max_age=600)
    current, hourly, daily = data["current"], data["hourly"], data["daily"]
    start = next((i for i, t in enumerate(hourly["time"]) if t >= current["time"][:13]), 0)
    return {
        "age_seconds": round(age), "source": "Open-Meteo",
        "now": {
            "temperature": current["temperature_2m"], "feels_like": current["apparent_temperature"],
            "humidity": current["relative_humidity_2m"], "rain": current["precipitation"],
            "wind": current["wind_speed_10m"], "gusts": current["wind_gusts_10m"],
            "visibility": hourly["visibility"][start], "code": current["weather_code"],
            "summary": WEATHER_CODES.get(current["weather_code"], "Unknown"),
        },
        "hours": [
            {
                "time": hourly["time"][i], "temperature": hourly["temperature_2m"][i],
                "feels_like": hourly["apparent_temperature"][i], "rain": hourly["precipitation"][i],
                "rain_chance": hourly["precipitation_probability"][i], "gusts": hourly["wind_gusts_10m"][i],
                "visibility": hourly["visibility"][i], "code": hourly["weather_code"][i],
            }
            for i in range(start, min(start + 24, len(hourly["time"])))
        ],
        "days": [
            {
                "date": daily["time"][i], "summary": WEATHER_CODES.get(daily["weather_code"][i], "Unknown"),
                "high": daily["temperature_2m_max"][i], "low": daily["temperature_2m_min"][i],
                "rain": daily["precipitation_sum"][i], "rain_chance": daily["precipitation_probability_max"][i],
                "gusts": daily["wind_gusts_10m_max"][i],
            }
            for i in range(len(daily["time"]))
        ],
    }


def river() -> dict:
    settings = get_settings()
    data, age = fetch("river", settings.flood_url, {
        "latitude": settings.river_lat, "longitude": settings.river_lon,
        "daily": "river_discharge", "past_days": 60, "forecast_days": 14,
    }, key="river", max_age=6 * 3600)
    series = [
        {"date": d, "discharge": v}
        for d, v in zip(data["daily"]["time"], data["daily"]["river_discharge"], strict=True) if v is not None
    ]
    today = datetime.now(IST).date().isoformat()
    past = [p["discharge"] for p in series if p["date"] < today]
    ahead = [p for p in series if p["date"] >= today]
    if not past or not ahead:
        raise SourceUnavailable("The river model has no data for this location.")
    # The archive and the forecast come from different model runs and can differ by a step.
    # Comparing with the lower of the two baselines keeps that step from hiding a rise.
    usual, peak = min(median(past), median(past[-14:])), max(ahead, key=lambda p: p["discharge"])
    return {
        "age_seconds": round(age), "source": "GloFAS via Open-Meteo (model, about 5 km grid)",
        "today": ahead[0]["discharge"], "usual": round(usual, 1), "peak": peak,
        "ratio": round(peak["discharge"] / usual, 2) if usual else None, "series": series,
    }


def air() -> dict:
    settings = get_settings()
    data, age = fetch("air quality", settings.air_quality_url, {
        "latitude": settings.event_lat, "longitude": settings.event_lon, "timezone": "Asia/Kolkata",
        "current": "pm2_5,pm10,us_aqi", "hourly": "us_aqi", "forecast_days": 3,
    }, key="air", max_age=1800)
    current, hourly = data["current"], data["hourly"]
    if current["us_aqi"] is None:
        raise SourceUnavailable("The air quality model has no value for this place.")
    hours = [{"time": t, "aqi": v} for t, v in zip(hourly["time"], hourly["us_aqi"], strict=True)
             if v is not None and t >= current["time"][:13]][:24]
    return {"age_seconds": round(age), "source": "CAMS via Open-Meteo (model, not a street sensor)",
            "aqi": round(current["us_aqi"]), "pm2_5": current["pm2_5"], "pm10": current["pm10"], "hours": hours}


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 12742 * math.asin(math.sqrt(a))


def earthquakes() -> dict:
    settings = get_settings()
    since = (datetime.now(UTC) - timedelta(days=30)).date().isoformat()
    data, age = fetch("earthquake", settings.earthquake_url, {
        "format": "geojson", "latitude": settings.event_lat, "longitude": settings.event_lon,
        "maxradiuskm": QUAKE_RADIUS_KM, "minmagnitude": 3, "starttime": since, "limit": 50,
    }, key=f"earthquakes:{since}", max_age=600)
    events = []
    for feature in data["features"]:
        lon, lat, depth = feature["geometry"]["coordinates"]
        details = feature["properties"]
        events.append({
            "id": feature["id"], "magnitude": details["mag"], "place": details["place"],
            "time": datetime.fromtimestamp(details["time"] / 1000, UTC).isoformat(timespec="seconds"),
            "lat": lat, "lon": lon, "depth_km": depth, "url": details["url"],
            "distance_km": round(distance_km(settings.event_lat, settings.event_lon, lat, lon)),
        })
    return {"age_seconds": round(age), "source": "USGS", "radius_km": QUAKE_RADIUS_KM, "events": events}


def crowd() -> dict:
    """Latest camera reading per zone from the past 30 minutes."""
    since = (datetime.now(UTC) - timedelta(minutes=30)).isoformat(timespec="seconds")
    zones = db.rows(
        "SELECT z.*, r.people, r.level, r.density, r.created_at AS measured_at FROM zones z "
        "LEFT JOIN readings r ON r.id = (SELECT id FROM readings WHERE zone_id = z.id "
        "AND created_at >= ? ORDER BY id DESC LIMIT 1) WHERE z.kind = 'crowd' ORDER BY z.name", since,
    )
    return {"zones": zones, "worst": worst_level([z["level"] for z in zones if z["level"]])}


def _step(value: float, *steps: tuple[float, int]) -> int:
    """Score of the first (limit, score) step that the value reaches."""
    return next((score for limit, score in steps if value >= limit), 0)


def weather_risk(data: dict) -> tuple[int, str]:
    hours = [data["now"], *data["hours"][:12]]
    rain = sum(h["rain"] or 0 for h in data["hours"][:12])
    gust = max(h["gusts"] or 0 for h in hours)
    heat = max(h["feels_like"] for h in hours)
    cold = min(h["feels_like"] for h in hours)
    sight = min((h["visibility"] for h in hours if h["visibility"] is not None), default=None)
    storm = any(h["code"] >= 95 for h in hours)
    options = [(5, "No severe weather expected")]
    if storm:
        options.append((80, "Thunderstorm expected"))
    options += [
        (_step(rain, (50, 85), (20, 60), (7, 30)), f"{rain:.0f} mm of rain expected"),
        (_step(gust, (90, 90), (62, 65), (45, 35)), f"Wind gusts up to {gust:.0f} km/h"),
        (_step(heat, (54, 95), (41, 70), (35, 40)), f"Feels like up to {heat:.0f} °C"),
        (_step(-cold, (0, 60), (-5, 35)), f"Feels like down to {cold:.0f} °C"),
    ]
    if sight is not None and sight < 1000:
        options.append((60 if sight < 200 else 40, f"Fog with visibility down to {sight:.0f} m"))
    return max(options)


def _air_risk(data: dict) -> tuple[int, str]:
    worst = max([data["aqi"], *(h["aqi"] for h in data["hours"][:12])])
    name = next(label for limit, label in (
        (301, "hazardous"), (201, "very unhealthy"), (151, "unhealthy"), (101, "unhealthy for sensitive people"),
        (51, "moderate"), (0, "good")) if worst >= limit)
    score = _step(worst, (301, 80), (201, 60), (151, 40), (101, 25), (0, 5))
    return score, f"Air quality index up to {worst:.0f}, {name}"


def _river_risk(data: dict) -> tuple[int, str]:
    ratio = data["ratio"] or 0
    text = f"Forecast peak is {ratio:.1f} times the usual recent flow"
    return _step(ratio, (5, 90), (3, 65), (1.8, 35), (0, 10)), text


def _quake_risk(data: dict) -> tuple[int, str]:
    since = (datetime.now(UTC) - timedelta(hours=72)).isoformat()
    recent = [e for e in data["events"] if e["time"] >= since and e["distance_km"] <= 500]
    if not recent:
        return 5, "No earthquake of magnitude 3 or more within 500 km in 72 hours"
    top = max(recent, key=lambda e: e["magnitude"])
    score = 90 if top["magnitude"] >= 6 else 60 if top["magnitude"] >= 5 else 20
    return score, f"Magnitude {top['magnitude']:.1f}, {top['distance_km']} km away"


def _crowd_risk(data: dict) -> tuple[int, str]:
    if data["worst"] is None:
        raise SourceUnavailable("No camera has reported in the past 30 minutes.")
    busiest = next(z for z in data["zones"] if z["level"] == data["worst"])
    return CROWD_SCORES[data["worst"]], f"{data['worst'].capitalize()} crowding at {busiest['name']}"


def risk() -> dict:
    """Overall risk is the worst factor, so one danger is never averaged away."""
    factors, sources = [], {}
    for name, load, judge in (
        ("warnings", official_warnings.current, official_warnings.risk),
        ("weather", weather, weather_risk), ("air", air, _air_risk), ("river", river, _river_risk),
        ("earthquake", earthquakes, _quake_risk), ("crowd", crowd, _crowd_risk),
    ):
        try:
            sources[name] = load()
            score, reason = judge(sources[name])
            factors.append({"name": name, "score": score, "reason": reason})
        except SourceUnavailable as error:
            factors.append({"name": name, "score": None, "reason": str(error)})
    known = [f["score"] for f in factors if f["score"] is not None]
    score = max(known, default=None)
    level = next(label for limit, label in RISK_STEPS if score >= limit) if known else None
    if level == "low" and any(f["score"] is None for f in factors if f["name"] in ("weather", "river")):
        score = level = None  # "low" without the weather or the river would be a guess
    return {"score": score, "level": level, "factors": factors, "data": sources, "checked_at": db.now()}


def refresh_alerts() -> dict:
    """Turn risk factors into alerts. Crowd alerts come from the cameras directly."""
    result = risk()
    for factor in result["factors"]:
        if factor["name"] == "crowd" or factor["score"] is None:
            continue
        key = f"conditions:{factor['name']}"
        if factor["score"] >= 55:
            raise_alert(
                factor["name"], "critical" if factor["score"] >= 80 else "warning",
                ALERT_TITLES[factor["name"]], key=key, detail=factor["reason"],
                link="/conditions",
            )
        else:
            resolve(key)
    return result
