"""A single background worker for footage, so uploads never compete for memory."""

import logging
import queue
import secrets
import threading
import time
from pathlib import Path

from .. import db
from ..vision.runtime import ModelMissingError
from .analysis import analyse_file

logger = logging.getLogger(__name__)
_queue: queue.Queue[str | None] = queue.Queue()
_thread: threading.Thread | None = None


def submit(path: Path, filename: str, params: dict) -> str:
    job_id = secrets.token_hex(8)
    db.insert(
        "jobs", id=job_id, status="queued", filename=filename[:200], path=str(path),
        params=params, created_at=db.now(),
    )
    _queue.put(job_id)
    return job_id


def run(job_id: str) -> None:
    job = db.row("SELECT * FROM jobs WHERE id = ?", job_id)
    if job is None or job["status"] not in ("queued", "running"):
        return
    path, reported = Path(job["path"]), 0.0
    db.update("jobs", job_id, status="running")

    def on_progress(value: float) -> None:
        nonlocal reported
        if time.monotonic() - reported > 0.5:
            reported = time.monotonic()
            db.update("jobs", job_id, progress=round(value, 3))

    try:
        result = analyse_file(path, job["params"], on_progress, job_id)
        db.update("jobs", job_id, status="done", progress=1, result=result)
    except (ValueError, ModelMissingError) as error:
        db.update("jobs", job_id, status="failed", error=str(error))
    except Exception:
        logger.exception("job %s failed", job_id)
        db.update("jobs", job_id, status="failed", error="The analysis stopped unexpectedly.")
    finally:
        path.unlink(missing_ok=True)  # raw footage is never kept
        db.update("jobs", job_id, path=None, finished_at=db.now())


def _loop() -> None:
    while (job_id := _queue.get()) is not None:
        run(job_id)


def start() -> None:
    global _thread
    for job in db.rows("SELECT id FROM jobs WHERE status IN ('queued', 'running') ORDER BY created_at"):
        _queue.put(job["id"])  # resume work interrupted by a restart
    _thread = threading.Thread(target=_loop, name="jobs", daemon=True)
    _thread.start()


def stop() -> None:
    _queue.put(None)
    if _thread:
        _thread.join(timeout=5)
