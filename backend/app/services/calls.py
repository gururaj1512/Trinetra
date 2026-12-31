"""Emergency video calls between a person and the first free member of the medical team.

This server only introduces the two browsers: it rings, picks one winner and passes their connection messages on.
Picture and sound travel between the browsers, encrypted, and are never stored here.
"""

import asyncio
import base64
import hashlib
import hmac
import logging
import threading
import time
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException

from .. import db
from ..config import get_settings
from ..permissions import allows
from . import alerts
from .notifications import notify

logger = logging.getLogger(__name__)
RING_SECONDS = 60
QUEUE_SECONDS = 180  # while everyone on duty is in another call
HANG_UP_SECONDS = 20  # a caller whose page is gone this long has given up
LOST_SECONDS = 60  # a broken connection may come back within this time
ICE_HOURS = 3
STAFF_ONLY = ("ended_by", "called_back_by", "phone")


class Line:
    """One open browser connection. Any thread may send to it."""

    def __init__(self) -> None:
        self.loop = asyncio.get_running_loop()
        self.queue: asyncio.Queue[dict | None] = asyncio.Queue()

    def send(self, message: dict | None) -> None:
        """None closes the line, because the same person opened it somewhere else."""
        try:
            self.loop.call_soon_threadsafe(self.queue.put_nowait, message)
        except RuntimeError:  # the server is stopping
            logger.debug("a line was already closed")


# Who is connected right now. In memory, so it suits one process, like the rate limits.
_lock = threading.RLock()
_team: dict[int, set[Line]] = {}
_sides: dict[tuple[int, str], Line] = {}
_left: dict[tuple[int, str], float] = {}
_queue: dict[str, datetime] = {}  # "last_full": when everyone on duty was last seen in a call


def is_on_duty(user: dict) -> bool:
    """The medical team takes calls unless they switch it off. Administrators have to switch it on."""
    return allows(user["role"], "calls.answer") and bool(
        user["role"] == "medical" if user["on_duty"] is None else user["on_duty"])


def _duty_ids() -> set[int]:
    with _lock:
        connected = list(_team)
    marks = ",".join("?" * len(connected))
    users = db.rows(f"SELECT * FROM users WHERE is_active = 1 AND id IN ({marks})", *connected)  # noqa: S608
    return {user["id"] for user in users if is_on_duty(user)}


def _busy_ids() -> set[int]:
    return {r["answered_by"] for r in db.rows("SELECT answered_by FROM calls WHERE status = 'active'")}


def duty() -> dict:
    """How many people could pick up: signed in, on duty, with Trinetra open."""
    on_duty = _duty_ids()
    return {"on_duty": len(on_duty), "free": len(on_duty - _busy_ids())}


def staff_view(call: dict) -> dict:
    return {k: v for k, v in call.items() if k not in ("token_hash", "user_id")}


def caller_view(call: dict) -> dict:
    return {k: v for k, v in staff_view(call).items() if k not in (*STAFF_ONLY, "answered_by", "id")}


def announce() -> None:
    """Tell everyone on the team what is ringing now. Complete lists, so a missed message does no harm."""
    ringing = [staff_view(c) for c in db.rows("SELECT * FROM calls WHERE status = 'ringing' ORDER BY id")]
    on_duty, busy = _duty_ids(), _busy_ids()
    counts = {"on_duty": len(on_duty), "free": len(on_duty - busy)}
    with _lock:
        for user_id, lines in _team.items():
            rings = ringing if user_id in on_duty and user_id not in busy else []
            for line in lines:
                line.send({"type": "ringing", "calls": rings, **counts})
        waiting = [_sides.get((call["id"], "caller")) for call in ringing]
    for line in waiting:
        if line:
            line.send({"type": "team", **counts})


def tell(call_id: int) -> None:
    """Send both people the state of their call, and whether the other one is connected."""
    call = db.row("SELECT * FROM calls WHERE id = ?", call_id)
    if call is None:
        return
    with _lock:
        lines = {side: _sides.get((call_id, side)) for side in ("caller", "doctor")}
    for side, view, other in (("caller", caller_view, "doctor"), ("doctor", staff_view, "caller")):
        if lines[side]:
            lines[side].send({"type": "call", "call": view(call), "other_connected": lines[other] is not None})


def join_team(user_id: int, line: Line) -> None:
    with _lock:
        _team.setdefault(user_id, set()).add(line)
    announce()


def leave_team(user_id: int, line: Line) -> None:
    with _lock:
        lines = _team.get(user_id, set())
        lines.discard(line)
        if not lines:
            _team.pop(user_id, None)
    announce()


def join(call_id: int, side: str, line: Line) -> None:
    with _lock:
        previous = _sides.get((call_id, side))
        _sides[call_id, side] = line
        _left.pop((call_id, side), None)
    if previous:
        previous.send(None)
    tell(call_id)
    if side == "caller":
        line.send({"type": "team", **duty()})


