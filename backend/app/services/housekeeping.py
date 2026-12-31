"""Periodic work: idle models, expired media, closed cases, conditions and place lists."""

import itertools
import logging
import threading
import time
from datetime import UTC, datetime, timedelta

from .. import db, media
from ..config import get_settings
from ..vision.worker import worker
from . import conditions, notifications, official_warnings, places
from .lost_found import delete_case_media

logger = logging.getLogger(__name__)
_stop = threading.Event()
_thread: threading.Thread | None = None


def _before(**age: float) -> str:
    return (datetime.now(UTC) - timedelta(**age)).isoformat(timespec="seconds")


def clean() -> None:
    settings = get_settings()
    cutoff = _before(hours=settings.media_retention_hours)
    db.execute("DELETE FROM jobs WHERE finished_at < ?", cutoff)
    db.execute("DELETE FROM alerts WHERE status = 'resolved' AND updated_at < ?", cutoff)
    db.execute("DELETE FROM readings WHERE created_at < ?", cutoff)
    db.execute("UPDATE members SET lat = NULL, lon = NULL, accuracy_m = NULL, located_at = NULL "
               "WHERE located_at < ?", cutoff)
    db.execute("DELETE FROM sos WHERE status IN ('completed', 'cancelled') AND updated_at < ?", _before(days=30))
    db.execute("DELETE FROM calls WHERE ended_at < ?", _before(days=30))
    db.execute("DELETE FROM sessions WHERE expires_at < ?", db.now())
    db.execute("DELETE FROM audit WHERE created_at < ?", _before(days=90))
    db.execute("DELETE FROM notifications WHERE created_at < ?", _before(days=notifications.KEEP_DAYS))
    db.execute("DELETE FROM announcements WHERE expires_at < ?", _before(days=30))
    db.execute("UPDATE incidents SET photo = NULL, phone = NULL WHERE status IN ('resolved', 'dismissed') "
               "AND updated_at < ?", _before(days=settings.closed_case_retention_days))
    _delete_cases("closed_at < ? OR (status = 'draft' AND created_at < ?)",
                  _before(days=settings.closed_case_retention_days), _before(hours=1))
    if settings.demo_mode:
        a_day_ago = _before(days=1)
        _delete_cases("created_at < ?", a_day_ago)
        for table in ("sos", "calls", "families", "alerts", "incidents", "notifications"):
            db.execute(f"DELETE FROM {table} WHERE created_at < ?", a_day_ago)  # noqa: S608
        db.execute("DELETE FROM users WHERE role = 'pilgrim' AND created_at < ?", a_day_ago)
    _delete_unused_files(settings.media_retention_hours * 3600)


def _delete_cases(condition: str, *values: str) -> None:
    for case in db.rows(f"SELECT id FROM cases WHERE {condition}", *values):  # noqa: S608
        delete_case_media(case["id"])
        db.execute("DELETE FROM cases WHERE id = ?", case["id"])


def _delete_unused_files(max_age: float) -> None:
    """Remove expired analysis and alert images, and any orphaned face image."""
    kept = {r["p"] for r in db.rows(
        "SELECT path AS p FROM case_photos UNION SELECT snapshot FROM sightings UNION SELECT face FROM sightings "
        "UNION SELECT snapshot FROM alerts UNION SELECT photo FROM incidents"
    )}
    root = get_settings().media_dir
    for path in root.rglob("*.*"):
        name = path.relative_to(root).as_posix()
        if name not in kept and time.time() - path.stat().st_mtime > max_age:
            media.delete_media(name)


def _loop() -> None:
    last_clean = last_conditions = float("-inf")
    categories = itertools.cycle(places.PLACE_FILTERS)
    while not _stop.wait(15):
        try:
            worker.stop_if_idle(get_settings().model_idle_seconds)
            if time.monotonic() - last_conditions > 900:
                last_conditions = time.monotonic()
                conditions.refresh_alerts()
            places.refresh(next(categories))
            official_warnings.refresh()
            if time.monotonic() - last_clean > 3600:
                last_clean = time.monotonic()
                clean()
        except Exception:
            logger.exception("housekeeping failed")


def start() -> None:
    global _thread
    _stop.clear()
    _thread = threading.Thread(target=_loop, name="housekeeping", daemon=True)
    _thread.start()


def stop() -> None:
    _stop.set()
