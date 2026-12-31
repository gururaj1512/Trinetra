"""Alerts, zones and staff-only images."""

from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .. import db
from ..media import media_path
from ..permissions import Permission, allows
from ..security import SignedIn, require
from ..services.notifications import log

router = APIRouter(prefix="/api", tags=["staff"])
Zones = Annotated[dict, require("zones.manage")]
MEDICAL_KINDS = ("sos", "call", "crowd", "weather", "air", "river", "earthquake", "warnings")
MEDIA_PERMISSIONS: dict[str, Permission] = {
    "cases": "cases.view", "sightings": "cases.review", "analysis": "footage.use", "alerts": "alerts.view",
    "incidents": "incidents.work",
}


@router.get("/alerts")
def alerts(user: Annotated[dict, require("alerts.view")], include_resolved: bool = False) -> list[dict]:
    where = "WHERE 1" if include_resolved else "WHERE status != 'resolved'"
    if user["role"] == "medical":
        where += f" AND kind IN {MEDICAL_KINDS}"
    return db.rows(
        f"SELECT * FROM alerts {where} ORDER BY status = 'open' DESC, "  # noqa: S608
        "CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, updated_at DESC LIMIT 100"
    )


class AlertUpdate(BaseModel):
    status: Literal["open", "acknowledged", "resolved"]


@router.patch("/alerts/{alert_id}")
def update_alert(alert_id: int, body: AlertUpdate, user: Annotated[dict, require("alerts.manage")]) -> dict:
    alert = db.row("SELECT title FROM alerts WHERE id = ?", alert_id)
    if alert is None:
        raise HTTPException(404, "Alert not found")
    db.update("alerts", alert_id, status=body.status, updated_at=db.now())
    log(user, f"marked an alert as {body.status}", f"alert {alert_id}")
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


@router.post("/zones", status_code=201)
def create_zone(body: Zone, user: Zones) -> dict:
    if db.row("SELECT 1 FROM zones WHERE name = ?", body.name):
        raise HTTPException(409, "A zone with this name already exists")
    log(user, "added a zone", body.name)
    return db.row("SELECT * FROM zones WHERE id = ?", db.insert("zones", **body.model_dump()))


@router.put("/zones/{zone_id}")
def update_zone(zone_id: int, body: Zone, user: Zones) -> dict:
    if not db.row("SELECT 1 FROM zones WHERE id = ?", zone_id):
        raise HTTPException(404, "Zone not found")
    if db.row("SELECT 1 FROM zones WHERE name = ? AND id != ?", body.name, zone_id):
        raise HTTPException(409, "A zone with this name already exists")
    db.update("zones", zone_id, **body.model_dump())
    log(user, "changed a zone", body.name)
    return db.row("SELECT * FROM zones WHERE id = ?", zone_id)


@router.delete("/zones/{zone_id}", status_code=204)
def delete_zone(zone_id: int, user: Zones) -> None:
    zone = db.row("SELECT name FROM zones WHERE id = ?", zone_id)
    if zone is None:
        raise HTTPException(404, "Zone not found")
    db.execute("DELETE FROM zones WHERE id = ?", zone_id)
    log(user, "deleted a zone", zone["name"])


@router.get("/media/{name:path}")
def media(name: str, user: SignedIn) -> FileResponse:
    """Each kind of picture needs the permission of the page it is shown on."""
    needed = MEDIA_PERMISSIONS.get(name.split("/")[0])
    if needed is None or user["must_change_password"] or not allows(user["role"], needed):
        raise HTTPException(403 if needed else 404, "Your role cannot see this image")
    path = media_path(name)
    if path is None:
        raise HTTPException(404, "This image is no longer kept")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600"})
