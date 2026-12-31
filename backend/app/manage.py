"""Account commands for the person who runs the server.

    python -m app.manage create-user --name "Asha" --email asha@example.org --role medical
    python -m app.manage reset-password --email asha@example.org
"""

import argparse
import getpass
import sys

from . import db
from .permissions import ROLES
from .security import end_all_sessions, hash_password
from .services import accounts


def _password() -> str:
    first = getpass.getpass("New password: ")
    if first != getpass.getpass("Repeat it: "):
        raise accounts.AccountError("The two passwords differ")
    accounts.check_password_rules(first)
    return first


def main(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.manage", description="Manage Trinetra accounts")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-user", help="create an account with any role")
    create.add_argument("--name", required=True)
    create.add_argument("--email", required=True)
    create.add_argument("--role", choices=ROLES, default="admin")
    reset = commands.add_parser("reset-password", help="set a new password and sign the person out everywhere")
    reset.add_argument("--email", required=True)
    options = parser.parse_args(arguments)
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
