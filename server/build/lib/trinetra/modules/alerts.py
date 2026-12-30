"""One alert feed shared by every feature, plus notices that staff place on the map."""

from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..db import Advisory, Alert, User, now
from ..events import publish
from ..security import Admin, CurrentUser, Db

router = APIRouter(tags=["alerts"])
Severity = Literal["info", "warning", "critical"]


class AlertOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: str
    severity: Severity
    title: str
    body: str
    link: str
    acknowledged: bool
    created_at: datetime


class Broadcast(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    body: str = Field(default="", max_length=1000)
    severity: Severity = "info"


class AdvisoryIn(BaseModel):
    kind: Literal["closure", "diversion", "notice"]
    title: str = Field(min_length=3, max_length=120)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class AdvisoryOut(AdvisoryIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime


def raise_alert(
    db: Session,
    kind: str,
    severity: Severity,
    title: str,
    body: str = "",
    *,
    link: str = "",
    user_id: int | None = None,
    audience: str | None = None,
    quiet_minutes: int = 0,
) -> Alert | None:
    """Store an alert and push it to open browsers.

    With quiet_minutes, the same title to the same people is not repeated within that time.
    """
    if quiet_minutes:
        repeat = (
            db.query(Alert)
            .filter_by(kind=kind, title=title[:160], user_id=user_id, audience=audience)
            .filter(Alert.created_at > now() - timedelta(minutes=quiet_minutes))
            .first()
        )
        if repeat:
            return None
    alert = Alert(
        kind=kind,
        severity=severity,
        title=title[:160],
        body=body,
        link=link,
        user_id=user_id,
        audience=audience,
    )
    db.add(alert)
    db.commit()
    everyone = audience == "everyone"
    publish(
        "alert",
        user_ids=None if everyone else {user_id} if user_id else set(),
        roles=None if everyone else {audience} if audience else set(),
        alert=AlertOut.model_validate(alert).model_dump(mode="json"),
    )
    return alert


def _visible_to(user: User):
    return or_(Alert.user_id == user.id, Alert.audience == user.role, Alert.audience == "everyone")


@router.get("/alerts", response_model=list[AlertOut])
def list_alerts(user: CurrentUser, db: Db, limit: int = 50):
    query = db.query(Alert).filter(_visible_to(user)).order_by(Alert.id.desc())
    return query.limit(min(limit, 200)).all()


@router.post("/alerts/{alert_id}/acknowledge", response_model=AlertOut)
def acknowledge(alert_id: int, user: CurrentUser, db: Db):
    alert = db.query(Alert).filter(Alert.id == alert_id, _visible_to(user)).first()
    if alert is None:
        raise HTTPException(404, "This alert does not exist.")
    if alert.audience == "everyone" and user.role != "admin":
        raise HTTPException(403, "Only an admin can close a notice to everyone.")
    alert.acknowledged = True
    db.commit()
    return alert


@router.post("/alerts/broadcast", response_model=AlertOut, status_code=201)
def broadcast(body: Broadcast, _: Admin, db: Db):
    return raise_alert(db, "notice", body.severity, body.title, body.body, audience="everyone")


@router.get("/advisories", response_model=list[AdvisoryOut])
def list_advisories(db: Db):
    return db.query(Advisory).order_by(Advisory.id.desc()).limit(200).all()


@router.post("/advisories", response_model=AdvisoryOut, status_code=201)
def add_advisory(body: AdvisoryIn, _: Admin, db: Db):
    advisory = Advisory(**body.model_dump())
    db.add(advisory)
    db.commit()
    return advisory


@router.delete("/advisories/{advisory_id}", status_code=204)
def delete_advisory(advisory_id: int, _: Admin, db: Db):
    db.query(Advisory).filter_by(id=advisory_id).delete()
    db.commit()
