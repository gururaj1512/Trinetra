"""Fill an empty database with invented people and records, to try every role on a development computer.

    python -m app.seed_demo            # makes one password for all demo accounts and prints it
    python -m app.seed_demo --remove   # deletes everything that this command created

Every name, phone number and report here is made up. Do not run it on a server that people use.
"""

import argparse
import random
import secrets
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from . import db
from .routers.incidents import TITLES, URGENT
from .security import new_reference, new_token
from .services import accounts, places
from .services.alerts import raise_alert
from .services.lost_found import add_photo, compare_reports, delete_case_media
from .services.notifications import log, notify
from .vision.models import missing_models

DOMAIN = "demo.example"  # reserved by the internet standards, so it can never be a real address
PEOPLE = [("Meera Demo", "pilgrim"), ("Arjun Demo", "volunteer"), ("Sana Demo", "volunteer"),
          ("Dr Kavya Demo", "medical"), ("Dr Imran Demo", "medical"),
          ("Rohan Demo", "control"), ("Admin Demo", "admin")]
PHONE = "+91 00000 00000"
PHOTOS = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
PROBLEMS = [
    ("water", "The tap at the row of tents is dry since the morning.", "Sector 4, near the tents", 25.4302, 81.8841),
    ("blocked_path", "A fallen barrier blocks half of the walkway.", "Walkway to Sangam Nose", 25.4281, 81.8853),
    ("electrical", "A cable hangs low over the queue.", "Food court, gate 2", 25.4331, 81.8792),
    ("sanitation", "Two toilets are locked and the bins are full.", "Parade Ground, north side", 25.4390, 81.8752),
    ("crowding", "People push from both sides at the narrow steps.", "Steps at Saraswati Ghat", 25.4305, 81.8690),
]


def _ago(**age: float) -> str:
    return (datetime.now(UTC) - timedelta(**age)).isoformat(timespec="seconds")


def _record(prefix: str, created: str, user_id: int | None = None) -> dict:
    return {"reference": new_reference(prefix), "token_hash": new_token()[1], "user_id": user_id,
            "created_at": created, "updated_at": created}


def _accounts(password: str) -> dict[str, dict]:
    users = {}
    for name, role in PEOPLE:
        email = f"{role}{2 if role in users else ''}@{DOMAIN}"
        users[email.split("@")[0]] = accounts.create(name, email, password, role, PHONE)
    db.update("users", users["pilgrim"]["id"], emergency_name="Ravi Demo", emergency_phone=PHONE,
              medical_notes="Allergic to penicillin (invented)")
    return users


def _sos(users: dict) -> None:
    def add(need: str, status: str, minutes: float, details: str, lat: float, lon: float, user_id=None, **more) -> None:
        start = datetime.now(UTC) - timedelta(minutes=minutes)
        order = ["requested", "accepted", "dispatched", "arrived", "completed"]
        history = [{"status": s, "at": (start + timedelta(minutes=3 * i)).isoformat(timespec="seconds")}
                   for i, s in enumerate(order[: order.index(status) + 1])]
        sos_id = db.insert("sos", **_record("S", history[0]["at"], user_id), need=need, name="Demo person", phone=PHONE,
                           details=details, lat=lat, lon=lon, status=status, history=history, **more)
        if status == "requested":
            raise_alert("sos", "critical", f"SOS: {need} help for 1", key=f"sos:{sos_id}", detail=details,
                        link="/medical")

    add("ambulance", "requested", 2, "Older man, chest pain", 25.4290, 81.8862)
    add("medical", "dispatched", 14, "Fainted in the queue", 25.4312, 81.8812, users["pilgrim"]["id"],
        ambulance="Demo ambulance 3", eta_minutes=8)
    for day in range(1, 13):
        for _ in range(random.randint(0, 4)):  # noqa: S311
            add("medical", "completed", day * 1440 + random.randint(0, 600), "Demo record", 25.43, 81.88,  # noqa: S311
                ambulance="Demo ambulance 1", eta_minutes=9)


