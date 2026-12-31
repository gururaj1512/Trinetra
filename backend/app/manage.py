"""Commands for the person who runs the server.

    python -m app.manage create-user --name "Asha" --email asha@example.org --role medical
    python -m app.manage reset-password --email asha@example.org
    python -m app.manage check-keys
"""

import argparse
import getpass
import sys
import time

import httpx

from . import db
from .config import get_settings
from .permissions import ROLES
from .security import end_all_sessions, hash_password
from .services import accounts, assistant, traffic


def _password() -> str:
    first = getpass.getpass("New password: ")
    if first != getpass.getpass("Repeat it: "):
        raise accounts.AccountError("The two passwords differ")
    accounts.check_password_rules(first)
    return first


def _try(name: str, key: str, url: str, headers: dict[str, str], params: dict | None = None) -> bool:
    if not key:
        print(f"{name}: not set, the feature stays off")
        return True
    try:
        status = httpx.get(url, headers=headers, params=params, timeout=15).status_code
    except httpx.HTTPError as error:
        print(f"{name}: no connection ({type(error).__name__})")
        return False
    print(f"{name}: " + ("works" if status == 200 else f"refused with status {status}, see docs/api-keys.md"))
    return status == 200


def _try_gemini(key: str) -> bool:
    """Ask a real question, because a valid key says nothing about how long an answer takes."""
    if not key:
        print("Gemini: not set, the feature stays off")
        return True
    started = time.monotonic()
    try:
        assistant.generate("Reply with one word.", [{"role": "user", "parts": [{"text": "Say hello in Hindi."}]}], 30)
    except httpx.HTTPStatusError as error:
        print(f"Gemini: refused with status {error.response.status_code}, see docs/api-keys.md")
        return False
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as error:
        print(f"Gemini: no answer ({type(error).__name__})")
        return False
    seconds = time.monotonic() - started
    slow = seconds > assistant.GEMINI_SECONDS
    print(f"Gemini: {'too slow, visitors get the built-in answers' if slow else 'works'} ({seconds:.1f} s)")
    return not slow


def check_keys() -> int:
    """Ask each service with a key once. Neither the key nor the answer is printed."""
    settings = get_settings()
    results = [
        _try_gemini(settings.gemini_api_key),
        _try("TomTom", settings.tomtom_api_key, traffic.URL.format(z=10, x=744, y=437),
             {"TomTom-Api-Key": settings.tomtom_api_key}, traffic.TILE),
    ]
    return 0 if all(results) else 1


def main(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.manage", description="Manage Trinetra")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-user", help="create an account with any role")
    create.add_argument("--name", required=True)
    create.add_argument("--email", required=True)
    create.add_argument("--role", choices=ROLES, default="admin")
    reset = commands.add_parser("reset-password", help="set a new password and sign the person out everywhere")
    reset.add_argument("--email", required=True)
    commands.add_parser("check-keys", help="test the optional API keys in .env")
    options = parser.parse_args(arguments)
    if options.command == "check-keys":
        return check_keys()
    db.init_db()
    try:
        if options.command == "create-user":
            accounts.create(options.name, options.email, _password(), options.role)
        else:
            user = db.row("SELECT id FROM users WHERE email = ?", options.email.strip().lower())
            if user is None:
                raise accounts.AccountError("No account has this email")
            db.update("users", user["id"], password_hash=hash_password(_password()), must_change_password=0,
                      is_active=1)
            end_all_sessions(user["id"])
    except accounts.AccountError as error:
        print(error, file=sys.stderr)
        return 1
    print("Done")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
