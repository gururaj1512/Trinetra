"""One alert list for every part of the system."""

from .. import db

SEVERITIES = ("info", "warning", "critical")


def raise_alert(
    kind: str, severity: str, title: str, *, key: str, detail: str | None = None,
    link: str | None = None, zone_id: int | None = None, snapshot: str | None = None,
) -> int:
    """Open an alert, or refresh the open one with the same key instead of repeating it."""
    stamp = db.now()
    with db.transaction():
        existing = db.row(
            "SELECT id, severity FROM alerts WHERE dedupe_key = ? AND status != 'resolved'", key
        )
        if existing is None:
            return db.insert(
                "alerts", kind=kind, severity=severity, title=title, detail=detail, link=link,
                dedupe_key=key, zone_id=zone_id, snapshot=snapshot,
                created_at=stamp, updated_at=stamp,
            )
        changes = {"title": title, "detail": detail, "updated_at": stamp}
        if SEVERITIES.index(severity) > SEVERITIES.index(existing["severity"]):
            changes["status"] = "open"  # a worsening situation needs a fresh look
        db.update("alerts", existing["id"], severity=severity, **changes)
        return existing["id"]


def resolve(key: str) -> None:
    db.execute(
        "UPDATE alerts SET status = 'resolved', updated_at = ? "
        "WHERE dedupe_key = ? AND status != 'resolved'", db.now(), key,
    )
