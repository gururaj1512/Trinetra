"""Personal messages shown under the bell, and the activity log."""

from .. import db

KEEP_DAYS = 30


def notify(user_id: int | None, title: str, body: str | None = None, link: str | None = None) -> None:
    """Does nothing for records made without an account; those people check their private code instead."""
    if user_id is not None:
        db.insert("notifications", user_id=user_id, title=title, body=body, link=link, created_at=db.now())


def log(user: dict, action: str, target: str | None = None, detail: str | None = None) -> None:
    """Record who did what. Keep personal details out of `detail`, because the log outlives the records."""
    db.insert("audit", user_id=user["id"], person=user["name"], role=user["role"], action=action,
              target=target, detail=detail, created_at=db.now())