def _calls(users: dict) -> None:
    for minutes, role, reason, details, status, advice in (
            (190, "volunteer", "illness", "Feels dizzy after hours in the sun", "ended",
             "Sit in the shade. Drink water in small sips. Go to the Sector 4 camp if it is not better in 20 minutes."),
            (75, "pilgrim", "injury", "Twisted ankle on the steps", "ended", "Keep the foot up and do not walk on it."),
            (40, None, "other", "Lost the evening medicine", "missed", None)):
        user = users[role] if role else None
        start = _ago(minutes=minutes)
        answered = status == "ended"
        call_id = db.insert(
            "calls", **_record("V", start, user["id"] if user else None), caller_role=role, reason=reason,
            name="Demo person", phone=PHONE, details=details, place="Sector 4", lat=25.4302, lon=81.8841, status=status,
            answered_by=users["medical"]["id"] if answered else None, doctor="Dr Kavya Demo" if answered else None,
            advice=advice, answered_at=_ago(minutes=minutes - 0.2) if answered else None,
            ended_at=_ago(minutes=minutes - 4 if answered else minutes - 1),
            ended_by="caller" if answered else "nobody")
        if not answered:
            raise_alert("call", "critical", "Nobody answered an emergency video call", key=f"call:{call_id}",
                        detail=details, link="/medical?tab=calls")


def _incidents(users: dict) -> None:
    statuses = ["new", "verified", "in_progress", "in_progress", "new"]
    for (kind, text, place, lat, lon), status in zip(PROBLEMS, statuses, strict=True):
        created = _ago(minutes=random.randint(10, 240))  # noqa: S311
        assigned = users["volunteer"]["id"] if status == "in_progress" else None
        steps = ["new", "verified", "in_progress"][: ["new", "verified", "in_progress"].index(status) + 1]
        incident_id = db.insert(
            "incidents", **_record("P", created, users["pilgrim"]["id"] if kind == "water" else None), kind=kind,
            description=text, place=place, lat=lat, lon=lon, status=status, assigned_to=assigned,
            priority="urgent" if kind in URGENT else "normal",
            history=[{"status": s, "at": created, "by": None if s == "new" else "Rohan Demo"} for s in steps])
        if status == "new":
            raise_alert("incident", "warning", f"Reported: {TITLES[kind]}", key=f"incident:{incident_id}",
                        detail=place, link=f"/incidents?id={incident_id}")
    for day in range(1, 13):
        for _ in range(random.randint(1, 6)):  # noqa: S311
            created = _ago(days=day)
            db.insert("incidents", **_record("P", created), kind="sanitation", description="Demo record", lat=25.43,
                      lon=81.88, status="resolved", history=[{"status": "new", "at": created}])
    notify(users["volunteer"]["id"], "New task for you", "Electrical danger at Food court, gate 2", "/incidents")
    notify(users["pilgrim"]["id"], "Demo ambulance 3 is on the way, about 8 minutes", "SOS", "/sos")


def _cases(users: dict) -> None:
    # People from a stock photo of a crowd, see tests/fixtures/SOURCES.md. The reports are not about them.
    # The number is the face in the photo, 0 for the largest one.
    reports = [
        ("missing", "Test person A (Demo)", 40, "Sangam Nose", "Blue checked shirt", "crowd_person_a.jpg", 0,
         users["pilgrim"]["id"]),
        ("found", None, None, "Medical camp, Sector 4", "Checked shirt", "crowd_people.jpg", 3, None),
        ("missing", "Test person B (Demo)", 45, "Prayagraj Junction", "Navy polo shirt", "crowd_person_b.jpg", 0, None),
    ]
    for kind, name, age, place, clothing, photo, face, user_id in reports:
        if missing_models() or not (PHOTOS / photo).exists():
            print("Reports with photos were skipped, because the photos or the models are not here.")
            break
        case_id = db.insert("cases", **_record(kind[0].upper(), _ago(hours=random.randint(1, 5)), user_id),  # noqa: S311
                            kind=kind, name=name, age=age, place=place, clothing=clothing, contact_name="Demo contact",
                            contact_phone=PHONE, lat=25.4266, lon=81.8876)
        add_photo(case_id, (PHOTOS / photo).read_bytes(), face)
        compare_reports(case_id)
    for day in range(1, 13):
        for _ in range(random.randint(0, 5)):  # noqa: S311
            created = _ago(days=day)
            db.insert("cases", **_record("M", created) | {"updated_at": created}, kind="missing", name="Demo record",
                      status="reunited", closed_at=_ago(days=day, hours=-random.randint(1, 6)))  # noqa: S311


