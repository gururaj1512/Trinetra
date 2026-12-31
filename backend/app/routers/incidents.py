"""Problems on the ground: anyone reports one, the control room checks and assigns it, volunteers fix it."""

from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import db, media
from ..permissions import allows, roles_with
from ..security import MaybeUser, new_reference, new_token, owns, rate_limit, require
from ..services.alerts import raise_alert, resolve
from ..services.notifications import log, notify
from ..vision.faces import limit_size

router = APIRouter(prefix="/api/incidents", tags=["incidents"])
Kind = Literal["crowding", "blocked_path", "water", "sanitation", "electrical", "unattended_item", "fire_risk",
               "harassment", "other"]
Status = Literal["new", "verified", "in_progress", "resolved", "dismissed"]
TITLES = {
    "crowding": "Dangerous crowding", "blocked_path": "Blocked path", "water": "No drinking water",
    "sanitation": "Toilets or waste", "electrical": "Electrical danger", "unattended_item": "Unattended item",
    "fire_risk": "Fire risk", "harassment": "Harassment", "other": "Other problem",
}
URGENT = {"crowding", "electrical", "unattended_item", "fire_risk", "harassment"}
# What pilgrims may see on the map once staff have checked it. Reports about people stay private.
SHOWN = ("crowding", "blocked_path", "water", "sanitation", "electrical", "fire_risk")
OPEN = ("new", "verified", "in_progress")
Work = Annotated[dict, require("incidents.work")]


@router.post("", status_code=201, dependencies=[rate_limit("incident", 6, 600)])
def report(
    user: MaybeUser,
    kind: Annotated[Kind, Form()],
    description: Annotated[str, Form(min_length=3, max_length=500)],
    lat: Annotated[float, Form(ge=-90, le=90)],
    lon: Annotated[float, Form(ge=-180, le=180)],
    place: Annotated[str | None, Form(max_length=120)] = None,
    phone: Annotated[str | None, Form(max_length=25, pattern=r"^[0-9+()\-\s]*$")] = None,
    photo: Annotated[UploadFile | None, File()] = None,
) -> dict:
    picture = None
    if photo is not None and photo.size:
        # Saving the pixels again drops the location and other details that phones store in photos.
        image = media.decode_image(photo.file.read(media.MAX_IMAGE_BYTES + 1))
        picture = media.save_image(limit_size(image, 1280), "incidents")
    token, token_hash = new_token()
    stamp, reference = db.now(), new_reference("P")
    priority = "urgent" if kind in URGENT else "normal"
    incident_id = db.insert(
        "incidents", reference=reference, token_hash=token_hash, user_id=user["id"] if user else None, kind=kind,
        description=description, place=place or None, lat=lat, lon=lon, photo=picture, phone=phone or None,
        priority=priority, history=[{"status": "new", "at": stamp}], created_at=stamp, updated_at=stamp,
    )
    raise_alert("incident", "warning" if priority == "urgent" else "info", f"Reported: {TITLES[kind]}",
                key=f"incident:{incident_id}", detail=place, link=f"/incidents?id={incident_id}")
    return {"reference": reference, "token": token}


@router.get("/public")
def on_the_map() -> list[dict]:
    """Checked problems that affect where people walk. No description, photo or reporter."""
    marks = ",".join("?" * len(SHOWN))
    found = db.rows("SELECT kind, place, lat, lon, status, updated_at FROM incidents "  # noqa: S608
                    f"WHERE status IN ('verified', 'in_progress') AND kind IN ({marks})", *SHOWN)
    return [item | {"title": TITLES[item["kind"]]} for item in found]


@router.get("/track/{reference}", dependencies=[rate_limit("track", 60, 300)])
def track(reference: str, user: MaybeUser, x_incident_token: Annotated[str | None, Header()] = None) -> dict:
    incident = db.row("SELECT * FROM incidents WHERE reference = ?", reference.strip().upper())
    if not owns(incident, x_incident_token, user):
        raise HTTPException(404, "No report matches this reference and code")
    fields = ("reference", "kind", "description", "place", "lat", "lon", "status", "created_at", "updated_at")
    steps = [{k: step.get(k) for k in ("status", "at")} for step in incident["history"]]
    return {k: incident[k] for k in fields} | {"title": TITLES[incident["kind"]], "history": steps}


_LIST = ("SELECT i.*, u.name AS assignee FROM incidents i LEFT JOIN users u ON u.id = i.assigned_to ")


