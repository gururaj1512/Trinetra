"""Passwords, sessions, permission checks, per-record access codes and simple rate limits."""

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Cookie, Depends, HTTPException, Request, Response

from . import db
from .config import get_settings
from .permissions import ROLE_PERMISSIONS, Permission, allows

COOKIE = "trinetra_session"
_SCRYPT = {"n": 2**14, "r": 8, "p": 1, "maxmem": 64 * 1024 * 1024}
# Each hash needs 16 MB on purpose. One thread for all of them keeps a rush of sign-ins from filling
# a small server: with a hash in every request thread, 12 sign-ins at once held 130 MB for good.
_hasher = ThreadPoolExecutor(1, thread_name_prefix="password")


def _digest(password: str, salt: bytes) -> str:
    return _hasher.submit(hashlib.scrypt, password.encode(), salt=salt, **_SCRYPT).result().hex()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}:{_digest(password, salt)}"


_NOBODY = hash_password(secrets.token_hex(16))


def password_matches(password: str, stored: str | None) -> bool:
    """Takes the same time for an unknown account, so answers do not reveal who is registered."""
    salt, digest = (stored or _NOBODY).split(":")
    actual = _digest(password, bytes.fromhex(salt))
    return hmac.compare_digest(actual, digest) and stored is not None


def start_session(user_id: int, response: Response) -> None:
    settings = get_settings()
    token = secrets.token_urlsafe(32)
    now = datetime.now(UTC)
    db.insert(
        "sessions", token_hash=hash_token(token), user_id=user_id, created_at=db.now(),
        expires_at=(now + timedelta(hours=settings.session_hours)).isoformat(timespec="seconds"),
    )
    response.set_cookie(
        COOKIE, token, max_age=settings.session_hours * 3600,
        httponly=True, samesite="strict", secure=settings.secure_cookies,
    )


def end_session(token: str | None, response: Response) -> None:
    if token:
        db.execute("DELETE FROM sessions WHERE token_hash = ?", hash_token(token))
    response.delete_cookie(COOKIE)


def end_all_sessions(user_id: int, keep: str | None = None) -> None:
    db.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", user_id, hash_token(keep) if keep else "")


SessionCookie = Annotated[str | None, Cookie(alias=COOKIE)]


def current_user(token: SessionCookie = None) -> dict | None:
    if not token:
        return None
    return db.row(
        "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1", hash_token(token), db.now(),
    )


def signed_in(user: Annotated[dict | None, Depends(current_user)]) -> dict:
    if user is None:
        raise HTTPException(401, "Please sign in first")
    return user


MaybeUser = Annotated[dict | None, Depends(current_user)]
SignedIn = Annotated[dict, Depends(signed_in)]


def require(permission: Permission):
    """A dependency that lets a request through only if the person's role has this permission."""

    def dependency(user: SignedIn) -> dict:
        if user["must_change_password"]:
            raise HTTPException(403, "Please choose your own password first")
        if not allows(user["role"], permission):
            raise HTTPException(403, "Your role cannot do this")
        return user

    return Depends(dependency)


def permissions_of(user: dict) -> list[str]:
    return sorted(ROLE_PERMISSIONS[user["role"]])


def new_token() -> tuple[str, str]:
    """Return a secret for its holder and the hash to store."""
    token = secrets.token_urlsafe(18)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def token_matches(token: str | None, stored_hash: str) -> bool:
    return bool(token) and hmac.compare_digest(hash_token(token), stored_hash)


def owns(record: dict | None, token: str | None, user: dict | None) -> bool:
    """A record belongs to whoever holds its private code, and to the account that created it."""
    if record is None:
        return False
    return token_matches(token, record["token_hash"]) or (user is not None and record["user_id"] == user["id"])


def new_reference(prefix: str) -> str:
    alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"  # no characters that look alike
    return f"{prefix}-" + "".join(secrets.choice(alphabet) for _ in range(6))


_hits: dict[str, deque[float]] = defaultdict(deque)


def check_rate(key: str, limit: int, seconds: int) -> None:
    hits, cutoff = _hits[key], time.monotonic() - seconds
    while hits and hits[0] < cutoff:
        hits.popleft()
    if len(hits) >= limit:
        raise HTTPException(429, "Too many requests. Please wait a moment and try again.")
    hits.append(time.monotonic())


def limit_phone(name: str, phone: str, limit: int, seconds: int) -> None:
    """For emergencies. Thousands of phones can share one network address, so each number has its own limit too."""
    check_rate(f"{name}-phone:{''.join(c for c in phone if c.isdigit())[-10:]}", limit, seconds)


def rate_limit(name: str, limit: int, seconds: int):
    """Limit calls per client address. State is in memory, so it suits one process."""

    def dependency(request: Request) -> None:
        check_rate(f"{name}:{request.client.host if request.client else 'unknown'}", limit, seconds)

    return Depends(dependency)
