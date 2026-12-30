"""Pilgrim assistant in ten languages.

Answers about live matters (crowd, weather, help) come from this system's own data, not from a language model.
With a Gemini key set, other questions go to Gemini together with that data. Without one, the built-in answers
still work. No name, phone number or exact position is ever sent to Gemini.
"""

import json
import logging
from datetime import timedelta
from functools import lru_cache
from pathlib import Path
from typing import Literal

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..config import get_settings
from ..db import Zone, now
from ..external import client
from ..security import CurrentUser, Db
from .hazards import distance_km, outlook
from .maps import places

router = APIRouter(tags=["assistant"])
log = logging.getLogger(__name__)
Language = Literal["en", "hi", "mr", "gu", "bn", "ta", "es", "fr", "de", "ja"]
NAMES = {
    "en": "English",
    "hi": "Hindi",
    "mr": "Marathi",
    "gu": "Gujarati",
    "bn": "Bengali",
    "ta": "Tamil",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "ja": "Japanese",
}


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=2000)


class Question(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    language: Language = "en"
    history: list[Turn] = Field(default_factory=list, max_length=10)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)


class Reply(BaseModel):
    text: str
    source: Literal["built-in", "gemini"]
    link: str = ""


@lru_cache(maxsize=1)
def phrases() -> dict:
    return json.loads((Path(__file__).parent.parent / "data" / "assistant.json").read_text("utf-8"))


def find_intent(text: str) -> str | None:
    """The intent whose keywords cover the most letters of the question, in any language."""
    lowered = text.lower()
    best, best_size = None, 0
    for intent, words in phrases()["keywords"].items():
        size = sum(len(w) for w in words if w in lowered)
        if size > best_size:
            best, best_size = intent, size
    return best


LINKS = {
    "emergency": "/sos",
    "lost": "/lost-found/report",
    "family": "/family",
    "crowd": "/map",
    "weather": "/hazards",
    "route": "/map",
    "hospital": "/map",
}


def _live_values(question: Question, db: Db) -> dict[str, str]:
    """Current facts that fill the gaps in the built-in answers."""
    recent = db.query(Zone).filter(Zone.measured_at > now() - timedelta(hours=2), Zone.level.isnot(None)).all()
    calm = {"low": 0, "moderate": 1, "high": 2, "critical": 3}
    values = {"zones": ", ".join(f"{z.name}: {z.level}" for z in sorted(recent, key=lambda z: calm[z.level])[:6])}
    view = outlook(db)
    if view.current:
        values["weather"] = (
            f"{view.current['temperature_2m']:.0f} °C, {view.current['relative_humidity_2m']:.0f}% RH, "
            f"{view.current['wind_speed_10m']:.0f} km/h"
        )
    near = [p for p in places() if p["kind"] == "hospital"]
    if question.lat is not None and question.lon is not None:
        near.sort(key=lambda p: distance_km(question.lat, question.lon, p["lat"], p["lon"]))
    if near:
        values["hospital"] = near[0]["name"]
    ghats = [p for p in places() if p["kind"] == "ghat"]
    values["ghats"] = ", ".join(p["name"] for p in ghats[:5])
    return values


def built_in(question: Question, values: dict[str, str], intent: str | None) -> str:
    answers = phrases()["answers"][question.language]
    if intent == "crowd" and not values.get("zones"):
        intent = "crowd_unknown"
    if intent == "weather" and not values.get("weather"):
        intent = "weather_unknown"
    if intent == "hospital" and not values.get("hospital"):
        intent = "emergency"
    return answers[intent or "unknown"].format_map(values)


def ask_gemini(question: Question, values: dict[str, str]) -> str | None:
    settings = get_settings()
    facts = "\n".join(f"- {k}: {v}" for k, v in values.items() if v)
    system = (
        f"You help pilgrims at {settings.event_name}. Reply in {NAMES[question.language]}, in at most 90 words. "
        "Use only the facts below for anything about current conditions; if they do not cover it, say you do not "
        "know. For any emergency tell them to press SOS in this app or call 112.\nFacts now:\n" + facts
    )
    turns = [*question.history, Turn(role="user", text=question.text)]
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user" if t.role == "user" else "model", "parts": [{"text": t.text}]} for t in turns],
        "generationConfig": {"maxOutputTokens": 800, "temperature": 0.3},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    try:
        response = client().post(url, json=body, headers={"x-goog-api-key": settings.gemini_api_key})
        response.raise_for_status()
        parts = response.json()["candidates"][0]["content"]["parts"]
        return "".join(p.get("text", "") for p in parts).strip() or None
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as error:
        log.warning("Gemini did not answer: %s", type(error).__name__)
        return None


@router.post("/assistant", response_model=Reply)
def ask(question: Question, _: CurrentUser, db: Db):
    intent = find_intent(question.text)
    values = _live_values(question, db)
    # Emergencies never wait for an outside service.
    if get_settings().gemini_api_key and intent != "emergency" and (text := ask_gemini(question, values)):
        return Reply(text=text, source="gemini", link=LINKS.get(intent or "", ""))
    return Reply(text=built_in(question, values, intent), source="built-in", link=LINKS.get(intent or "", ""))
