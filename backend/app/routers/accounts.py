"""Sign-in, registration, the person's own profile, their records and notifications."""

from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from .. import db
from ..config import get_settings
from ..permissions import STAFF
from ..security import (
    MaybeUser,
    SessionCookie,
    SignedIn,
    check_rate,
    end_all_sessions,
    end_session,
    hash_password,
    hash_token,
    password_matches,
    rate_limit,
    start_session,
)
from ..services import accounts
from ..services.lost_found import delete_case_media
from ..services.notifications import log

router = APIRouter(prefix="/api", tags=["accounts"])
Name = Annotated[str, Field(min_length=1, max_length=120)]
Phone = Annotated[str | None, Field(max_length=25, pattern=r"^[0-9+()\-\s]*$")]
Password = Annotated[str, Field(max_length=200)]


class Login(BaseModel):
    email: str = Field(max_length=200)
    password: Password


@router.get("/session")
def session(user: MaybeUser) -> dict:
    return {"user": accounts.view(user) if user else None}


@router.post("/session", dependencies=[rate_limit("login", 20, 300)])
def sign_in(body: Login, response: Response) -> dict:
    email = body.email.strip().lower()
    check_rate(f"login:{email}", 8, 300)  # also slows guessing from many addresses
    user = db.row("SELECT * FROM users WHERE email = ?", email)
    if not password_matches(body.password, user["password_hash"] if user else None):
        raise HTTPException(401, "Wrong email or password")
    if not user["is_active"]:
        raise HTTPException(403, "This account is turned off. Ask an administrator.")
    start_session(user["id"], response)
    db.update("users", user["id"], last_login_at=db.now())
    if user["role"] in STAFF:
        log(user, "signed in")
    return {"user": accounts.view(user)}


@router.delete("/session")
def sign_out(response: Response, token: SessionCookie = None) -> dict:
    end_session(token, response)
    return {"user": None}


class Register(BaseModel):
    name: Name
    email: str = Field(max_length=200)
    password: Password
    phone: Phone = None


@router.post("/account", status_code=201, dependencies=[rate_limit("register", 5, 600)])
def register(body: Register, response: Response) -> dict:
    """Anyone can register as a pilgrim. Only an admin can give another role."""
    if not get_settings().allow_registration:
        raise HTTPException(403, "Registration is closed")
    try:
        user = accounts.create(body.name, body.email, body.password, phone=body.phone or None)
    except accounts.AccountError as error:
        raise HTTPException(422, str(error)) from error
    start_session(user["id"], response)
    return {"user": accounts.view(user)}


class Profile(BaseModel):
    name: Name
    phone: Phone = None
    emergency_name: str | None = Field(None, max_length=120)
    emergency_phone: Phone = None
    medical_notes: str | None = Field(None, max_length=500)


@router.put("/account")
def update_profile(body: Profile, user: SignedIn) -> dict:
    db.update("users", user["id"], **{k: v or None for k, v in body.model_dump().items()})
    return {"user": accounts.view(db.row("SELECT * FROM users WHERE id = ?", user["id"]))}


class NewPassword(BaseModel):
    current: Password
    new: Password


@router.put("/account/password", dependencies=[rate_limit("password", 10, 600)])
def change_password(body: NewPassword, user: SignedIn, token: SessionCookie = None) -> dict:
    if not password_matches(body.current, user["password_hash"]):
        raise HTTPException(403, "The current password is wrong")
    try:
        accounts.check_password_rules(body.new)
    except accounts.AccountError as error:
        raise HTTPException(422, str(error)) from error
    if body.new == body.current:
        raise HTTPException(422, "Choose a different password")
    db.update("users", user["id"], password_hash=hash_password(body.new), must_change_password=0)
    end_all_sessions(user["id"], keep=token)
    return {"user": accounts.view(db.row("SELECT * FROM users WHERE id = ?", user["id"]))}


class Confirm(BaseModel):
    password: Password