def _view(incident: dict, user: dict) -> dict:
    del incident["token_hash"], incident["user_id"]
    if not allows(user["role"], "incidents.manage"):
        del incident["phone"]
    return incident | {"title": TITLES[incident["kind"]], "mine": incident["assigned_to"] == user["id"]}


@router.get("")
def list_incidents(user: Work, active: bool = True) -> list[dict]:
    """Managers see all. Others see what is free to take and what is assigned to them."""
    marks = ",".join("?" * len(OPEN))
    where, values = f"i.status {'IN' if active else 'NOT IN'} ({marks})", list(OPEN)
    if not allows(user["role"], "incidents.manage"):
        where += " AND (i.assigned_to = ? OR (i.assigned_to IS NULL AND i.status = 'verified'))"
        values.append(user["id"])
    found = db.rows(f"{_LIST} WHERE {where} ORDER BY i.priority = 'urgent' DESC, i.id DESC LIMIT 200", *values)
    return [_view(item, user) for item in found]


@router.get("/assignees")
def assignees(_: Annotated[dict, require("incidents.manage")]) -> list[dict]:
    roles = roles_with("incidents.work")
    return db.rows(
        "SELECT u.id, u.name, u.role, (SELECT COUNT(*) FROM incidents WHERE assigned_to = u.id "  # noqa: S608
        f"AND status = 'in_progress') AS busy_with FROM users u WHERE u.is_active = 1 AND u.role IN "
        f"({','.join('?' * len(roles))}) ORDER BY u.role = 'volunteer' DESC, busy_with, u.name", *roles)


class Update(BaseModel):
    status: Status | None = None
    assigned_to: int | None = None
    priority: Literal["normal", "urgent"] | None = None
    note: str | None = Field(None, max_length=500)


@router.patch("/{incident_id}")
def update(incident_id: int, body: Update, user: Work) -> dict:
    incident = db.row("SELECT * FROM incidents WHERE id = ?", incident_id)
    manager = allows(user["role"], "incidents.manage")
    changes = body.model_dump(exclude_unset=True, exclude={"note"})
    if incident is None or not (manager or incident["assigned_to"] == user["id"]
                                or (incident["assigned_to"] is None and incident["status"] == "verified")):
        raise HTTPException(404, "Report not found")
    if not manager:
        taking = incident["assigned_to"] is None
        if taking and changes != {"assigned_to": user["id"]}:
            raise HTTPException(403, "Take this task first")
        giving_back = changes == {"assigned_to": None}
        finishing = set(changes) <= {"status"} and changes.get("status") in (None, "resolved")
        if not taking and not giving_back and not finishing:
            raise HTTPException(403, "Only the control room can change this")
    if incident["status"] not in OPEN and changes.get("status") not in OPEN:
        raise HTTPException(409, "This report is closed")
    assignee = changes.get("assigned_to")
    if assignee is not None:
        person = db.row("SELECT * FROM users WHERE id = ? AND is_active = 1", assignee)
        if person is None or not allows(person["role"], "incidents.work"):
            raise HTTPException(422, "This person cannot take tasks")
        changes.setdefault("status", "in_progress")
    elif "assigned_to" in changes and incident["status"] == "in_progress":
        changes.setdefault("status", "verified")
    stamp = db.now()
    status = changes.get("status") or incident["status"]
    changes["status"] = status
    step = {"status": status, "at": stamp, "by": user["name"], "note": body.note}
    db.update("incidents", incident_id, **changes, history=[*incident["history"], step], updated_at=stamp)
    title = TITLES[incident["kind"]]
    if status not in OPEN:
        resolve(f"incident:{incident_id}")
    if status != incident["status"]:
        said = {"verified": "has been checked", "in_progress": "is being handled", "resolved": "has been solved",
                "dismissed": "was closed", "new": "was reopened"}[status]
        notify(incident["user_id"], f"Your report {said}", title, "/account")
    if assignee is not None and assignee not in (user["id"], incident["assigned_to"]):
        notify(assignee, "New task for you", f"{title}{' at ' + incident['place'] if incident['place'] else ''}",
               f"/incidents?id={incident_id}")
    log(user, f"changed a problem report to {status.replace('_', ' ')}", incident["reference"])
    return _view(db.row(f"{_LIST} WHERE i.id = ?", incident_id), user)
