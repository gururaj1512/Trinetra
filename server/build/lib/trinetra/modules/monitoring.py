"""Crowd monitoring and security checks on uploaded footage and live cameras."""

import logging
import math
import queue
import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

import cv2
from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import Analysis, SeenFace, SessionLocal, Zone, ZoneReading, now
from ..events import publish
from ..media import delete_image, encode_jpeg, read_image, save_image, save_upload, shrink
from ..security import Admin, Db
from ..vision import crowd, faces, weapons
from ..vision.models import ModelMissing, store
from ..vision.pipeline import CHECKS, UnreadableMedia, analyse
from . import lost_found
from .alerts import raise_alert

router = APIRouter(tags=["monitoring"])
log = logging.getLogger(__name__)
Detail = Literal["fast", "standard", "dense"]


class ZoneBase(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    visible_area_m2: float | None = Field(default=None, gt=0, le=1_000_000)


class ZoneIn(ZoneBase):
    camera_url: str = Field(default="", max_length=300, pattern=r"^((rtsp|rtsps|http|https)://\S+)?$")


class ZoneOut(ZoneBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    people: int | None
    density: float | None
    level: str | None
    measured_at: datetime | None


class ZoneAdminOut(ZoneOut):
    camera_url: str
    camera_error: str = ""


class Reading(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    people: int
    level: str
    measured_at: datetime


class AnalysisOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    zone_id: int | None
    filename: str
    checks: list[str]
    detail: Detail
    status: Literal["queued", "running", "done", "failed"]
    progress: int
    error: str | None
    result: dict | None
    created_at: datetime
    finished_at: datetime | None


def staffing(people: int, level: str) -> dict:
    """A planning rule, not a prediction: fixed ratios from the settings, raised by half in a dense crowd."""
    settings = get_settings()
    factor = 1.5 if level in ("high", "critical") else 1.0
    return {
        "officers": math.ceil(people * factor / settings.people_per_officer),
        "medics": math.ceil(people * factor / settings.people_per_medic),
        "rule": f"1 officer per {settings.people_per_officer} and 1 medic per {settings.people_per_medic} people"
        + (", raised by half because the crowd is dense" if factor > 1 else ""),
    }


# ---- Shared by uploads and live cameras -------------------------------------------------------------------


def _update_zone(db: Session, zone: Zone, people: int, measure: dict) -> None:
    zone.people, zone.density, zone.level = people, measure["density"], measure["level"]
    zone.measured_at = now()
    last = db.query(ZoneReading).filter_by(zone_id=zone.id).order_by(ZoneReading.id.desc()).first()
    if last is None or last.measured_at < now() - timedelta(minutes=1):
        db.add(ZoneReading(zone_id=zone.id, people=people, level=zone.level))
    db.commit()
    publish("zone", zone=ZoneOut.model_validate(zone).model_dump(mode="json"))
    if zone.level in ("high", "critical"):
        raise_alert(
            db,
            "crowd",
            "critical" if zone.level == "critical" else "warning",
            f"{zone.level.capitalize()} crowd level at {zone.name}",
            f"About {people} people in view.",
            link="/monitoring",
            audience="admin",
            quiet_minutes=10,
        )


def _weapon_alert(db: Session, label: str, score: float, place: str) -> None:
    raise_alert(
        db,
        "security",
        "critical",
        f"Possible {label} at {place}",
        f"Model score {score:.0%}. Please check the picture before acting.",
        link="/monitoring",
        audience="admin",
        quiet_minutes=2,
    )


# ---- Background work --------------------------------------------------------------------------------------


class Worker:
    """Runs one analysis at a time, and does the housekeeping while idle."""

    def __init__(self) -> None:
        self.jobs: queue.Queue[int | None] = queue.Queue()
        self.thread: threading.Thread | None = None

    def start(self) -> None:
        with SessionLocal() as db:
            for item in db.query(Analysis).filter(Analysis.status.in_(("queued", "running"))).all():
                self.jobs.put(item.id)  # resume what a restart interrupted
        self.thread = threading.Thread(target=self._loop, name="analysis", daemon=True)
        self.thread.start()

    def stop(self) -> None:
        self.jobs.put(None)
        if self.thread:
            self.thread.join(timeout=5)

    def _loop(self) -> None:
        cleaned = now() - timedelta(days=1)
        while True:
            try:
                job = self.jobs.get(timeout=30)
            except queue.Empty:
                store.release_idle()
                if cleaned < now() - timedelta(hours=1):
                    cleaned = now()
                    with SessionLocal() as db:
                        lost_found.purge_old_faces(db)
                        db.query(ZoneReading).filter(ZoneReading.measured_at < now() - timedelta(days=7)).delete()
                        db.commit()
                continue
            if job is None:
                return
            run_analysis(job)


worker = Worker()


class CameraWatch:
    """Takes one frame from each connected camera in turn.

    Cameras are opened only for that moment, so ten cameras need no more memory than one.
    """

    def __init__(self) -> None:
        self.stopping = threading.Event()
        self.thread: threading.Thread | None = None
        self.errors: dict[int, str] = {}
        self.pictures: dict[int, bytes] = {}

    def start(self) -> None:
        self.stopping.clear()
        self.thread = threading.Thread(target=self._loop, name="cameras", daemon=True)
        self.thread.start()

    def stop(self) -> None:
        self.stopping.set()

    def _loop(self) -> None:
        while not self.stopping.wait(get_settings().camera_interval_seconds):
            self.check_all()

    def check_all(self) -> None:
        with SessionLocal() as db:
            zones = db.query(Zone).filter(Zone.camera_url != "").all()
            for zone in zones:
                if self.stopping.is_set():
                    return
                try:
                    self._check(db, zone)
                    self.errors.pop(zone.id, None)
                except _CameraSilent:
                    self.errors[zone.id] = "The camera does not answer."
                except ModelMissing as error:
                    self.errors[zone.id] = str(error)
                except Exception:
                    log.exception("Camera check failed for zone %s", zone.id)
                    db.rollback()
                    self.errors[zone.id] = "Something went wrong while checking this camera."

    def _check(self, db: Session, zone: Zone) -> None:
        limits = [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 5000, cv2.CAP_PROP_READ_TIMEOUT_MSEC, 5000]
        camera = cv2.VideoCapture(zone.camera_url, cv2.CAP_FFMPEG, limits)
        ok, image = camera.read()
        camera.release()
        if not ok:
            raise _CameraSilent
        image = shrink(image, 1920)
        checks = [c for c in CHECKS if store.available(NEEDS[c])]
        result = _check_live(db, image, checks, "standard", zone)
        self.pictures[zone.id] = encode_jpeg(annotate(image, result))


class _CameraSilent(Exception):
    pass


NEEDS = {"crowd": "people", "faces": "face_embedder", "weapons": "weapons"}
cameras = CameraWatch()


def annotate(image, result: dict):
    """Draw the found people and weapons. Boxes in the result are fractions of the picture."""
    height, width = image.shape[:2]

    def draw(boxes: list[list[float]], colour: tuple[int, int, int], thickness: int) -> None:
        for x, y, w, h in boxes:
            start = (int(x * width), int(y * height))
            cv2.rectangle(image, start, (int((x + w) * width), int((y + h) * height)), colour, thickness)

    draw(result.get("crowd", {}).get("boxes", []), (60, 200, 60), 2)
    draw([hit["box"] for hit in result.get("weapons", [])], (40, 40, 230), 4)
    return shrink(image, 1280)


def run_analysis(analysis_id: int) -> None:
    with SessionLocal() as db:
        item = db.get(Analysis, analysis_id)
        if item is None or not item.upload_path:
            return
        item.status, item.progress = "running", 0
        db.commit()
        zone = db.get(Zone, item.zone_id) if item.zone_id else None

        def progress(percent: int) -> None:
            if percent >= item.progress + 5:
                item.progress = percent
                db.commit()
                publish("analysis", roles={"admin"}, analysis_id=item.id, status="running", progress=percent)

        try:
            path = Path(item.upload_path)
            report = analyse(path, item.checks, item.detail, zone.visible_area_m2 if zone else None, progress)
            item.result = _store_report(db, item, zone, report)
            item.status, item.progress = "done", 100
        except (UnreadableMedia, ModelMissing) as error:
            item.status, item.error = "failed", str(error)
        except Exception:
            log.exception("Analysis %s failed", analysis_id)
            db.rollback()
            item.status, item.error = "failed", "Something went wrong while reading this file."
        Path(item.upload_path).unlink(missing_ok=True)
        item.upload_path, item.finished_at = None, now()
        db.commit()
        publish("analysis", roles={"admin"}, analysis_id=item.id, status=item.status, progress=item.progress)


def _store_report(db: Session, item: Analysis, zone: Zone | None, report) -> dict:
    place = zone.name if zone else item.filename
    result = {"kind": report.kind, "frames": report.frames, "duration": report.duration}
    if report.crowd:
        people = report.crowd["typical"]
        result["crowd"] = {
            **report.crowd,
            "staffing": staffing(report.crowd["peak"], report.crowd["level"]),
            "people_image": save_image(report.images["people"]),
            "heatmap_image": save_image(report.images["heatmap"]),
        }
        if zone:
            _update_zone(db, zone, people, report.crowd)
    if "weapons" in item.checks:
        result["weapons"] = [{**e, "image": save_image(e["image"])} for e in report.weapons]
        for event in result["weapons"]:
            if event["likely"]:
                _weapon_alert(db, event["label"], event["score"], place)
    if "faces" in item.checks:
        hits = lost_found.record_faces(
            db,
            report.tracks,
            source=item.filename,
            zone_id=item.zone_id,
            recorded_at=item.recorded_at or item.created_at,
            analysis_id=item.id,
        )
        result["faces"] = {"people": len(report.tracks), "matches": hits}
    return result


def _parse_checks(checks: str) -> list[str]:
    chosen = [c for c in CHECKS if c in checks.split(",")]
    if not chosen:
        raise HTTPException(422, f"Choose at least one of: {', '.join(CHECKS)}.")
    return chosen


def _check_zone(db: Session, zone_id: int | None) -> Zone | None:
    zone = db.get(Zone, zone_id) if zone_id else None
    if zone_id and zone is None:
        raise HTTPException(404, "This zone does not exist.")
    return zone


# ---- Zones ------------------------------------------------------------------------------------------------


@router.get("/zones", response_model=list[ZoneOut])
def list_zones(db: Db):
    return db.query(Zone).order_by(Zone.name).all()


@router.get("/zones/cameras", response_model=list[ZoneAdminOut])
def list_cameras(_: Admin, db: Db):
    zones = [ZoneAdminOut.model_validate(z) for z in db.query(Zone).order_by(Zone.name).all()]
    for zone in zones:
        zone.camera_error = cameras.errors.get(zone.id, "")
    return zones


@router.get("/zones/{zone_id}/picture")
def camera_picture(zone_id: int, _: Admin):
    picture = cameras.pictures.get(zone_id)
    if picture is None:
        raise HTTPException(404, "No picture from this camera yet.")
    return Response(picture, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.post("/zones", response_model=ZoneOut, status_code=201)
def add_zone(body: ZoneIn, _: Admin, db: Db):
    if db.query(Zone).filter_by(name=body.name).first():
        raise HTTPException(409, "A zone with this name already exists.")
    zone = Zone(**body.model_dump())
    db.add(zone)
    db.commit()
    return zone


@router.put("/zones/{zone_id}", response_model=ZoneOut)
def edit_zone(zone_id: int, body: ZoneIn, _: Admin, db: Db):
    zone = _check_zone(db, zone_id)
    for field, value in body.model_dump().items():
        setattr(zone, field, value)
    db.commit()
    return zone


@router.delete("/zones/{zone_id}", status_code=204)
def delete_zone(zone_id: int, _: Admin, db: Db):
    db.query(Zone).filter_by(id=zone_id).delete()
    db.commit()
    cameras.pictures.pop(zone_id, None)


@router.get("/zones/{zone_id}/history", response_model=list[Reading])
def zone_history(zone_id: int, _: Admin, db: Db, hours: int = 24):
    since = now() - timedelta(hours=min(hours, 168))
    query = db.query(ZoneReading).filter(ZoneReading.zone_id == zone_id, ZoneReading.measured_at > since)
    return query.order_by(ZoneReading.id).limit(2000).all()


# ---- Uploaded footage -------------------------------------------------------------------------------------


@router.post("/analyses", response_model=AnalysisOut, status_code=202)
async def create_analysis(
    admin: Admin,
    db: Db,
    file: Annotated[UploadFile, File()],
    checks: Annotated[str, Form()] = "crowd,faces,weapons",
    detail: Annotated[Detail, Form()] = "standard",
    zone_id: Annotated[int | None, Form()] = None,
    recorded_at: Annotated[datetime | None, Form()] = None,
):
    chosen = _parse_checks(checks)
    _check_zone(db, zone_id)
    path = await save_upload(file)
    item = Analysis(
        created_by=admin.id,
        zone_id=zone_id,
        filename=(file.filename or "upload")[-200:],
        upload_path=str(path),
        checks=chosen,
        detail=detail,
        recorded_at=recorded_at,
    )
    db.add(item)
    db.commit()
    worker.jobs.put(item.id)
    return item


@router.get("/analyses", response_model=list[AnalysisOut])
def list_analyses(_: Admin, db: Db):
    return db.query(Analysis).order_by(Analysis.id.desc()).limit(50).all()


@router.get("/analyses/{analysis_id}", response_model=AnalysisOut)
def get_analysis(analysis_id: int, _: Admin, db: Db):
    item = db.get(Analysis, analysis_id)
    if item is None:
        raise HTTPException(404, "This analysis does not exist.")
    return item


@router.delete("/analyses/{analysis_id}", status_code=204)
def delete_analysis(analysis_id: int, _: Admin, db: Db):
    item = db.get(Analysis, analysis_id)
    if item is None:
        return
    if item.status in ("queued", "running"):
        raise HTTPException(409, "Wait until this analysis has finished.")
    for name in _images_in(item.result):
        delete_image(name)
    lost_found.delete_faces(db, db.query(SeenFace).filter_by(analysis_id=item.id).all())
    db.delete(item)
    db.commit()


def _images_in(result: dict | None) -> list[str]:
    result = result or {}
    crowd_part = result.get("crowd") or {}
    names = [crowd_part.get("people_image"), crowd_part.get("heatmap_image")]
    return [n for n in names + [e.get("image") for e in result.get("weapons", [])] if n]


# ---- Live camera ------------------------------------------------------------------------------------------


@router.post("/live/frame")
async def live_frame(
    _: Admin,
    db: Db,
    frame: Annotated[UploadFile, File()],
    checks: Annotated[str, Form()] = "crowd,faces,weapons",
    detail: Annotated[Detail, Form()] = "fast",
    zone_id: Annotated[int | None, Form()] = None,
):
    """Check one frame from a camera that is open in the browser."""
    chosen = _parse_checks(checks)
    zone = _check_zone(db, zone_id)
    image = await read_image(frame)
    try:
        return await run_in_threadpool(_check_live, db, image, chosen, detail, zone)
    except ModelMissing as error:
        raise HTTPException(503, str(error)) from error


def _check_live(db: Session, image, checks: list[str], detail: str, zone: Zone | None) -> dict:
    height, width = image.shape[:2]
    place = zone.name if zone else "live camera"

    def boxes(xywh) -> list[list[float]]:
        return [[round(float(v), 4) for v in (x / width, y / height, w / width, h / height)] for x, y, w, h in xywh]

    result: dict = {}
    if "crowd" in checks:
        found = crowd.count_people(image, detail)
        cover = crowd.coverage(found, image.shape)
        measure = crowd.crowd_level(len(found), cover, zone.visible_area_m2 if zone else None)
        result["crowd"] = {"people": len(found), "boxes": boxes(found.xywh), **measure}
        if zone:
            _update_zone(db, zone, len(found), measure)
    if "weapons" in checks:
        hits = weapons.find_weapons(image)
        result["weapons"] = [
            {"label": weapons.LABELS[c], "score": round(float(s), 2), "box": b}
            for c, s, b in zip(hits.classes, hits.scores, boxes(hits.xywh), strict=True)
        ]
        for hit in result["weapons"]:
            if hit["score"] >= weapons.CERTAIN:
                _weapon_alert(db, hit["label"], hit["score"], place)
    if "faces" in checks:
        tracks = faces.FaceTracks()
        found_faces = faces.find_faces(image)
        tracks.add(image, 0.0, found_faces)
        hits = lost_found.record_faces(
            db, tracks.tracks, source=f"Live: {place}", zone_id=zone.id if zone else None, recorded_at=now()
        )
        result["faces"] = {"boxes": boxes([f.box for f in found_faces]), "matches": hits}
    return result
