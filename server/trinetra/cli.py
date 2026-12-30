"""Command line tools.

python -m trinetra.cli create-user EMAIL NAME ROLE   (asks for the password)
python -m trinetra.cli demo                          (adds made-up people and zones for a local try-out)
"""

import argparse
import getpass
import os

from .config import get_settings
from .db import Ambulance, Base, SessionLocal, User, Zone, engine, now
from .security import hash_password


def create_user(email: str, name: str, role: str, password: str) -> None:
    if len(password) < 8:
        raise SystemExit("The password needs at least 8 characters.")
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=email.lower()).first() or User(email=email.lower())
        user.name, user.role, user.password_hash = name, role, hash_password(password)
        db.add(user)
        db.commit()
    print(f"{role} account ready: {email}")


def demo() -> None:
    """Accounts, zones and ambulances that are clearly invented. Never run this on a public server."""
    password = os.environ.get("TRINETRA_DEMO_PASSWORD") or getpass.getpass("Password for the demo accounts: ")
    for role in ("admin", "medical", "pilgrim"):
        create_user(f"{role}@demo.example", f"Demo {role}", role, password)
    settings = get_settings()
    lat, lon = settings.event_lat, settings.event_lon
    with SessionLocal() as db:
        if not db.query(Zone).first():
            spots = (("A", 0.002, -0.004, 400), ("B", 0.006, -0.012, 250), ("C", -0.004, -0.018, None))
            for n, dy, dx, area in spots:
                db.add(Zone(name=f"Demo zone {n}", lat=lat + dy, lon=lon + dx, visible_area_m2=area))
        if not db.query(Ambulance).first():
            db.add_all(
                Ambulance(name=f"Demo ambulance {n}", lat=lat + dy, lon=lon + dx, located_at=now())
                for n, dy, dx in ((1, 0.01, -0.02), (2, -0.006, -0.03))
            )
        db.commit()
    print("Demo zones and ambulances ready.")


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m trinetra.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("create-user", help="add an account or reset its password and role")
    new.add_argument("email")
    new.add_argument("name")
    new.add_argument("role", choices=("pilgrim", "admin", "medical"))
    commands.add_parser("demo", help="add made-up data for a local try-out")
    args = parser.parse_args()
    Base.metadata.create_all(engine)
    if args.command == "demo":
        demo()
    else:
        password = os.environ.get("TRINETRA_PASSWORD") or getpass.getpass("Password: ")
        create_user(args.email, args.name, args.role, password)


if __name__ == "__main__":
    main()
