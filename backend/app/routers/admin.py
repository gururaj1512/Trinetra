"""Administration: figures, accounts, activity log, system status and exports."""

import csv
import io
import os
import resource
import shutil
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from .. import db
from ..config import get_settings
from ..permissions import PERMISSIONS, ROLE_PERMISSIONS, ROLES, Role
from ..security import end_all_sessions, hash_password, require
from ..services import accounts, http_cache
from ..services.notifications import log
from ..vision.models import missing_models
from ..vision.worker import worker

router = APIRouter(prefix="/api/admin", tags=["administration"])
Users = Annotated[dict, require("users.manage")]
IST_DAY = "date(created_at, '+5 hours', '+30 minutes')"


def _counts(table: str) -> dict[str, int]:
    return {r["status"]: r["n"] for r in db.rows(f"SELECT status, COUNT(*) AS n FROM {table} GROUP BY status")}  # noqa: S608


def _per_day(table: str, days: int = 14) -> dict[str, int]:
    since = (datetime.now(UTC) - timedelta(days=days)).isoformat()
    found = db.rows(f"SELECT {IST_DAY} AS day, COUNT(*) AS n FROM {table} WHERE created_at >= ? GROUP BY day", since)  # noqa: S608
    return {r["day"]: r["n"] for r in found}


@router.get("/overview", dependencies=[require("overview.view")])
def overview() -> dict:
    today = datetime.now(UTC) + timedelta(hours=5, minutes=30)
    days = [(today - timedelta(days=n)).date().isoformat() for n in range(13, -1, -1)]
    cases, sos, incidents = _per_day("cases"), _per_day("sos"), _per_day("incidents")
    reunited = db.row("SELECT AVG((julianday(closed_at) - julianday(created_at)) * 24) AS hours "
                      "FROM cases WHERE status = 'reunited' AND kind = 'missing'")["hours"]
    dispatch = db.row(
        "SELECT AVG((julianday(json_extract(h.value, '$.at')) - julianday(s.created_at)) * 1440) AS minutes "
        "FROM sos s, json_each(s.history) h WHERE json_extract(h.value, '$.status') = 'dispatched'")["minutes"]
    return {
        "cases": _counts("cases"), "sos": _counts("sos"), "incidents": _counts("incidents"),
        "to_review": db.row("SELECT COUNT(*) AS n FROM sightings s JOIN cases c ON c.id = s.case_id "
                            "WHERE s.status = 'pending' AND c.status = 'open'")["n"],
        "open_alerts": db.row("SELECT COUNT(*) AS n FROM alerts WHERE status = 'open'")["n"],
        "average_hours_to_reunite": round(reunited, 1) if reunited is not None else None,
        "average_minutes_to_dispatch": round(dispatch, 1) if dispatch is not None else None,
        "people": {r["role"]: r["n"] for r in db.rows(
            "SELECT role, COUNT(*) AS n FROM users WHERE is_active = 1 GROUP BY role")},
        "days": [{"date": d, "cases": cases.get(d, 0), "sos": sos.get(d, 0), "incidents": incidents.get(d, 0)}
                 for d in days],
    }


@router.get("/roles", dependencies=[require("users.manage")])
def roles() -> dict:
    return {"permissions": PERMISSIONS, "roles": {role: sorted(ROLE_PERMISSIONS[role]) for role in ROLES}}


_USER = "id, name, email, phone, role, is_active, must_change_password, created_at, last_login_at"


@router.get("/users", dependencies=[require("users.manage")])
def list_users(role: Role | None = None, q: str = "") -> list[dict]:
    pattern = "%" + q.replace("%", "").replace("_", "") + "%"
    return db.rows(
        f"SELECT {_USER} FROM users WHERE (? IS NULL OR role = ?) AND (name || ' ' || email) LIKE ? "  # noqa: S608
        "ORDER BY role = 'pilgrim', name COLLATE NOCASE LIMIT 500", role, role, pattern)


class NewUser(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=200)
    phone: str | None = Field(None, max_length=25, pattern=r"^[0-9+()\-\s]*$")
    role: Role


@router.post("/users", status_code=201)
def create_user(body: NewUser, admin: Users) -> dict:
    """The new person gets a temporary password, shown once, and must change it at first sign-in."""
    password = accounts.temporary_password()
    try:
        user = accounts.create(body.name, body.email, password, body.role, body.phone or None, True)
    except accounts.AccountError as error:
        raise HTTPException(422, str(error)) from error
    log(admin, f"created a {body.role} account", user["email"])
    return _user(user["id"]) | {"temporary_password": password}


def _user(user_id: int) -> dict:
    user = db.row(f"SELECT {_USER} FROM users WHERE id = ?", user_id)  # noqa: S608
    if user is None:
        raise HTTPException(404, "Account not found")
    return user


