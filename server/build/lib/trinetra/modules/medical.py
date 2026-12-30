"""SOS and ambulance requests, dispatch and live tracking."""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from ..db import Ambulance, MedicalRequest, User, now
from ..events import publish
from ..security import CurrentUser, Db, Medic
from .alerts import raise_alert
from .hazards import distance_km

router = APIRouter(tags=["medical"])

ACTIVE = ("pending", "assigned", "en_route", "arrived")
NEXT = {
    "pending": {"cancelled"},
    "assigned": {"en_route", "cancelled"},
    "en_route": {"arrived", "cancelled"},
    "arrived": {"completed", "cancelled"},
}
Status = Literal["pending", "assigned", "en_route", "arrived", "completed", "cancelled"]
# Straight-line distance becomes road distance times 1.4, at 18 km/h through a crowd.
ROAD_FACTOR, CROWD_KMH = 1.4, 18.0
TOLD = {
    "assigned": "An ambulance has been assigned to you",
    "en_route": "Your ambulance is on the way",
    "arrived": "Your ambulance has arrived",
    "completed": "Your ambulance request is complete",
    "cancelled": "Your ambulance request was cancelled",
}


class RequestIn(BaseModel):
    kind: Literal["sos", "injury", "breathing", "heart", "heat", "pregnancy", "other"] = "sos"
    description: str = Field(default="", max_length=1000)
    phone: str = Field(default="", max_length=20)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class StatusIn(BaseModel):
    status: Status


class AssignIn(BaseModel):
    ambulance_id: int


class PositionIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class AmbulanceIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    phone: str = Field(default="", max_length=20)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    active: bool = True


