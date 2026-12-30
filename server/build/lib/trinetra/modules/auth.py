"""Accounts and roles. New accounts are always pilgrims; only an admin can change a role."""

import time
from collections import defaultdict, deque
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from ..config import get_settings
from ..db import User
from ..security import (
    COOKIE,
    Admin,
    CurrentUser,
    Db,
    end_session,
    hash_password,
    start_session,
    verify_password,
)

router = APIRouter(tags=["accounts"])
Role = Literal["pilgrim", "admin", "medical"]
_DUMMY_HASH = hash_password("no such account")
_attempts: dict[str, deque] = defaultdict(deque)


class Login(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    password: str = Field(min_length=8, max_length=200)


class Register(Login):
    name: str = Field(min_length=1, max_length=80)
    phone: str = Field(default="", max_length=20, pattern=r"^[0-9+ -]*$")


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: str
    phone: str
    role: Role


class RoleChange(BaseModel):
    role: Role


def _limit_attempts(key: str, limit: int = 10, window: int = 300) -> None:
    recent = _attempts[key]
    while recent and recent[0] < time.monotonic() - window:
        recent.popleft()
    if len(recent) >= limit:
        raise HTTPException(429, "Too many attempts. Please wait a few minutes.")
    recent.append(time.monotonic())


def _sign_in(response: Response, db: Db, user: User) -> None:
    settings = get_settings()
    response.set_cookie(
        COOKIE,
        start_session(db, user),
        max_age=settings.session_days * 86400,
        httponly=True,
        samesite="strict",
        secure=settings.secure_cookies,
    )


@router.post("/auth/register", response_model=UserOut, status_code=201)
def register(body: Register, response: Response, db: Db):
    email = body.email.lower()
    if db.query(User).filter_by(email=email).first():
        raise HTTPException(409, "An account with this email already exists.")
    user = User(email=email, name=body.name.strip(), phone=body.phone, password_hash=hash_password(body.password))
    db.add(user)
    db.commit()
    _sign_in(response, db, user)
    return user


@router.post("/auth/login", response_model=UserOut)
def login(body: Login, request: Request, response: Response, db: Db):
    email = body.email.lower()
    _limit_attempts(f"{request.client.host if request.client else ''}|{email}")
    user = db.query(User).filter_by(email=email).first()
    # Hash even for unknown emails so response time does not reveal which accounts exist.
    if not verify_password(body.password, user.password_hash if user else _DUMMY_HASH) or user is None:
        raise HTTPException(401, "The email or password is wrong.")
    _sign_in(response, db, user)
    return user


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Db):
    if token := request.cookies.get(COOKIE):
        end_session(db, token)
    response.delete_cookie(COOKIE)


@router.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@router.get("/users", response_model=list[UserOut])
def list_users(_: Admin, db: Db):
    return db.query(User).order_by(User.role, User.name).limit(500).all()


@router.patch("/users/{user_id}", response_model=UserOut)
def change_role(user_id: int, body: RoleChange, admin: Admin, db: Db):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "This account does not exist.")
    if user.id == admin.id:
        raise HTTPException(400, "You cannot change your own role.")
    user.role = body.role
    db.commit()
    return user