class UserUpdate(BaseModel):
    role: Role | None = None
    is_active: bool | None = None


@router.patch("/users/{user_id}")
def update_user(user_id: int, body: UserUpdate, admin: Users) -> dict:
    user = _user(user_id)
    if user_id == admin["id"]:
        raise HTTPException(409, "You cannot change your own role or turn off your own account")
    changes = body.model_dump(exclude_none=True)
    if not changes:
        return user
    db.update("users", user_id, **{k: int(v) if isinstance(v, bool) else v for k, v in changes.items()})
    end_all_sessions(user_id)  # the new role applies at once
    if body.role and body.role != user["role"]:
        log(admin, f"changed a role from {user['role']} to {body.role}", user["email"])
    if body.is_active is not None and body.is_active != bool(user["is_active"]):
        log(admin, f"turned an account {'on' if body.is_active else 'off'}", user["email"])
    return _user(user_id)


@router.post("/users/{user_id}/password")
def reset_password(user_id: int, admin: Users) -> dict:
    user = _user(user_id)
    if user_id == admin["id"]:
        raise HTTPException(409, "Change your own password on your account page")
    password = accounts.temporary_password()
    db.update("users", user_id, password_hash=hash_password(password), must_change_password=1)
    end_all_sessions(user_id)
    log(admin, "reset a password", user["email"])
    return _user(user_id) | {"temporary_password": password}


@router.get("/audit", dependencies=[require("audit.view")])
def audit(q: str = "", before: int | None = None) -> list[dict]:
    pattern = "%" + q.replace("%", "").replace("_", "") + "%"
    return db.rows(
        "SELECT * FROM audit WHERE (? IS NULL OR id < ?) AND (person || ' ' || role || ' ' || action || ' ' || "
        "COALESCE(target, '')) LIKE ? ORDER BY id DESC LIMIT 100", before, before, pattern)


def _memory_mb() -> int:
    """Memory in use now where Linux tells us, and the highest so far elsewhere."""
    statm = Path("/proc/self/statm")
    if statm.exists():
        return round(int(statm.read_text().split()[1]) * os.sysconf("SC_PAGE_SIZE") / 2**20)
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(peak / (2**20 if sys.platform == "darwin" else 2**10))


@router.get("/system", dependencies=[require("system.view")])
def system() -> dict:
    settings = get_settings()
    media = sum(p.stat().st_size for p in settings.media_dir.rglob("*") if p.is_file())
    return {
        "memory_mb": _memory_mb(), "database_mb": round(settings.db_path.stat().st_size / 2**20, 1),
        "pictures_mb": round(media / 2**20, 1),
        "free_disk_gb": round(shutil.disk_usage(settings.data_dir).free / 1e9, 1),
        "models": {"loaded": worker.loaded(), "missing": missing_models()},
        "sources": http_cache.health(),
        "keys": {"Gemini": bool(settings.gemini_api_key), "TomTom": bool(settings.tomtom_api_key)},
        "settings": {"demo_mode": settings.demo_mode, "registration_open": settings.allow_registration,
                     "https_cookies": settings.secure_cookies,
                     "pictures_kept_hours": settings.media_retention_hours,
                     "closed_reports_kept_days": settings.closed_case_retention_days},
    }


EXPORTS = {
    "cases": "SELECT reference, kind, status, age, gender, place, created_at, closed_at FROM cases "
             "WHERE status != 'draft' ORDER BY id",
    "sos": "SELECT reference, need, people, status, ambulance, eta_minutes, created_at, updated_at "
           "FROM sos ORDER BY id",
    "calls": "SELECT reference, reason, caller_role, status, ended_by, sos_reference, created_at, answered_at, "
             "ended_at FROM calls ORDER BY id",
    "incidents": "SELECT reference, kind, priority, status, place, created_at, updated_at FROM incidents ORDER BY id",
}


@router.get("/export/{kind}.csv")
def export(kind: Literal["cases", "sos", "calls", "incidents"],
           user: Annotated[dict, require("exports.create")]) -> Response:
    """Figures for reports. Names, phone numbers, photos and exact positions are left out."""
    found = db.rows(EXPORTS[kind])
    output = io.StringIO()
    if found:
        writer = csv.DictWriter(output, found[0].keys())
        writer.writeheader()
        # A leading quote stops spreadsheets from running text that starts like a formula.
        writer.writerows({k: f"'{v}" if isinstance(v, str) and v[:1] in "=+-@" else v for k, v in r.items()}
                         for r in found)
    log(user, f"exported {kind}")
    return Response(output.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="trinetra-{kind}.csv"'})
