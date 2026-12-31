"""Sign-in, alerts, zones and staff-only images."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .. import db
from ..config import get_settings
from ..media import media_path
from ..security import COOKIE, Admin, Medical, check_password, create_session, current_role, rate_limit

router = APIRouter(prefix="/api", tags=["staff"])


class Login(BaseModel):
    role: Literal["admin", "medical"]
    password: str = Field(max_length=200)


@router.post("/session", dependencies=[rate_limit("login", 10, 300)])
def sign_in(body: Login, response: Response) -> dict:
    if not check_password(body.role, body.password):
        raise HTTPException(401, "Wrong role or password")
    settings = get_settings()
    response.set_cookie(
        COOKIE, create_session(body.role), max_age=settings.session_hours * 3600,
        httponly=True, samesite="strict", secure=settings.secure_cookies,
    )
    return {"role": body.role}


@router.get("/session")
def session(role: Annotated[str | None, Depends(current_role)]) -> dict:
    return {"role": role}


@router.delete("/session")
def sign_out(response: Response) -> dict:
    response.delete_cookie(COOKIE)
    return {"role": None}


@router.get("/alerts", dependencies=[Medical])
def alerts(include_resolved: bool = False) -> list[dict]:
    where = "" if include_resolved else "WHERE status != 'resolved'"
    return db.rows(
        f"SELECT * FROM alerts {where} ORDER BY status = 'open' DESC, "  # noqa: S608
        "CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, updated_at DESC LIMIT 100"
    )


class AlertUpdate(BaseModel):
    status: Literal["open", "acknowledged", "resolved"]


@router.patch("/alerts/{alert_id}", dependencies=[Medical])
def update_alert(alert_id: int, body: AlertUpdate) -> dict:
    if not db.row("SELECT 1 FROM alerts WHERE id = ?", alert_id):
        raise HTTPException(404, "Alert not found")
    db.update("alerts", alert_id, status=body.status, updated_at=db.now())
    return db.row("SELECT * FROM alerts WHERE id = ?", alert_id)


class Zone(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["crowd", "assembly"] = "crowd"
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    area_m2: float | None = Field(None, gt=0, le=1_000_000)


@router.get("/zones")
def zones() -> list[dict]:
    return db.rows("SELECT * FROM zones ORDER BY kind DESC, name")


@router.post("/zones", status_code=201, dependencies=[Admin])
def create_zone(body: Zone) -> dict:
    if db.row("SELECT 1 FROM zones WHERE name = ?", body.name):
        raise HTTPException(409, "A zone with this name already exists")
    return db.row("SELECT * FROM zones WHERE id = ?", db.insert("zones", **body.model_dump()))


@router.put("/zones/{zone_id}", dependencies=[Admin])
def update_zone(zone_id: int, body: Zone) -> dict:
    if not db.row("SELECT 1 FROM zones WHERE id = ?", zone_id):
        raise HTTPException(404, "Zone not found")
    if db.row("SELECT 1 FROM zones WHERE name = ? AND id != ?", body.name, zone_id):
        raise HTTPException(409, "A zone with this name already exists")
    db.update("zones", zone_id, **body.model_dump())
    return db.row("SELECT * FROM zones WHERE id = ?", zone_id)


@router.delete("/zones/{zone_id}", status_code=204, dependencies=[Admin])
def delete_zone(zone_id: int) -> None:
    db.execute("DELETE FROM zones WHERE id = ?", zone_id)


@router.get("/media/{name:path}", dependencies=[Admin])
def media(name: str) -> FileResponse:
    path = media_path(name)
    if path is None:
        raise HTTPException(404, "This image is no longer kept")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600"})
