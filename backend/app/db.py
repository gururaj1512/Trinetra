"""SQLite storage. One file, no database server."""

import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .config import get_settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'pilgrim',
    is_active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0,
    emergency_name TEXT, emergency_phone TEXT, medical_notes TEXT,
    announcements_seen_at TEXT, created_at TEXT NOT NULL, last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL, body TEXT, link TEXT, read_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, id);
CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT, severity TEXT NOT NULL DEFAULT 'info',
    audience TEXT NOT NULL DEFAULT 'everyone', author TEXT NOT NULL,
    created_at TEXT NOT NULL, expires_at TEXT
);
CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY, reference TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL, description TEXT NOT NULL, place TEXT, lat REAL NOT NULL, lon REAL NOT NULL,
    photo TEXT, phone TEXT, status TEXT NOT NULL DEFAULT 'new', priority TEXT NOT NULL DEFAULT 'normal',
    assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
    history TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, user_id INTEGER, person TEXT NOT NULL, role TEXT NOT NULL,
    action TEXT NOT NULL, target TEXT, detail TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS zones (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'crowd',
    lat REAL NOT NULL, lon REAL NOT NULL, area_m2 REAL
);
CREATE TABLE IF NOT EXISTS cameras (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, source TEXT,
    zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL,
    enabled INTEGER NOT NULL DEFAULT 1, checks TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting', status_detail TEXT,
    last_frame_at TEXT, last_result TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0,
    filename TEXT NOT NULL, path TEXT, params TEXT NOT NULL, result TEXT, error TEXT,
    created_at TEXT NOT NULL, finished_at TEXT
);
CREATE TABLE IF NOT EXISTS readings (
    id INTEGER PRIMARY KEY, zone_id INTEGER REFERENCES zones(id) ON DELETE CASCADE,
    camera_id INTEGER REFERENCES cameras(id) ON DELETE SET NULL,
    people INTEGER NOT NULL, level TEXT NOT NULL, density REAL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS readings_zone ON readings(zone_id, created_at);
CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY, reference TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('missing', 'found')),
    status TEXT NOT NULL DEFAULT 'open', name TEXT, age INTEGER, gender TEXT,
    description TEXT, clothing TEXT, languages TEXT,
    place TEXT, lat REAL, lon REAL, seen_at TEXT,
    contact_name TEXT, contact_phone TEXT, staff_notes TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT
);
CREATE TABLE IF NOT EXISTS case_photos (
    id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    path TEXT NOT NULL, embedding BLOB NOT NULL, quality TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sightings (
    id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    source TEXT NOT NULL CHECK (source IN ('video', 'camera', 'report')),
    matched_case_id INTEGER REFERENCES cases(id) ON DELETE CASCADE,
    camera_id INTEGER REFERENCES cameras(id) ON DELETE SET NULL, job_id TEXT,
    score REAL NOT NULL, strength TEXT NOT NULL, frames INTEGER NOT NULL DEFAULT 1,
    start_seconds REAL, end_seconds REAL, seen_at TEXT, place TEXT, lat REAL, lon REAL,
    snapshot TEXT, face TEXT, status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL, reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS sightings_case ON sightings(case_id, status);
CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, severity TEXT NOT NULL,
    title TEXT NOT NULL, detail TEXT, link TEXT, dedupe_key TEXT NOT NULL,
    zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL, snapshot TEXT,
    status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS alerts_open ON alerts(status, dedupe_key);
CREATE TABLE IF NOT EXISTS sos (
    id INTEGER PRIMARY KEY, reference TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL,
    need TEXT NOT NULL, name TEXT, phone TEXT NOT NULL, details TEXT,
    people INTEGER NOT NULL DEFAULT 1, lat REAL NOT NULL, lon REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested', ambulance TEXT, eta_minutes INTEGER,
    history TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS calls (
    id INTEGER PRIMARY KEY, reference TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, caller_role TEXT,
    reason TEXT NOT NULL, name TEXT, phone TEXT NOT NULL, details TEXT, place TEXT, lat REAL, lon REAL,
    status TEXT NOT NULL CHECK (status IN ('ringing', 'active', 'ended', 'missed', 'cancelled')),
    answered_by INTEGER REFERENCES users(id) ON DELETE SET NULL, doctor TEXT, advice TEXT,
    sos_reference TEXT, ended_by TEXT, called_back_by TEXT,
    created_at TEXT NOT NULL, answered_at TEXT, ended_at TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS calls_status ON calls(status);
CREATE TABLE IF NOT EXISTS camps (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
    phone TEXT, beds INTEGER NOT NULL DEFAULT 0, beds_free INTEGER NOT NULL DEFAULT 0,
    is_open INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS families (
    id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    alert_distance_m INTEGER NOT NULL DEFAULT 500, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    name TEXT NOT NULL, phone TEXT, token_hash TEXT NOT NULL,
    lat REAL, lon REAL, accuracy_m REAL, located_at TEXT, joined_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS warnings (
    identifier TEXT PRIMARY KEY, event TEXT, severity TEXT, certainty TEXT, headline TEXT, headline_hi TEXT,
    instruction TEXT, sender TEXT, effective TEXT, expires TEXT, applies INTEGER NOT NULL,
    replaces TEXT, listed TEXT  -- numbers of older messages, and a fingerprint of the entry in the list
);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, stored_at REAL NOT NULL);
"""

JSON_COLUMNS = {"params", "result", "checks", "last_result", "history"}
_local = threading.local()


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def connect(path: Path | None = None) -> sqlite3.Connection:
    path = path or get_settings().db_path
    if getattr(_local, "path", None) != path:
        connection = sqlite3.connect(path, timeout=15, isolation_level=None)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA synchronous = NORMAL")
        connection.execute("PRAGMA secure_delete = ON")  # deleted faces do not linger in the file
        _local.connection, _local.path = connection, path
    return _local.connection


# Columns added after the first release. SQLite has no "add column if not exists".
ADDED_COLUMNS = {
    "users": ["on_duty INTEGER"],  # empty until the person switches video calls on or off
    "cases": ["user_id INTEGER REFERENCES users(id) ON DELETE SET NULL"],
    "sos": ["user_id INTEGER REFERENCES users(id) ON DELETE SET NULL"],
    "members": ["user_id INTEGER REFERENCES users(id) ON DELETE SET NULL"],
    "sightings": ["note TEXT", "reported_by TEXT"],
}


def init_db() -> None:
    connection = connect()
    connection.executescript(SCHEMA)
    for table, columns in ADDED_COLUMNS.items():
        known = {r["name"] for r in connection.execute(f"PRAGMA table_info({table})")}
        for column in columns:
            if column.split()[0] not in known:
                connection.execute(f"ALTER TABLE {table} ADD COLUMN {column}")


def _decode(row: sqlite3.Row) -> dict[str, Any]:
    item = dict(row)
    for column in JSON_COLUMNS & item.keys():
        if item[column] is not None:
            item[column] = json.loads(item[column])
    return item


def rows(sql: str, *args: Any) -> list[dict[str, Any]]:
    return [_decode(row) for row in connect().execute(sql, args)]


def row(sql: str, *args: Any) -> dict[str, Any] | None:
    found = connect().execute(sql, args).fetchone()
    return _decode(found) if found else None


def execute(sql: str, *args: Any) -> sqlite3.Cursor:
    return connect().execute(sql, args)


def _encode(value: Any) -> Any:
    return json.dumps(value) if isinstance(value, dict | list) else value


def insert(table: str, **values: Any) -> int:
    """Insert a row. Table and column names come from code, never from requests."""
    columns = ", ".join(values)
    marks = ", ".join("?" * len(values))
    cursor = connect().execute(
        f"INSERT INTO {table} ({columns}) VALUES ({marks})",  # noqa: S608
        [_encode(v) for v in values.values()],
    )
    return int(cursor.lastrowid or 0)


def update(table: str, row_id: int | str, **values: Any) -> None:
    if not values:
        return
    columns = ", ".join(f"{name} = ?" for name in values)
    connect().execute(
        f"UPDATE {table} SET {columns} WHERE id = ?",  # noqa: S608
        [*(_encode(v) for v in values.values()), row_id],
    )


@contextmanager
def transaction():
    connection = connect()
    connection.execute("BEGIN IMMEDIATE")
    try:
        yield connection
    except BaseException:
        connection.execute("ROLLBACK")
        raise
    connection.execute("COMMIT")
