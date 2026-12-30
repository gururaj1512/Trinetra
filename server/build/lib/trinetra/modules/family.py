"""Family groups: live location sharing and an alert when members drift apart."""

import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import FamilyGroup, FamilyMember, Location, User, now
from ..events import publish
from ..security import CurrentUser, Db
from .alerts import raise_alert
from .hazards import distance_km

router = APIRouter(tags=["family"])
# No letters or digits that are easily confused when read aloud.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    alert_distance_m: int = Field(default=500, ge=100, le=10_000)


class JoinIn(BaseModel):
    code: str = Field(min_length=8, max_length=10)


class LocationIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0)


class MemberOut(BaseModel):
    user_id: int
    name: str
    phone: str
    lat: float | None = None
    lon: float | None = None
    accuracy_m: float | None = None
    updated_at: datetime | None = None
    fresh: bool = False
    distance_m: int | None = None  # from the person asking


class GroupOut(BaseModel):
    id: int
    name: str
    code: str
    alert_distance_m: int
    is_owner: bool
    members: list[MemberOut]


def _fresh(location: Location | None) -> bool:
    limit = now() - timedelta(minutes=get_settings().location_fresh_minutes)
    return location is not None and location.updated_at > limit


def _metres(a: Location, b: Location) -> float:
    return distance_km(a.lat, a.lon, b.lat, b.lon) * 1000


def _members(db: Session, group_id: int) -> list[tuple[User, Location | None]]:
    query = db.query(User, Location).join(FamilyMember, FamilyMember.user_id == User.id)
    return query.outerjoin(Location, Location.user_id == User.id).filter(FamilyMember.group_id == group_id).all()


def _group_out(db: Session, group: FamilyGroup, user: User) -> GroupOut:
    members = _members(db, group.id)
    mine = next((loc for u, loc in members if u.id == user.id), None)
    rows = []
    for member, location in members:
        row = MemberOut(user_id=member.id, name=member.name, phone=member.phone)
        if location:
            row.lat, row.lon, row.accuracy_m = location.lat, location.lon, location.accuracy_m
            row.updated_at, row.fresh = location.updated_at, _fresh(location)
            if mine and member.id != user.id:
                row.distance_m = round(_metres(mine, location))
        rows.append(row)
    rows.sort(key=lambda r: (r.user_id != user.id, r.name))
    return GroupOut(
        id=group.id,
        name=group.name,
        code=group.code,
        alert_distance_m=group.alert_distance_m,
        is_owner=group.created_by == user.id,
        members=rows,
    )


def _my_group(db: Session, group_id: int, user: User) -> FamilyGroup:
    if db.get(FamilyMember, (group_id, user.id)) is None:
        raise HTTPException(404, "This group does not exist.")
    return db.get(FamilyGroup, group_id)


def _my_groups(db: Session, user: User) -> list[FamilyGroup]:
    query = db.query(FamilyGroup).join(FamilyMember, FamilyMember.group_id == FamilyGroup.id)
    return query.filter(FamilyMember.user_id == user.id).order_by(FamilyGroup.id).all()


def _publish_group(db: Session, group: FamilyGroup) -> None:
    publish("family", user_ids={u.id for u, _ in _members(db, group.id)}, group_id=group.id)


@router.get("/family", response_model=list[GroupOut])
def list_groups(user: CurrentUser, db: Db):
    return [_group_out(db, g, user) for g in _my_groups(db, user)]


@router.post("/family", response_model=GroupOut, status_code=201)
def create_group(body: GroupIn, user: CurrentUser, db: Db):
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    group = FamilyGroup(name=body.name, code=code, alert_distance_m=body.alert_distance_m, created_by=user.id)
    db.add(group)
    db.flush()
    db.add(FamilyMember(group_id=group.id, user_id=user.id))
    db.commit()
    return _group_out(db, group, user)


@router.post("/family/join", response_model=GroupOut)
def join_group(body: JoinIn, user: CurrentUser, db: Db):
    group = db.query(FamilyGroup).filter_by(code=body.code.strip().upper()).first()
    if group is None:
        raise HTTPException(404, "No group has this code. Please check it.")
    if db.get(FamilyMember, (group.id, user.id)) is None:
        db.add(FamilyMember(group_id=group.id, user_id=user.id))
        db.commit()
        _publish_group(db, group)
    return _group_out(db, group, user)


@router.delete("/family/{group_id}/members/{user_id}", status_code=204)
def remove_member(group_id: int, user_id: int, user: CurrentUser, db: Db):
    """Leave a group, or remove someone from a group you created. The creator leaving ends the group."""
    group = _my_group(db, group_id, user)
    if user_id != user.id and group.created_by != user.id:
        raise HTTPException(403, "Only the person who made the group can remove others.")
    _publish_group(db, group)
    if user_id == group.created_by:
        db.delete(group)
    else:
        db.query(FamilyMember).filter_by(group_id=group_id, user_id=user_id).delete()
    db.commit()


@router.put("/family/location", status_code=204)
def share_location(body: LocationIn, user: CurrentUser, db: Db):
    location = db.merge(Location(user_id=user.id, updated_at=now(), **body.model_dump()))
    db.commit()
    for group in _my_groups(db, user):
        _publish_group(db, group)
        _alert_if_apart(db, group, user, location)


def _alert_if_apart(db: Session, group: FamilyGroup, user: User, mine: Location) -> None:
    for other, theirs in _members(db, group.id):
        if other.id == user.id or not _fresh(theirs):
            continue
        # Count GPS error in the pair's favour so that poor reception does not cause false alarms.
        apart = _metres(mine, theirs) - (mine.accuracy_m or 0) - (theirs.accuracy_m or 0)
        if apart <= group.alert_distance_m:
            continue
        for reader, away in ((user, other), (other, user)):
            raise_alert(
                db,
                "family",
                "warning",
                f"{away.name} is more than {group.alert_distance_m} m away from you",
                f"Group {group.name}. Open the family page to see where they are.",
                link="/family",
                user_id=reader.id,
                quiet_minutes=get_settings().family_alert_cooldown_minutes,
            )


@router.delete("/family/location", status_code=204)
def stop_sharing(user: CurrentUser, db: Db):
    """Forget the caller's position at once."""
    db.query(Location).filter_by(user_id=user.id).delete()
    db.commit()
    for group in _my_groups(db, user):
        _publish_group(db, group)
