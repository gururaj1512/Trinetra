"""Accounts: creating them, the first admin, and what the website may show about one."""

import re
import secrets

from .. import db
from ..config import get_settings
from ..permissions import Role
from ..security import hash_password, permissions_of
from . import calls

MIN_PASSWORD = 8
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class AccountError(ValueError):
    """The account cannot be created or changed as asked."""


def check_password_rules(password: str) -> None:
    if len(password) < MIN_PASSWORD:
        raise AccountError(f"Use a password of at least {MIN_PASSWORD} characters")


def create(name: str, email: str, password: str, role: Role = "pilgrim", phone: str | None = None,
           must_change_password: bool = False) -> dict:
    email = email.strip().lower()
    if not EMAIL.match(email):
        raise AccountError("Enter a valid email address")
    check_password_rules(password)
    if db.row("SELECT 1 FROM users WHERE email = ?", email):
        raise AccountError("An account with this email already exists")
    user_id = db.insert(
        "users", name=name.strip(), email=email, phone=phone, password_hash=hash_password(password), role=role,
        must_change_password=int(must_change_password), created_at=db.now(),
    )
    return db.row("SELECT * FROM users WHERE id = ?", user_id)


def ensure_admin() -> bool:
    """Create the first admin from the settings. Returns whether an active admin exists."""
    if db.row("SELECT 1 FROM users WHERE role = 'admin' AND is_active = 1"):
        return True
    settings = get_settings()
    if not settings.admin_password:
        return False
    create("Administrator", settings.admin_email, settings.admin_password, "admin")
    return True


def temporary_password() -> str:
    return secrets.token_urlsafe(9)


def view(user: dict) -> dict:
    """What a person sees about their own account."""
    fields = ("id", "name", "email", "phone", "role", "emergency_name", "emergency_phone", "medical_notes",
              "created_at")
    return {k: user[k] for k in fields} | {
        "must_change_password": bool(user["must_change_password"]), "permissions": permissions_of(user),
        "on_duty": calls.is_on_duty(user),
    }