@router.post("/account/delete", status_code=204, dependencies=[rate_limit("password", 10, 600)])
def delete_account(body: Confirm, user: SignedIn, response: Response) -> None:
    """Removes the account with the person's reports and photos. SOS records stay, without the account link."""
    if not password_matches(body.password, user["password_hash"]):
        raise HTTPException(403, "The password is wrong")
    if user["role"] == "admin" and db.row(
        "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1")["n"] <= 1:
        raise HTTPException(409, "The last administrator cannot be deleted")
    for case in db.rows("SELECT id FROM cases WHERE user_id = ?", user["id"]):
        delete_case_media(case["id"])
        db.execute("DELETE FROM cases WHERE id = ?", case["id"])
    db.execute("DELETE FROM members WHERE user_id = ?", user["id"])
    db.execute("DELETE FROM families WHERE id NOT IN (SELECT family_id FROM members)")
    db.execute("UPDATE incidents SET phone = NULL WHERE user_id = ?", user["id"])
    db.execute("DELETE FROM users WHERE id = ?", user["id"])
    response.delete_cookie("trinetra_session")


@router.get("/me")
def my_space(user: SignedIn) -> dict:
    """Everything the person has open, for their home page."""
    return {
        "cases": db.rows(
            "SELECT reference, kind, status, name, place, created_at, "
            "(SELECT COUNT(*) FROM sightings WHERE case_id = c.id AND status = 'confirmed') AS confirmed, "
            "(SELECT COUNT(*) FROM sightings WHERE case_id = c.id AND status = 'pending') AS being_reviewed "
            "FROM cases c WHERE user_id = ? AND status != 'draft' ORDER BY id DESC LIMIT 20", user["id"]),
        "sos": db.rows(
            "SELECT reference, need, status, ambulance, eta_minutes, created_at, updated_at FROM sos "
            "WHERE user_id = ? ORDER BY id DESC LIMIT 20", user["id"]),
        "calls": db.rows(
            "SELECT reference, reason, status, doctor, advice, sos_reference, created_at FROM calls "
            "WHERE user_id = ? ORDER BY id DESC LIMIT 20", user["id"]),
        "incidents": db.rows(
            "SELECT reference, kind, place, status, created_at FROM incidents "
            "WHERE user_id = ? ORDER BY id DESC LIMIT 20", user["id"]),
        "family": db.row(
            "SELECT f.name, f.code, (SELECT COUNT(*) FROM members WHERE family_id = f.id) AS members "
            "FROM members m JOIN families f ON f.id = m.family_id WHERE m.user_id = ? ORDER BY m.id DESC", user["id"]),
    }


class Claim(BaseModel):
    kind: Literal["case", "sos", "call", "incident", "family"]
    token: str = Field(min_length=1, max_length=100)


@router.post("/me/claim", dependencies=[rate_limit("claim", 10, 60)])
def claim(body: Annotated[list[Claim], Field(max_length=30)], user: SignedIn) -> dict:
    """Add records made before signing in, using the private codes kept on the device."""
    tables = {"case": "cases", "sos": "sos", "call": "calls", "incident": "incidents", "family": "members"}
    added = sum(db.execute(
        f"UPDATE {tables[item.kind]} SET user_id = ? WHERE token_hash = ? AND user_id IS NULL",  # noqa: S608
        user["id"], hash_token(item.token)).rowcount for item in body)
    return {"added": added}


@router.get("/notifications")
def notifications(user: SignedIn) -> dict:
    items = db.rows("SELECT id, title, body, link, read_at, created_at FROM notifications "
                    "WHERE user_id = ? ORDER BY id DESC LIMIT 50", user["id"])
    return {"unread": sum(item["read_at"] is None for item in items), "items": items}


@router.post("/notifications/read", status_code=204)
def mark_read(user: SignedIn) -> None:
    db.execute("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL",
               db.now(), user["id"])
