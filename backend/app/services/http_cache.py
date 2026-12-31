"""Cached access to public data services.

When a service is unreachable, the last real answer is returned with its age. If
there is none, the caller gets an error. Values are never made up.
"""

import json
import logging
import threading
import time
from typing import Any

import httpx

from .. import db
from ..config import get_settings

logger = logging.getLogger(__name__)
_locks: dict[str, threading.Lock] = {}
_failures: dict[str, float] = {}
_status: dict[str, dict[str, str | None]] = {}
RETRY_AFTER = 30


class SourceUnavailable(RuntimeError):
    """A public data service gave no answer and nothing usable is cached."""


def record(name: str, answered: bool) -> None:
    """Remember how each source last behaved, for the system status page."""
    _status.setdefault(name, {"last_answer": None, "last_failure": None})[
        "last_answer" if answered else "last_failure"] = db.now()


def health() -> list[dict]:
    return [{"name": name, **times, "ok": (times["last_answer"] or "") >= (times["last_failure"] or "")}
            for name, times in sorted(_status.items())]


def fetch(name: str, url: str, params: dict[str, Any] | None = None, *, key: str,
          max_age: float, timeout: float = 12) -> tuple[Any, float]:
    """Return the JSON answer and its age in seconds."""
    cached = db.row("SELECT value, stored_at FROM cache WHERE key = ?", key)
    age = time.time() - cached["stored_at"] if cached else None
    if cached and age < max_age:
        return json.loads(cached["value"]), age
    with _locks.setdefault(name, threading.Lock()):
        cached = db.row("SELECT value, stored_at FROM cache WHERE key = ?", key)
        age = time.time() - cached["stored_at"] if cached else None
        if cached and age < max_age:
            return json.loads(cached["value"]), age  # another request just refreshed it
        if time.monotonic() - _failures.get(name, -RETRY_AFTER) >= RETRY_AFTER:
            try:
                response = httpx.get(
                    url, params=params, timeout=timeout, follow_redirects=True,
                    headers={"User-Agent": get_settings().http_user_agent},
                )
                response.raise_for_status()
                data = response.json()
                db.execute(
                    "INSERT INTO cache VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE "
                    "SET value = excluded.value, stored_at = excluded.stored_at",
                    key, json.dumps(data), time.time(),
                )
                record(name, True)
                return data, 0.0
            except (httpx.HTTPError, ValueError) as error:
                record(name, False)
                logger.warning("%s unavailable: %s", name, type(error).__name__)
                if not (isinstance(error, httpx.HTTPStatusError) and error.response.status_code == 400):
                    _failures[name] = time.monotonic()
        if cached:
            return json.loads(cached["value"]), age
    raise SourceUnavailable(f"The {name} service is not answering. Please try again shortly.")
