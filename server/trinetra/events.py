"""Live updates to open browsers over server-sent events, inside this one process."""

import asyncio
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from .security import CurrentUser

router = APIRouter(tags=["events"])
KEEP_ALIVE_SECONDS = 20


@dataclass(eq=False)
class _Listener:
    user_id: int
    role: str
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=100))

    def put(self, message: str) -> None:
        if not self.queue.full():  # a stalled browser refetches when it reconnects
            self.queue.put_nowait(message)


_listeners: set[_Listener] = set()


def publish(topic: str, *, user_ids: set[int] | None = None, roles: set[str] | None = None, **data) -> None:
    """Send to the named users and roles, or to everyone signed in when neither is given.

    Safe to call from any thread.
    """
    message = json.dumps({"topic": topic, **data}, default=str)
    everyone = user_ids is None and roles is None
    for listener in list(_listeners):
        if everyone or listener.user_id in (user_ids or ()) or listener.role in (roles or ()):
            listener.loop.call_soon_threadsafe(listener.put, message)


@router.get("/events")
async def stream(request: Request, user: CurrentUser) -> StreamingResponse:
    listener = _Listener(user.id, user.role, asyncio.get_running_loop())
    _listeners.add(listener)

    async def messages() -> AsyncIterator[str]:
        try:
            yield "retry: 3000\n\n"
            while not await request.is_disconnected():
                try:
                    yield f"data: {await asyncio.wait_for(listener.queue.get(), KEEP_ALIVE_SECONDS)}\n\n"
                except TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            _listeners.discard(listener)

    return StreamingResponse(messages(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"})