class AmbulanceOut(AmbulanceIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    located_at: datetime | None
    busy: bool = False


class RequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: str
    description: str
    phone: str
    lat: float
    lon: float
    status: Status
    history: list[dict]
    created_at: datetime
    requester: str = ""
    ambulance: AmbulanceOut | None = None
    eta_minutes: int | None = None


def eta_minutes(request: MedicalRequest, ambulance: Ambulance | None) -> int | None:
    if ambulance is None or ambulance.lat is None or request.status not in ("assigned", "en_route"):
        return None
    km = distance_km(ambulance.lat, ambulance.lon, request.lat, request.lon) * ROAD_FACTOR
    return max(1, round(km / CROWD_KMH * 60))


def _out(db: Session, request: MedicalRequest) -> RequestOut:
    out = RequestOut.model_validate(request)
    out.requester = db.get(User, request.user_id).name
    if request.ambulance_id:
        ambulance = db.get(Ambulance, request.ambulance_id)
        out.ambulance = AmbulanceOut.model_validate(ambulance)
        out.eta_minutes = eta_minutes(request, ambulance)
    return out


def _tell(request: MedicalRequest) -> None:
    publish("medical", user_ids={request.user_id}, roles={"medical", "admin"}, request_id=request.id)


def _move(db: Session, request: MedicalRequest, status: str, by: str) -> None:
    request.status = status
    request.history = [*request.history, {"status": status, "at": now().isoformat(), "by": by}]
    db.commit()
    _tell(request)


def _get(db: Session, request_id: int) -> MedicalRequest:
    request = db.get(MedicalRequest, request_id)
    if request is None:
        raise HTTPException(404, "This request does not exist.")
    return request


@router.post("/medical/requests", response_model=RequestOut, status_code=201)
def create_request(body: RequestIn, user: CurrentUser, db: Db):
    active = db.query(MedicalRequest).filter_by(user_id=user.id).filter(MedicalRequest.status.in_(ACTIVE)).first()
    if active:  # pressing SOS twice must not send two ambulances
        return _out(db, active)
    data = body.model_dump()
    data["phone"] = body.phone or user.phone
    request = MedicalRequest(user_id=user.id, history=[], **data)
    db.add(request)
    _move(db, request, "pending", user.name)
    raise_alert(
        db,
        "medical",
        "critical",
        f"{'SOS' if body.kind == 'sos' else 'Ambulance request'} from {user.name}",
        body.description or "No description given.",
        link="/medical",
        audience="medical",
    )
    return _out(db, request)


@router.get("/medical/requests", response_model=list[RequestOut])
def list_requests(user: CurrentUser, db: Db, active: bool = False):
    query = db.query(MedicalRequest)
    if user.role == "pilgrim":
        query = query.filter_by(user_id=user.id)
    if active:
        query = query.filter(MedicalRequest.status.in_(ACTIVE))
    return [_out(db, r) for r in query.order_by(MedicalRequest.id.desc()).limit(100).all()]


@router.post("/medical/requests/{request_id}/cancel", response_model=RequestOut)
def cancel(request_id: int, user: CurrentUser, db: Db):
    request = _get(db, request_id)
    if request.user_id != user.id:
        raise HTTPException(404, "This request does not exist.")
    if request.status not in ACTIVE:
        raise HTTPException(409, "This request is already closed.")
    _move(db, request, "cancelled", user.name)
    return _out(db, request)


@router.post("/medical/requests/{request_id}/assign", response_model=RequestOut)
def assign(request_id: int, body: AssignIn, medic: Medic, db: Db):
    request = _get(db, request_id)
    ambulance = db.get(Ambulance, body.ambulance_id)
    if ambulance is None or not ambulance.active:
        raise HTTPException(404, "This ambulance is not available.")
    if request.status not in ("pending", "assigned"):
        raise HTTPException(409, "This request can no longer be assigned.")
    if any(r.id != request.id for r in _jobs(db, ambulance.id)):
        raise HTTPException(409, f"{ambulance.name} is already on another request.")
    request.ambulance_id = ambulance.id
    _move(db, request, "assigned", medic.name)
    _tell_requester(db, request, f"{ambulance.name}, phone {ambulance.phone or 'not given'}.")
    return _out(db, request)


@router.post("/medical/requests/{request_id}/status", response_model=RequestOut)
def set_status(request_id: int, body: StatusIn, medic: Medic, db: Db):
    request = _get(db, request_id)
    if body.status not in NEXT.get(request.status, set()):
        raise HTTPException(409, f"A request cannot go from {request.status} to {body.status}.")
    _move(db, request, body.status, medic.name)
    _tell_requester(db, request, "")
    return _out(db, request)


def _tell_requester(db: Session, request: MedicalRequest, body: str) -> None:
    raise_alert(db, "medical", "info", TOLD[request.status], body, link="/sos", user_id=request.user_id)


def _jobs(db: Session, ambulance_id: int) -> list[MedicalRequest]:
    query = db.query(MedicalRequest).filter_by(ambulance_id=ambulance_id)
    return query.filter(MedicalRequest.status.in_(ACTIVE)).all()


@router.get("/medical/ambulances", response_model=list[AmbulanceOut])
def list_ambulances(_: Medic, db: Db):
    busy = {r.ambulance_id for r in db.query(MedicalRequest).filter(MedicalRequest.status.in_(ACTIVE)).all()}
    rows = [AmbulanceOut.model_validate(a) for a in db.query(Ambulance).order_by(Ambulance.name).all()]
    for row in rows:
        row.busy = row.id in busy
    return rows


@router.post("/medical/ambulances", response_model=AmbulanceOut, status_code=201)
def add_ambulance(body: AmbulanceIn, _: Medic, db: Db):
    if db.query(Ambulance).filter_by(name=body.name).first():
        raise HTTPException(409, "An ambulance with this name already exists.")
    ambulance = Ambulance(**body.model_dump(), located_at=now() if body.lat is not None else None)
    db.add(ambulance)
    db.commit()
    return ambulance


@router.delete("/medical/ambulances/{ambulance_id}", status_code=204)
def delete_ambulance(ambulance_id: int, _: Medic, db: Db):
    if _jobs(db, ambulance_id):
        raise HTTPException(409, "This ambulance is on a request.")
    db.query(Ambulance).filter_by(id=ambulance_id).delete()
    db.commit()


@router.put("/medical/ambulances/{ambulance_id}/position", response_model=AmbulanceOut)
def move_ambulance(ambulance_id: int, body: PositionIn, _: Medic, db: Db):
    """Sent by the crew's browser while they share their position."""
    ambulance = db.get(Ambulance, ambulance_id)
    if ambulance is None:
        raise HTTPException(404, "This ambulance does not exist.")
    ambulance.lat, ambulance.lon, ambulance.located_at = body.lat, body.lon, now()
    db.commit()
    for request in _jobs(db, ambulance_id):
        _tell(request)
    return ambulance
