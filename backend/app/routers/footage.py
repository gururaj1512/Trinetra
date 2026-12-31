"""Uploaded footage and live cameras."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field

from .. import db, media
from ..config import get_settings
from ..security import require
from ..services import cameras, jobs
from ..services.analysis import CHECKS

router = APIRouter(prefix="/api", tags=["footage"], dependencies=[require("footage.use")])
Check = Literal["crowd", "weapons", "scenes", "faces"]


def _job_view(job: dict) -> dict:
    job.pop("path", None)
    result = job.get("result")
    if result and result.get("lost_people"):
        ids = result["lost_people"].pop("sighting_ids")
        marks = ",".join("?" * len(ids))
        result["lost_people"]["sightings"] = db.rows(
            "SELECT s.*, c.name AS case_name, c.reference FROM sightings s "  # noqa: S608
            f"JOIN cases c ON c.id = s.case_id WHERE s.id IN ({marks}) ORDER BY s.score DESC",
            *ids,
        )
    return job


@router.post("/analysis", status_code=202)
async def start_analysis(
    file: Annotated[UploadFile, File()],
    checks: Annotated[str, Form()] = ",".join(CHECKS),
    zone_id: Annotated[int | None, Form()] = None,
    area_m2: Annotated[float | None, Form(gt=0, le=1_000_000)] = None,
    place: Annotated[str | None, Form(max_length=120)] = None,
    recorded_at: Annotated[datetime | None, Form()] = None,
) -> dict:
    chosen = [c for c in CHECKS if c in checks.split(",")]
    if not chosen:
        raise HTTPException(422, "Choose at least one check")
    if zone_id is not None and not db.row("SELECT 1 FROM zones WHERE id = ?", zone_id):
        raise HTTPException(422, "Unknown zone")
    waiting = db.row("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued', 'running')")["n"]
    if waiting >= get_settings().max_queued_jobs:
        raise HTTPException(429, "Too many files are waiting. Try again when one has finished.")
    path = await media.save_upload(file, media.VIDEO_SUFFIXES | media.IMAGE_SUFFIXES)
    job_id = jobs.submit(path, file.filename or "footage", {
        "checks": chosen, "zone_id": zone_id, "area_m2": area_m2, "place": place,
        "recorded_at": recorded_at.isoformat() if recorded_at else None,
    })
    return _job_view(db.row("SELECT * FROM jobs WHERE id = ?", job_id))


@router.get("/analysis")
def list_analyses() -> list[dict]:
    return db.rows(
        "SELECT id, status, progress, filename, error, created_at, finished_at "
        "FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT 20"
    )


@router.get("/analysis/{job_id}")
def get_analysis(job_id: str) -> dict:
    job = db.row("SELECT * FROM jobs WHERE id = ?", job_id)
    if job is None:
        raise HTTPException(404, "Analysis not found")
    return _job_view(job)


class CameraIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["browser", "stream"]
    source: str | None = Field(None, max_length=500)
    zone_id: int | None = None
    enabled: bool = True
    checks: list[Check] = Field(min_length=1)


def _validate_camera(body: CameraIn) -> dict:
    if body.kind == "stream" and not cameras.valid_stream(body.source or ""):
        raise HTTPException(422, "Enter an rtsp:// or http(s):// stream address")
    if body.zone_id is not None and not db.row("SELECT 1 FROM zones WHERE id = ?", body.zone_id):
        raise HTTPException(422, "Unknown zone")
    values = body.model_dump()
    return values | {"source": body.source if body.kind == "stream" else None}


def _camera_view(camera: dict) -> dict:
    camera["has_preview"] = cameras.preview(camera["id"]) is not None
    return camera


@router.get("/cameras")
def list_cameras() -> list[dict]:
    found = db.rows(
        "SELECT c.*, z.name AS zone_name FROM cameras c LEFT JOIN zones z ON z.id = c.zone_id ORDER BY c.id"
    )
    return [_camera_view(camera) for camera in found]


@router.post("/cameras", status_code=201)
def create_camera(body: CameraIn) -> dict:
    camera_id = db.insert("cameras", **_validate_camera(body), created_at=db.now())
    return _camera_view(db.row("SELECT * FROM cameras WHERE id = ?", camera_id))


def _camera(camera_id: int) -> dict:
    camera = db.row("SELECT * FROM cameras WHERE id = ?", camera_id)
    if camera is None:
        raise HTTPException(404, "Camera not found")
    return camera


@router.put("/cameras/{camera_id}")
def update_camera(camera_id: int, body: CameraIn) -> dict:
    _camera(camera_id)
    db.update("cameras", camera_id, **_validate_camera(body), status="waiting", status_detail=None)
    if not body.enabled:
        cameras.forget(camera_id)
    return _camera_view(_camera(camera_id))


@router.delete("/cameras/{camera_id}", status_code=204)
def delete_camera(camera_id: int) -> None:
    _camera(camera_id)
    db.execute("DELETE FROM cameras WHERE id = ?", camera_id)
    cameras.forget(camera_id)


@router.post("/cameras/{camera_id}/frame", status_code=202)
async def push_frame(camera_id: int, file: Annotated[UploadFile, File()]) -> dict:
    camera = _camera(camera_id)
    if camera["kind"] != "browser" or not camera["enabled"]:
        raise HTTPException(409, "This camera is not accepting pictures")
    cameras.push_frame(camera_id, media.decode_image(await file.read(media.MAX_IMAGE_BYTES + 1)))
    return {"last_result": camera["last_result"], "last_frame_at": camera["last_frame_at"]}


@router.get("/cameras/{camera_id}/preview")
def camera_preview(camera_id: int) -> Response:
    image = cameras.preview(camera_id)
    if image is None:
        raise HTTPException(404, "No picture yet")
    return Response(image, media_type="image/jpeg", headers={"Cache-Control": "no-store"})
