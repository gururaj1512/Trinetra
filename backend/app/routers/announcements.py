"""Messages from the control room to everyone, or to staff only."""

from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..permissions import STAFF
from ..security import MaybeUser, require
from ..services.notifications import log

router = APIRouter(prefix="/api/announcements", tags=["announcements"])
Editor = Annotated[dict, require("announcements.manage")]


@router.get("")
def current(user: MaybeUser) -> list[dict]:
    staff = user is not None and user["role"] in STAFF
    return db.rows(
        "SELECT id, title, body, severity, audience, author, created_at, expires_at FROM announcements "
        "WHERE (expires_at IS NULL OR expires_at > ?) AND (audience = 'everyone' OR ?) "
        "ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, id DESC LIMIT 20",
        db.now(), staff)


class Announcement(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    body: str | None = Field(None, max_length=1000)
    severity: Literal["info", "warning", "critical"] = "info"
    audience: Literal["everyone", "staff"] = "everyone"
    hours: int | None = Field(24, ge=1, le=24 * 30)


@router.post("", status_code=201)
def publish(body: Announcement, user: Editor) -> dict:
    expires = None
    if body.hours:
        expires = (datetime.now(UTC) + timedelta(hours=body.hours)).isoformat(timespec="seconds")
    new_id = db.insert("announcements", **body.model_dump(exclude={"hours"}), author=user["name"],
                       created_at=db.now(), expires_at=expires)
    log(user, "published an announcement", body.title)
    return db.row("SELECT * FROM announcements WHERE id = ?", new_id)


@router.delete("/{announcement_id}", status_code=204)
def remove(announcement_id: int, user: Editor) -> None:
    found = db.row("SELECT title FROM announcements WHERE id = ?", announcement_id)
    if found is None:
        raise HTTPException(404, "Announcement not found")
    db.execute("DELETE FROM announcements WHERE id = ?", announcement_id)
    log(user, "removed an announcement", found["title"])
