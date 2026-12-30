"""Live cameras. One worker visits each enabled camera in turn.

A camera is either a stream address the server reads, or a phone or laptop whose
browser sends frames. Raw frames are analysed and dropped; only alerts keep one.
"""

import logging
import threading
import time
from urllib.parse import urlsplit

import cv2
import numpy as np

from .. import db, media
from ..config import get_settings
from ..vision.crowd import draw_heatmap
from ..vision.faces import limit_size
from ..vision.runtime import ModelMissingError
from .alerts import raise_alert
from .analysis import (
    SURE_SCORE,
    THREAT_NAMES,
    analyse_frame,
    draw_threats,
    report_crowd,
)
from .lost_found import Matcher, SightingTracker

logger = logging.getLogger(__name__)
STREAM_SCHEMES = {"rtsp", "rtsps", "http", "https"}
SIGHTING_COOLDOWN = 60.0

_pending: dict[int, np.ndarray] = {}  # newest frame per browser camera; older ones are dropped
_previews: dict[int, bytes] = {}
_recent_sightings: dict[tuple[int, int], float] = {}
_last_threats: dict[tuple[int, str], float] = {}
_lock = threading.Lock()
_stop = threading.Event()
_thread: threading.Thread | None = None


def valid_stream(address: str) -> bool:
    parts = urlsplit(address)
    return parts.scheme in STREAM_SCHEMES and bool(parts.hostname)


def push_frame(camera_id: int, image: np.ndarray) -> None:
    with _lock:
        _pending[camera_id] = image


def preview(camera_id: int) -> bytes | None:
    return _previews.get(camera_id)


def forget(camera_id: int) -> None:
    with _lock:
        _pending.pop(camera_id, None)
        _previews.pop(camera_id, None)


def _read_stream(address: str) -> np.ndarray | None:
    capture = cv2.VideoCapture()
    capture.setExceptionMode(False)
    options = [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 5000, cv2.CAP_PROP_READ_TIMEOUT_MSEC, 5000]
    try:
        if not capture.open(address, cv2.CAP_FFMPEG, options):
            return None
        ok, image = capture.read()
        return image if ok else None
    finally:
        capture.release()


def process_frame(camera: dict, image: np.ndarray, matcher: Matcher) -> dict:
    zone = db.row("SELECT * FROM zones WHERE id = ?", camera["zone_id"])
    place = zone["name"] if zone else camera["name"]
    image = limit_size(image, get_settings().max_frame_side)
    outcome = analyse_frame(image, set(camera["checks"]), matcher, zone["area_m2"] if zone else None)
    clock = time.monotonic()
    summary: dict = {"threats": [], "sightings": 0}

    shown = image
    if outcome.crowd:
        report_crowd(zone, camera["id"], outcome.crowd, place)
        summary |= {
            "people": outcome.crowd.people, "level": outcome.crowd.level,
            "density": round(outcome.crowd.density, 2) if outcome.crowd.density else None,
        }
        shown = draw_heatmap(image, outcome.crowd.heat)

    for kind in {t.kind for t in outcome.threats}:
        found = [t for t in outcome.threats if t.kind == kind]
        score = max(t.score for t in found)
        summary["threats"].append({"kind": kind, "score": round(score, 2)})
        shown = draw_threats(shown, found)
        # One weak detection is noise. Alert on a strong one, or on a repeat.
        previous = _last_threats.get((camera["id"], kind))
        _last_threats[camera["id"], kind] = clock
        window = get_settings().camera_interval_seconds * 6
        if score >= SURE_SCORE or (previous is not None and clock - previous < window):
            key = f"camera:{camera['id']}:{kind}"
            is_open = db.row("SELECT 1 FROM alerts WHERE dedupe_key = ? AND status != 'resolved'", key)
            raise_alert(
                kind, "critical" if kind in ("firearm", "fire") else "warning",
                f"{THREAT_NAMES[kind]} at {place}", key=key, detail=f"Seen by {camera['name']}.",
                link="/monitoring", zone_id=camera["zone_id"],
                snapshot=None if is_open else media.save_image(draw_threats(image, found), "alerts"),
            )

    fresh = [
        m for m in outcome.matches
        if clock - _recent_sightings.get((camera["id"], m.case_id), -1e9) > SIGHTING_COOLDOWN
    ]
    if fresh:
        tracker = SightingTracker(
            0, source="camera", camera_id=camera["id"], place=place,
            lat=zone["lat"] if zone else None, lon=zone["lon"] if zone else None,
        )
        tracker.add(0.0, image, fresh)
        summary["sightings"] = len(tracker.save(lambda _: db.now()))
        for match in fresh:
            _recent_sightings[camera["id"], match.case_id] = clock

    encoded = cv2.imencode(".jpg", limit_size(shown, 720), [cv2.IMWRITE_JPEG_QUALITY, 70])[1]
    _previews[camera["id"]] = encoded.tobytes()
    return summary


def visit(camera: dict, matcher: Matcher) -> None:
    if camera["kind"] == "browser":
        with _lock:
            image = _pending.pop(camera["id"], None)
        if image is None:
            return
    else:
        image = _read_stream(camera["source"])
        if image is None:
            db.update("cameras", camera["id"], status="offline", status_detail="No picture from this address")
            return
    try:
        summary = process_frame(camera, image, matcher)
        db.update(
            "cameras", camera["id"], status="live", status_detail=None,
            last_frame_at=db.now(), last_result=summary,
        )
    except ModelMissingError as error:
        db.update("cameras", camera["id"], status="error", status_detail=str(error))


def _loop() -> None:
    while not _stop.is_set():
        started = time.monotonic()
        cameras = db.rows("SELECT * FROM cameras WHERE enabled = 1")
        if cameras:
            matcher = Matcher("missing")
            for camera in cameras:
                if _stop.is_set():
                    return
                try:
                    visit(camera, matcher)
                except Exception:
                    logger.exception("camera %s failed", camera["id"])
                    db.update("cameras", camera["id"], status="error", status_detail="Analysis failed")
        interval = get_settings().camera_interval_seconds
        _stop.wait(max(interval - (time.monotonic() - started), 0.5))


def start() -> None:
    global _thread
    _stop.clear()
    _thread = threading.Thread(target=_loop, name="cameras", daemon=True)
    _thread.start()


def stop() -> None:
    _stop.set()
    if _thread:
        _thread.join(timeout=8)
