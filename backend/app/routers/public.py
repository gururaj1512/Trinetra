"""Map, conditions and assistant. Open to everyone."""

from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field

from ..config import get_settings
from ..security import rate_limit
from ..services import assistant, conditions, places, traffic
from ..vision.models import missing_models
from ..vision.worker import worker

router = APIRouter(prefix="/api", tags=["public"])


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "models_loaded": worker.loaded(), "models_missing": missing_models()}


@router.get("/event")
def event() -> dict:
    settings = get_settings()
    return {"name": settings.event_name, "lat": settings.event_lat, "lon": settings.event_lon,
            "assistant": "gemini" if settings.gemini_api_key else "built-in",
            "max_upload_mb": settings.max_upload_mb, "demo": settings.demo_mode,
            "traffic": bool(settings.tomtom_api_key), "registration": settings.allow_registration}


@router.get("/conditions")
def get_conditions() -> dict:
    return conditions.refresh_alerts()


@router.get("/crowd")
def get_crowd() -> dict:
    return conditions.crowd()


@router.get("/traffic/{z}/{x}/{y}.png", dependencies=[rate_limit("traffic", 400, 60)])
def traffic_tile(z: int, x: int, y: int) -> Response:
    if not get_settings().tomtom_api_key or not traffic.near_event(z, x, y):
        raise HTTPException(404, "No traffic picture here")
    return Response(traffic.tile(z, x, y), media_type="image/png", headers={"Cache-Control": "public, max-age=300"})


@router.get("/places", dependencies=[rate_limit("places", 60, 60)])
def get_places(category: Annotated[str, Query()]) -> list[dict]:
    if category not in places.PLACE_FILTERS:
        raise HTTPException(422, "Unknown category")
    return places.nearby(category)


@router.get("/search", dependencies=[rate_limit("search", 20, 60)])
def search(q: Annotated[str, Query(min_length=2, max_length=100)]) -> list[dict]:
    return places.search(q)


class RouteRequest(BaseModel):
    """Sent in a body so that locations do not end up in server logs."""

    from_lat: float = Field(ge=-90, le=90)
    from_lon: float = Field(ge=-180, le=180)
    to_lat: float = Field(ge=-90, le=90)
    to_lon: float = Field(ge=-180, le=180)
    mode: Literal["walk", "cycle"] = "walk"


@router.post("/route", dependencies=[rate_limit("route", 20, 60)])
def route(body: RouteRequest) -> list[dict]:
    return places.routes((body.from_lat, body.from_lon), (body.to_lat, body.to_lon),
                         body.mode, conditions.crowd()["zones"])


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=2000)


class Question(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    language: str = Field("en", pattern=r"^[a-z]{2}$")
    history: list[Turn] = Field(default_factory=list, max_length=12)


@router.post("/assistant", dependencies=[rate_limit("assistant", 20, 60)])
def ask(body: Question) -> dict:
    return assistant.answer(body.message, body.language, [t.model_dump() for t in body.history])