def seed(password: str) -> None:
    places.seed_zones()
    users = _accounts(password)
    for name, lat, lon, beds, free in (("Sector 4 camp (demo)", 25.4320, 81.8800, 40, 13),
                                       ("Parade Ground camp (demo)", 25.4384, 81.8740, 60, 41)):
        db.insert("camps", name=name, lat=lat, lon=lon, phone=PHONE, beds=beds, beds_free=free)
    _sos(users)
    _calls(users)
    _incidents(users)
    _cases(users)
    db.insert("announcements", title="Gate 3 is closed until 6 PM (demo)", severity="warning", author="Rohan Demo",
              body="Use gate 2 near the food court.", audience="everyone", created_at=_ago(minutes=25),
              expires_at=_ago(days=-1))
    family = db.insert("families", code=new_reference("FAM"), name="Demo family", created_at=_ago(hours=3))
    for name, lat, lon, user_id in (("Meera Demo", 25.4268, 81.8872, users["pilgrim"]["id"]),
                                    ("Ravi Demo", 25.4274, 81.8861, None), ("Dadi Demo", 25.4334, 81.8809, None)):
        db.insert("members", family_id=family, name=name, phone=PHONE, token_hash=new_token()[1], user_id=user_id,
                  lat=lat, lon=lon, accuracy_m=12, located_at=_ago(minutes=1), joined_at=_ago(hours=3))
    log(users["admin"], "filled the database with demo records")


def remove() -> None:
    ids = [u["id"] for u in db.rows("SELECT id FROM users WHERE email LIKE ?", f"%@{DOMAIN}")]
    for case in db.rows("SELECT id FROM cases WHERE name LIKE '%Demo%' OR contact_name = 'Demo contact'"):
        delete_case_media(case["id"])
        db.execute("DELETE FROM cases WHERE id = ?", case["id"])
    for table in ("sos", "camps", "calls"):
        db.execute(f"DELETE FROM {table} WHERE phone = ?", PHONE)  # noqa: S608
    db.execute("DELETE FROM families WHERE name = 'Demo family'")
    db.execute("DELETE FROM announcements WHERE author LIKE '% Demo'")
    texts = [text for _, text, *_ in PROBLEMS] + ["Demo record"]
    db.execute(f"DELETE FROM incidents WHERE description IN ({','.join('?' * len(texts))})", *texts)  # noqa: S608
    db.execute("DELETE FROM alerts WHERE (kind = 'sos' AND CAST(substr(dedupe_key, 5) AS INTEGER) NOT IN "
               "(SELECT id FROM sos)) OR (kind = 'incident' AND CAST(substr(dedupe_key, 10) AS INTEGER) NOT IN "
               "(SELECT id FROM incidents)) OR (kind = 'call' AND CAST(substr(dedupe_key, 6) AS INTEGER) NOT IN "
               "(SELECT id FROM calls)) OR title LIKE '%Demo%'")
    for user_id in ids:
        db.execute("DELETE FROM users WHERE id = ?", user_id)


def main(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.seed_demo", description="Invented records for development")
    parser.add_argument("--password", default="", help="password for the demo accounts, at least 8 characters")
    parser.add_argument("--remove", action="store_true", help="delete the demo records again")
    options = parser.parse_args(arguments)
    db.init_db()
    if options.remove:
        remove()
        print("Demo records removed")
        return 0
    if db.row("SELECT 1 FROM users WHERE email LIKE ?", f"%@{DOMAIN}"):
        print("Demo records are already here. Remove them first: python -m app.seed_demo --remove", file=sys.stderr)
        return 1
    password = options.password or secrets.token_urlsafe(9)
    seed(password)
    print(f"Password for every demo account: {password}")
    for role in ("pilgrim", "volunteer", "medical", "control", "admin"):
        print(f"  {role}@{DOMAIN}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
