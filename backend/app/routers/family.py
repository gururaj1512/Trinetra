"""Family groups that share locations with each other, and nobody else."""

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..security import MaybeUser, hash_token, new_reference, new_token, rate_limit
from ..services.conditions import distance_km

router = APIRouter(prefix="/api/family", tags=["family"])
FRESH_MINUTES = 15


class Join(BaseModel):
    member_name: str = Field(min_length=1, max_length=60)
    phone: str | None = Field(None, max_length=25)


class Create(Join):
    family_name: str = Field(min_length=1, max_length=60)
    alert_distance_m: int = Field(500, ge=100, le=10000)


def current_member(user: MaybeUser, x_member_token: Annotated[str | None, Header()] = None) -> dict:
    """Found by the code kept on this device, or by the account on any device."""
    member = x_member_token and db.row("SELECT * FROM members WHERE token_hash = ?", hash_token(x_member_token))
    if not member and user:
        member = db.row("SELECT * FROM members WHERE user_id = ? ORDER BY id DESC", user["id"])
    if not member:
        raise HTTPException(401, "Join a family group first")
    return member


Member = Annotated[dict, Depends(current_member)]


def _add(family_id: int, body: Join, user: dict | None) -> str:
    token, token_hash = new_token()
    db.insert("members", family_id=family_id, name=body.member_name, phone=body.phone,
              token_hash=token_hash, user_id=user["id"] if user else None, joined_at=db.now())
    return token


@router.post("", status_code=201, dependencies=[rate_limit("family", 10, 600)])
def create(body: Create, user: MaybeUser) -> dict:
    code = new_reference("FAM")
    with db.transaction():
        family_id = db.insert("families", code=code, name=body.family_name,
                              alert_distance_m=body.alert_distance_m, created_at=db.now())
        token = _add(family_id, body, user)
    return {"code": code, "token": token}


# The low limit matters: the code is all that protects a group's locations.
@router.post("/{code}/join", status_code=201, dependencies=[rate_limit("family", 10, 600)])
def join(code: str, body: Join, user: MaybeUser) -> dict:
    family = db.row("SELECT id, code FROM families WHERE code = ?", code.strip().upper())
    if family is None:
        raise HTTPException(404, "No family group has this code")
    if db.row("SELECT COUNT(*) AS n FROM members WHERE family_id = ?", family["id"])["n"] >= 30:
        raise HTTPException(409, "This group is full")
    return {"code": family["code"], "token": _add(family["id"], body, user)}


@router.get("")
def view(member: Member) -> dict:
    family = db.row("SELECT * FROM families WHERE id = ?", member["family_id"])
    cutoff = (datetime.now(UTC) - timedelta(minutes=FRESH_MINUTES)).isoformat(timespec="seconds")
    people = []
    for other in db.rows("SELECT * FROM members WHERE family_id = ? ORDER BY id", family["id"]):
        fresh = other["located_at"] is not None and other["located_at"] >= cutoff
        distance = None
        if other["id"] != member["id"] and other["lat"] is not None and member["lat"] is not None:
            distance = round(distance_km(member["lat"], member["lon"], other["lat"], other["lon"]) * 1000)
        # Phone position error should not trigger a false separation alert.
        margin = min((other["accuracy_m"] or 0) + (member["accuracy_m"] or 0), 200)
        people.append({
            **{k: other[k] for k in ("id", "name", "phone", "lat", "lon", "accuracy_m", "located_at")},
            "is_me": other["id"] == member["id"], "fresh": fresh, "distance_m": distance,
            "separated": bool(fresh and distance is not None
                              and distance - margin > family["alert_distance_m"]),
        })
    return {"name": family["name"], "code": family["code"],
            "alert_distance_m": family["alert_distance_m"], "members": people}


class Position(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(None, ge=0, le=100_000)


@router.put("/location")
def share(body: Position, member: Member) -> dict:
    db.update("members", member["id"], **body.model_dump(), located_at=db.now())
    return view(current_member_by_id(member["id"]))


@router.delete("/location")
def stop_sharing(member: Member) -> dict:
    db.update("members", member["id"], lat=None, lon=None, accuracy_m=None, located_at=None)
    return view(current_member_by_id(member["id"]))


def current_member_by_id(member_id: int) -> dict:
    return db.row("SELECT * FROM members WHERE id = ?", member_id)


@router.delete("/membership", status_code=204)
def leave(member: Member) -> None:
    with db.transaction():
        db.execute("DELETE FROM members WHERE id = ?", member["id"])
        db.execute("DELETE FROM families WHERE id = ? AND NOT EXISTS "
                   "(SELECT 1 FROM members WHERE family_id = ?)", member["family_id"], member["family_id"])
