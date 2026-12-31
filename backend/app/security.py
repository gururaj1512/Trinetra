"""Staff sessions, per-record access tokens and simple rate limits."""

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from typing import Annotated

from fastapi import Cookie, Depends, HTTPException, Request

from .config import get_settings

COOKIE = "trinetra_session"
_fallback_key = secrets.token_hex(32)


def _sign(payload: str) -> str:
    # Without a configured key, sessions simply end when the server restarts.
    key = get_settings().secret_key or _fallback_key
    return hmac.new(key.encode(), payload.encode(), hashlib.sha256).hexdigest()


def create_session(role: str) -> str:
    payload = f"{role}.{int(time.time()) + get_settings().session_hours * 3600}"
    return f"{payload}.{_sign(payload)}"


def read_session(value: str | None) -> str | None:
    if not value or value.count(".") != 2:
        return None
    role, expires, signature = value.split(".")
    if not hmac.compare_digest(signature, _sign(f"{role}.{expires}")):
        return None
    return role if int(expires) > time.time() else None


def check_password(role: str, password: str) -> bool:
    settings = get_settings()
    expected = {"admin": settings.admin_password, "medical": settings.medical_password}.get(role)
    return bool(expected) and hmac.compare_digest(password.encode(), expected.encode())


def current_role(trinetra_session: Annotated[str | None, Cookie()] = None) -> str | None:
    return read_session(trinetra_session)


def require(*roles: str):
    def dependency(role: Annotated[str | None, Depends(current_role)]) -> str:
        if role is None:
            raise HTTPException(401, "Staff sign-in required")
        if role not in roles:
            raise HTTPException(403, "Your staff role cannot do this")
        return role

    return Depends(dependency)


Admin = require("admin")
Medical = require("admin", "medical")


def new_token() -> tuple[str, str]:
    """Return a secret for its holder and the hash to store."""
    token = secrets.token_urlsafe(18)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def token_matches(token: str | None, stored_hash: str) -> bool:
    return bool(token) and hmac.compare_digest(hash_token(token), stored_hash)


def new_reference(prefix: str) -> str:
    alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"  # no characters that look alike
    return f"{prefix}-" + "".join(secrets.choice(alphabet) for _ in range(6))


_hits: dict[str, deque[float]] = defaultdict(deque)


def rate_limit(name: str, limit: int, seconds: int):
    """Limit calls per client address. State is in memory, so it suits one process."""

    def dependency(request: Request) -> None:
        client = request.client.host if request.client else "unknown"
        hits, cutoff = _hits[f"{name}:{client}"], time.monotonic() - seconds
        while hits and hits[0] < cutoff:
            hits.popleft()
        if len(hits) >= limit:
            raise HTTPException(429, "Too many requests. Please wait a moment and try again.")
        hits.append(time.monotonic())

    return Depends(dependency)
