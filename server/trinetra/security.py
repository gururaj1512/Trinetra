"""Passwords, login sessions and role checks."""

import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .config import get_settings
from .db import LoginSession, User, get_db, now

COOKIE = "trinetra_session"
_SCRYPT = {"n": 2**14, "r": 8, "p": 1}


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT).hex()}"


def verify_password(password: str, stored: str) -> bool:
    salt, expected = stored.split("$")
    actual = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), **_SCRYPT)
    return hmac.compare_digest(actual, bytes.fromhex(expected))


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, user: User) -> str:
    db.query(LoginSession).filter(LoginSession.expires_at < now()).delete()
    token = secrets.token_urlsafe(32)
    expires = now() + timedelta(days=get_settings().session_days)
    db.add(LoginSession(token_hash=_digest(token), user_id=user.id, expires_at=expires))
    db.commit()
    return token


def end_session(db: Session, token: str) -> None:
    db.query(LoginSession).filter_by(token_hash=_digest(token)).delete()
    db.commit()


def optional_user(request: Request, db: Annotated[Session, Depends(get_db)]) -> User | None:
    token = request.cookies.get(COOKIE)
    session = db.get(LoginSession, _digest(token)) if token else None
    if session is None or session.expires_at < now():
        return None
    return db.get(User, session.user_id)


def current_user(user: Annotated[User | None, Depends(optional_user)]) -> User:
    if user is None:
        raise HTTPException(401, "Please sign in.")
    return user


def require_role(*roles: str):
    def check(user: Annotated[User, Depends(current_user)]) -> User:
        if user.role not in roles:
            raise HTTPException(403, "Your account does not have access to this.")
        return user

    return check


CurrentUser = Annotated[User, Depends(current_user)]
Admin = Annotated[User, Depends(require_role("admin"))]
Medic = Annotated[User, Depends(require_role("medical", "admin"))]
Db = Annotated[Session, Depends(get_db)]
