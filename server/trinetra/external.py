"""Cached calls to public data providers.

If a provider fails, the last good answer is returned with its age, never an invented value.
"""

import logging
import threading
import time
from dataclasses import dataclass
from typing import Any

import httpx

from .config import get_settings

log = logging.getLogger(__name__)
FAILURE_PAUSE = 60  # seconds before asking a failing provider again


class Unavailable(RuntimeError):
    pass


@dataclass
class _Entry:
    value: Any = None
    fetched: float | None = None
    failed: float | None = None


@dataclass(frozen=True)
class Answer:
    value: Any
    age_seconds: int


_cache: dict[str, _Entry] = {}
_locks: dict[str, threading.Lock] = {}
_client: httpx.Client | None = None


def client() -> httpx.Client:
    global _client
    if _client is None:
        _client = httpx.Client(timeout=15, headers={"User-Agent": get_settings().http_user_agent})
    return _client


def fetch_json(url: str, params: dict | None = None, *, ttl: int, method: str = "GET", data: dict | None = None):
    """Return an Answer, from memory if it is younger than ttl seconds."""
    key = f"{method} {httpx.URL(url, params=params)} {data}"
    with _locks.setdefault(url, threading.Lock()):  # one request at a time per provider
        entry = _cache.setdefault(key, _Entry())
        clock = time.monotonic()
        fresh = entry.fetched is not None and clock - entry.fetched < ttl
        paused = entry.failed is not None and clock - entry.failed < FAILURE_PAUSE
        if not fresh and not paused:
            try:
                response = client().request(method, url, params=params, data=data)
                response.raise_for_status()
                entry.value, entry.fetched, entry.failed = response.json(), time.monotonic(), None
            except (httpx.HTTPError, ValueError) as error:
                log.warning("%s did not answer: %s", httpx.URL(url).host, type(error).__name__)
                entry.failed = clock
        if len(_cache) > 500:
            del _cache[next(iter(_cache))]
        if entry.fetched is None:
            raise Unavailable(f"{httpx.URL(url).host} is not answering right now.")
        return Answer(entry.value, int(time.monotonic() - entry.fetched))
