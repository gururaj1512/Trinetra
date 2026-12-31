"""Emergency video calls: start, ring, pick up, connect, end, and the advice afterwards."""

import asyncio
import json
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException, WebSocket
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from .. import db
from ..permissions import allows
from ..security import MaybeUser, limit_phone, new_reference, new_token, owns, rate_limit, require, token_matches
from ..services import calls
from ..services.alerts import resolve
from ..services.notifications import log, notify
from .medical import Lat, Lon, move_sos, open_sos

router = APIRouter(prefix="/api/calls", tags=["calls"])
Doctor = Annotated[dict, require("calls.answer")]
CallToken = Annotated[str | None, Header(alias="X-Call-Token")]
MAX_MESSAGES, MAX_MESSAGE_CHARS = 1000, 64_000


class CallIn(BaseModel):
    reason: Literal["injury", "breathing", "unconscious", "illness", "child", "other"]
    phone: str = Field(min_length=5, max_length=25, pattern=r"^[0-9+()\-\s]+$")
    name: str | None = Field(None, max_length=120)
    details: str | None = Field(None, max_length=500)
    place: str | None = Field(None, max_length=200)
    lat: Lat | None = None
    lon: Lon | None = None


def _find(reference: str) -> dict:
    call = db.row("SELECT * FROM calls WHERE reference = ?", reference.upper())
    if call is None:
        raise HTTPException(404, "Call not found")
    return call


def _side(call: dict | None, token: str | None, user: dict | None) -> str | None:
    if call is None:
        return None
    if user and call["answered_by"] == user["id"] and not token_matches(token, call["token_hash"]):
        return "doctor"
    return "caller" if owns(call, token, user) else None


def _mine(reference: str, token: str | None, user: dict | None) -> tuple[dict, str]:
    call = _find(reference)
    side = _side(call, token, user)
    if side is None:
        raise HTTPException(404, "Call not found")
    return call, side


@router.get("/duty")
def duty() -> dict:
    return calls.duty()


class Duty(BaseModel):
    on_duty: bool


@router.put("/duty")
def set_duty(body: Duty, user: Doctor) -> dict:
    db.update("users", user["id"], on_duty=int(body.on_duty))
    log(user, "started taking video calls" if body.on_duty else "stopped taking video calls")
    calls.announce()
    return {"on_duty": body.on_duty}


@router.post("", status_code=201, dependencies=[rate_limit("call", 60, 300)])
def start_call(body: CallIn, user: MaybeUser) -> dict:
    limit_phone("call", body.phone, 6, 300)
    if not calls.duty()["on_duty"]:
        raise HTTPException(409, "Nobody from the medical team is on duty right now. Call 108, or send an SOS request.")
    if user:
        for old in db.rows("SELECT * FROM calls WHERE user_id = ? AND status = 'ringing'", user["id"]):
            calls.finish(old, "cancelled", "caller")
    token, token_hash = new_token()
    stamp, reference = db.now(), new_reference("V")
    db.insert("calls", reference=reference, token_hash=token_hash, user_id=user["id"] if user else None,
              caller_role=user["role"] if user else None, **body.model_dump(), status="ringing",
              created_at=stamp, updated_at=stamp)
    calls.announce()
    return {"reference": reference, "token": token}


@router.get("", dependencies=[require("sos.view")])
def list_calls() -> dict:
    found = db.rows("SELECT * FROM calls ORDER BY id DESC LIMIT 100")
    figures = db.row(
        "SELECT COUNT(*) AS answered, AVG((julianday(answered_at) - julianday(created_at)) * 86400) AS wait "
        "FROM calls WHERE answered_at IS NOT NULL")
    to_call_back = db.row("SELECT COUNT(*) AS n FROM calls WHERE status = 'missed' AND called_back_by IS NULL")["n"]
    return {"calls": [calls.staff_view(c) for c in found], **calls.duty(), "answered": figures["answered"],
            "to_call_back": to_call_back,
            "average_wait_seconds": round(figures["wait"]) if figures["wait"] is not None else None}


@router.get("/{reference}")
def get_call(reference: str, user: MaybeUser, x_call_token: CallToken = None) -> dict:
    call, side = _mine(reference, x_call_token, user)
    return calls.staff_view(call) if side == "doctor" else calls.caller_view(call)


@router.get("/{reference}/ice")
def ice(reference: str, user: MaybeUser, x_call_token: CallToken = None) -> list[dict]:
    call, _ = _mine(reference, x_call_token, user)
    if call["status"] not in ("ringing", "active"):
        raise HTTPException(409, "This call is over")
    return calls.ice_servers(call["reference"])


@router.post("/{reference}/answer")
def answer(reference: str, user: Doctor) -> dict:
    call = calls.answer(_find(reference), user)
    log(user, "answered a video call", call["reference"])
    return calls.staff_view(call)


