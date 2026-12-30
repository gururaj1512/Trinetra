"""SOS requests, ambulance dispatch and medical camps."""

from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..security import Medical, new_reference, new_token, rate_limit, token_matches
from ..services.alerts import raise_alert, resolve

router = APIRouter(prefix="/api", tags=["medical"])
Status = Literal["requested", "accepted", "dispatched", "arrived", "completed", "cancelled"]
NEXT = {
    "requested": {"accepted", "dispatched", "cancelled"}, "accepted": {"dispatched", "cancelled"},
    "dispatched": {"arrived", "cancelled"}, "arrived": {"completed"}, "completed": set(), "cancelled": set(),
}
Lat = Annotated[float, Field(ge=-90, le=90)]
Lon = Annotated[float, Field(ge=-180, le=180)]


class SosIn(BaseModel):
    need: Literal["medical", "ambulance", "crowd", "fire", "security"]
    phone: str = Field(min_length=5, max_length=25, pattern=r"^[0-9+()\-\s]+$")
    name: str | None = Field(None, max_length=120)
    details: str | None = Field(None, max_length=500)
    people: int = Field(1, ge=1, le=1000)
    lat: Lat
    lon: Lon


def _public(sos: dict) -> dict:
    return {k: v for k, v in sos.items() if k not in ("token_hash", "id")}


def _own(reference: str, token: str | None) -> dict:
    sos = db.row("SELECT * FROM sos WHERE reference = ?", reference.upper())
    if sos is None or not token_matches(token, sos["token_hash"]):
        raise HTTPException(404, "Request not found")
    return sos


def _move(sos: dict, status: str, **values) -> None:
    stamp = db.now()
    history = sos["history"]
    if status != sos["status"]:
        history = [*history, {"status": status, "at": stamp}]
    db.update("sos", sos["id"], status=status, history=history, updated_at=stamp, **values)
    if status in ("completed", "cancelled"):
        resolve(f"sos:{sos['id']}")


@router.post("/sos", status_code=201, dependencies=[rate_limit("sos", 6, 300)])
def create_sos(body: SosIn) -> dict:
    token, token_hash = new_token()
    stamp, reference = db.now(), new_reference("S")
    sos_id = db.insert(
        "sos", reference=reference, token_hash=token_hash, **body.model_dump(),
        history=[{"status": "requested", "at": stamp}], created_at=stamp, updated_at=stamp,
    )
    raise_alert(
        "sos", "critical", f"SOS: {body.need} help for {body.people}", key=f"sos:{sos_id}",
        detail=body.details, link="/medical",
    )
    return {"reference": reference, "token": token}


SosToken = Annotated[str | None, Header(alias="X-Sos-Token")]


@router.get("/sos/{reference}")
def track_sos(reference: str, x_sos_token: SosToken = None) -> dict:
    return _public(_own(reference, x_sos_token))


@router.delete("/sos/{reference}")
def cancel_sos(reference: str, x_sos_token: SosToken = None) -> dict:
    sos = _own(reference, x_sos_token)
    if "cancelled" not in NEXT[sos["status"]]:
        raise HTTPException(409, "Help has already reached you or this request is closed")
    _move(sos, "cancelled")
    return _public(_own(reference, x_sos_token))


@router.get("/medical/sos", dependencies=[Medical])
def list_sos(active: bool = True) -> list[dict]:
    closed = "('completed', 'cancelled')"
    found = db.rows(
        f"SELECT * FROM sos WHERE status {'NOT IN' if active else 'IN'} {closed} "  # noqa: S608
        f"ORDER BY id {'ASC' if active else 'DESC'} LIMIT 200"
    )
    return [{k: v for k, v in s.items() if k != "token_hash"} for s in found]


class SosUpdate(BaseModel):
    status: Status | None = None
    ambulance: str | None = Field(None, max_length=60)
    eta_minutes: int | None = Field(None, ge=0, le=600)


@router.patch("/medical/sos/{sos_id}", dependencies=[Medical])
def update_sos(sos_id: int, body: SosUpdate) -> dict:
    sos = db.row("SELECT * FROM sos WHERE id = ?", sos_id)
    if sos is None:
        raise HTTPException(404, "Request not found")
    status = body.status or sos["status"]
    if status != sos["status"] and status not in NEXT[sos["status"]]:
        raise HTTPException(409, f"A request that is {sos['status']} cannot become {status}")
    if status == "dispatched" and not (body.ambulance or sos["ambulance"]):
        raise HTTPException(422, "Enter which ambulance is going")
    _move(sos, status, **body.model_dump(exclude_unset=True, exclude={"status"}))
    updated = db.row("SELECT * FROM sos WHERE id = ?", sos_id)
    del updated["token_hash"]
    return updated


@router.get("/medical/summary", dependencies=[Medical])
def summary() -> dict:
    counts = {r["status"]: r["n"] for r in db.rows("SELECT status, COUNT(*) AS n FROM sos GROUP BY status")}
    # Minutes from request to dispatch, taken from the recorded history.
    waits = db.row(
        "SELECT AVG((julianday(json_extract(h.value, '$.at')) - julianday(s.created_at)) * 1440) AS minutes "
        "FROM sos s, json_each(s.history) h WHERE json_extract(h.value, '$.status') = 'dispatched'"
    )["minutes"]
    beds = db.row("SELECT COALESCE(SUM(beds), 0) AS total, COALESCE(SUM(beds_free), 0) AS free "
                  "FROM camps WHERE is_open = 1")
    return {"counts": counts, "average_dispatch_minutes": round(waits, 1) if waits is not None else None,
            "beds": beds}


class Camp(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    lat: Lat
    lon: Lon
    phone: str | None = Field(None, max_length=25)
    beds: int = Field(0, ge=0, le=10000)
    beds_free: int = Field(0, ge=0, le=10000)
    is_open: bool = True


def _camp_values(body: Camp) -> dict:
    if body.beds_free > body.beds:
        raise HTTPException(422, "Free beds cannot exceed total beds")
    return body.model_dump()


@router.get("/camps")
def camps() -> list[dict]:
    return db.rows("SELECT * FROM camps ORDER BY is_open DESC, name")


@router.post("/camps", status_code=201, dependencies=[Medical])
def create_camp(body: Camp) -> dict:
    return db.row("SELECT * FROM camps WHERE id = ?", db.insert("camps", **_camp_values(body)))


@router.put("/camps/{camp_id}", dependencies=[Medical])
def update_camp(camp_id: int, body: Camp) -> dict:
    db.update("camps", camp_id, **_camp_values(body))
    camp = db.row("SELECT * FROM camps WHERE id = ?", camp_id)
    if camp is None:
        raise HTTPException(404, "Camp not found")
    return camp


@router.delete("/camps/{camp_id}", status_code=204, dependencies=[Medical])
def delete_camp(camp_id: int) -> None:
    db.execute("DELETE FROM camps WHERE id = ?", camp_id)