def leave(call_id: int, side: str, line: Line) -> None:
    with _lock:
        if _sides.get((call_id, side)) is not line:
            return  # replaced by a newer connection
        del _sides[call_id, side]
        _left[call_id, side] = time.monotonic()
    tell(call_id)


def relay(call_id: int, side: str, data: dict) -> None:
    """Pass a connection message to the other person in the same call, unread."""
    with _lock:
        line = _sides.get((call_id, "doctor" if side == "caller" else "caller"))
    if line:
        line.send({"type": "signal", "data": data})


def answer(call: dict, user: dict) -> dict:
    """Give the call to one person. When several pick up together, the database lets exactly one win."""
    if call["user_id"] == user["id"]:
        raise HTTPException(409, "This is your own call")
    stamp = db.now()
    with db.transaction():
        if db.row("SELECT 1 FROM calls WHERE status = 'active' AND answered_by = ?", user["id"]):
            raise HTTPException(409, "Finish your current call first")
        won = db.execute(
            "UPDATE calls SET status = 'active', answered_by = ?, doctor = ?, answered_at = ?, updated_at = ? "
            "WHERE id = ? AND status = 'ringing'", user["id"], user["name"], stamp, stamp, call["id"],
        ).rowcount
    call = db.row("SELECT * FROM calls WHERE id = ?", call["id"])
    if not won:
        raise HTTPException(409, f"{call['doctor']} already took this call" if call["doctor"]
                            else "The caller is no longer waiting")
    announce()
    tell(call["id"])
    return call


def finish(call: dict, status: str, by: str) -> None:
    """Close a call once. Does nothing if someone closed it a moment ago."""
    stamp = db.now()
    changed = db.execute(
        "UPDATE calls SET status = ?, ended_by = ?, ended_at = ?, updated_at = ? "
        "WHERE id = ? AND status = ?", status, by, stamp, stamp, call["id"], call["status"]).rowcount
    if not changed:
        return
    if status == "missed":
        alerts.raise_alert("call", "critical", "Nobody answered an emergency video call", key=f"call:{call['id']}",
                           detail=call["details"], link="/medical?tab=calls")
        notify(call["user_id"], "Nobody could answer your video call", "Call 108, or send an SOS request.", "/sos")
    tell(call["id"])
    announce()
    with _lock:
        for side in ("caller", "doctor"):
            _left.pop((call["id"], side), None)


def _gone(call_id: int, side: str) -> float:
    with _lock:
        if (call_id, side) in _sides:
            return 0
        now = time.monotonic()
        return now - _left.setdefault((call_id, side), now)


def _unanswered(call: dict, all_busy: bool) -> bool:
    """A call may wait in the queue, and still rings for the full time once somebody is free."""
    now, start = datetime.now(UTC), datetime.fromisoformat(call["created_at"])
    if all_busy:
        return now - start > timedelta(seconds=QUEUE_SECONDS)
    return now - max(start, _queue.get("last_full", start)) > timedelta(seconds=RING_SECONDS)


def sweep() -> None:
    """Close calls that nobody answered, and calls whose people are gone."""
    team = duty()
    all_busy = bool(team["on_duty"] and not team["free"])
    if all_busy:
        _queue["last_full"] = datetime.now(UTC)
    for call in db.rows("SELECT * FROM calls WHERE status IN ('ringing', 'active')"):
        if call["status"] == "ringing":
            if _unanswered(call, all_busy):
                finish(call, "missed", "nobody")
            elif _gone(call["id"], "caller") > HANG_UP_SECONDS:
                finish(call, "cancelled", "caller")
        elif max(_gone(call["id"], side) for side in ("caller", "doctor")) > LOST_SECONDS:
            finish(call, "ended", "connection")


def ice_servers(reference: str) -> list[dict]:
    """Helpers that let two browsers find each other. Our own relay gets a password that ends by itself."""
    settings = get_settings()
    if not (settings.turn_host and settings.turn_secret):
        return [{"urls": settings.stun_urls}] if settings.stun_urls else []
    host = f"{settings.turn_host}:3478"
    username = f"{int(time.time()) + ICE_HOURS * 3600}:{reference}"
    digest = hmac.new(settings.turn_secret.encode(), username.encode(), hashlib.sha1).digest()  # the TURN standard
    return [
        {"urls": [f"stun:{host}"]},
        {"urls": [f"turn:{host}?transport=udp", f"turn:{host}?transport=tcp"], "username": username,
         "credential": base64.b64encode(digest).decode()},
    ]


_stop = threading.Event()


def _loop() -> None:
    while not _stop.wait(5):
        try:
            sweep()
        except Exception:
            logger.exception("closing old calls failed")


def start() -> None:
    _stop.clear()
    threading.Thread(target=_loop, name="calls", daemon=True).start()


def stop() -> None:
    _stop.set()