@router.post("/{reference}/end", status_code=204)
def end(reference: str, user: MaybeUser, x_call_token: CallToken = None) -> None:
    call, side = _mine(reference, x_call_token, user)
    if call["status"] == "ringing":
        calls.finish(call, "cancelled", side)
        call = _find(reference)  # someone may have picked up in the same moment
    if call["status"] == "active":
        calls.finish(call, "ended", side)


class CallUpdate(BaseModel):
    advice: str | None = Field(None, max_length=1000)
    called_back: Literal[True] | None = None


@router.patch("/{reference}")
def update_call(reference: str, body: CallUpdate, user: Doctor) -> dict:
    call = _find(reference)
    if body.advice is not None:
        if call["answered_by"] != user["id"]:
            raise HTTPException(403, "Only the person who took the call can write the advice")
        db.update("calls", call["id"], advice=body.advice.strip() or None, updated_at=db.now())
        if body.advice.strip() and body.advice.strip() != call["advice"]:
            notify(call["user_id"], f"Advice from {call['doctor']}", body.advice.strip(), "/account")
        calls.tell(call["id"])
    if body.called_back:
        if call["status"] != "missed":
            raise HTTPException(409, "Only a missed call can be marked as called back")
        db.update("calls", call["id"], called_back_by=user["name"], updated_at=db.now())
        resolve(f"call:{call['id']}")
        log(user, "called back after a missed video call", call["reference"])
    return calls.staff_view(_find(reference))


class Position(BaseModel):
    lat: Lat | None = None
    lon: Lon | None = None


@router.post("/{reference}/sos", status_code=201)
def send_ambulance(reference: str, body: Position, user: MaybeUser, x_call_token: CallToken = None) -> dict:
    """Turn the call into an SOS request. The caller follows it with the same private code."""
    call, side = _mine(reference, x_call_token, user)
    if call["sos_reference"]:
        return {"reference": call["sos_reference"]}
    lat, lon = (body.lat, body.lon) if body.lat is not None and body.lon is not None else (call["lat"], call["lon"])
    if lat is None or lon is None:
        raise HTTPException(422, "The place is not known. Choose it on the map first.")
    details = " ".join(filter(None, [f"From video call {call['reference']}.", call["place"], call["details"]]))
    created = open_sos({"need": "ambulance", "phone": call["phone"], "name": call["name"], "details": details[:500],
                        "people": 1, "lat": lat, "lon": lon}, call["token_hash"], call["user_id"])
    db.update("calls", call["id"], sos_reference=created, lat=lat, lon=lon, updated_at=db.now())
    if side == "doctor":
        move_sos(db.row("SELECT * FROM sos WHERE reference = ?", created), "accepted")
        log(user, "asked for an ambulance during a video call", created)
    calls.tell(call["id"])
    return {"reference": created}


async def _serve(socket: WebSocket, line: calls.Line, receive=None) -> None:
    """Send what the line holds until the browser leaves. The server's own pings find dead connections."""

    async def send() -> None:
        while (message := await line.queue.get()) is not None:
            await socket.send_json(message)
        await socket.close(4001, "Opened somewhere else")

    sender = asyncio.create_task(send())
    try:
        count = 0
        async for text in socket.iter_text():
            count += 1
            if len(text) > MAX_MESSAGE_CHARS or count > MAX_MESSAGES:
                await socket.close(1009)
                return
            if receive:
                receive(text)
    finally:
        sender.cancel()


@router.websocket("/team")
async def team_line(socket: WebSocket, user: MaybeUser) -> None:
    """Rings the browsers of the medical team."""
    await socket.accept()
    if user is None or user["must_change_password"] or not allows(user["role"], "calls.answer"):
        await socket.close(1008)
        return
    line = calls.Line()
    await run_in_threadpool(calls.join_team, user["id"], line)
    try:
        await _serve(socket, line)
    finally:
        await asyncio.shield(run_in_threadpool(calls.leave_team, user["id"], line))


@router.websocket("/{reference}/line")
async def call_line(socket: WebSocket, reference: str, user: MaybeUser) -> None:
    """Connects one person to their call. The first message carries the private code, so it never is in an address."""
    await socket.accept()
    try:
        hello = json.loads(await asyncio.wait_for(socket.receive_text(), 10))
        token = hello.get("token")
        call, side = await run_in_threadpool(_mine, reference, token if isinstance(token, str) else None, user)
    except (HTTPException, TimeoutError, ValueError, AttributeError):
        await socket.close(1008)
        return
    line = calls.Line()
    await run_in_threadpool(calls.join, call["id"], side, line)

    def receive(text: str) -> None:
        try:
            data = json.loads(text)
        except ValueError:
            return
        if isinstance(data, dict):
            calls.relay(call["id"], side, data)

    try:
        await _serve(socket, line, receive)
    finally:
        await asyncio.shield(run_in_threadpool(calls.leave, call["id"], side, line))
