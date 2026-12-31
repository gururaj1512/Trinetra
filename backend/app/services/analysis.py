"""One pass over a photo or video that runs every requested check.

Footage is decoded once and frames are handled one at a time, so memory use does
not grow with the length of the video.
"""

import logging
import math
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

import cv2
import numpy as np

from .. import db, media
from ..config import get_settings
from ..vision.crowd import LEVELS, CrowdResult, draw_heatmap, hotspots, measure_crowd
from ..vision.faces import find_faces, limit_size
from ..vision.threats import Threat, find_scene_threats, find_weapons
from .alerts import raise_alert, resolve
from .lost_found import Match, Matcher, SightingTracker

logger = logging.getLogger(__name__)

CHECKS = ("crowd", "weapons", "scenes", "faces")
FACE_INTERVAL = 0.5
FACE_FRAMES_FACTOR = 5  # face search is cheap, so it samples more often
CROWD_INTERVAL = 1.0
SURE_SCORE = 0.5
# Planning ratios for the staffing suggestion, not an official standard.
PEOPLE_PER_POLICE = 100
PEOPLE_PER_MEDIC = 500
THREAT_NAMES = {
    "firearm": "Possible firearm", "knife": "Possible knife",
    "fire": "Possible fire or smoke", "fighting": "Possible fighting",
}


@dataclass
class FrameResult:
    crowd: CrowdResult | None = None
    threats: list[Threat] = field(default_factory=list)
    matches: list[Match] = field(default_factory=list)


def analyse_frame(
    image: np.ndarray, checks: set[str], matcher: Matcher | None, area_m2: float | None = None
) -> FrameResult:
    result = FrameResult()
    if "crowd" in checks:
        result.crowd = measure_crowd(image, area_m2)
    if "weapons" in checks:
        result.threats += find_weapons(image)
    if "scenes" in checks:
        result.threats += find_scene_threats(image)
    if "faces" in checks and matcher is not None and len(matcher):
        result.matches = matcher.match(find_faces(image))
    return result


def probe(path: Path) -> tuple[float, int]:
    """Return frame rate and frame count. Browser recordings carry no count, so count those."""
    if path.suffix.lower() in media.IMAGE_SUFFIXES:
        return 1.0, 1
    capture = cv2.VideoCapture(str(path))
    try:
        if not capture.isOpened():
            raise ValueError("This file could not be read as a video.")
        fps = capture.get(cv2.CAP_PROP_FPS)
        total = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
        if total <= 0:
            total = 0
            while capture.grab():
                total += 1
        if total == 0:
            raise ValueError("No frames could be read from this video.")
        return (fps if 1 <= fps <= 240 else 25.0), total
    finally:
        capture.release()


def frames(path: Path, fps: float, total: int, interval: float) -> Iterator[tuple[float, np.ndarray]]:
    """Yield (seconds, image) samples spread over the whole file."""
    side = get_settings().max_frame_side
    if path.suffix.lower() in media.IMAGE_SUFFIXES:
        image = cv2.imread(str(path))
        if image is None:
            raise ValueError("This file could not be read as an image.")
        yield 0.0, limit_size(image, side)
        return
    step = max(round(interval * fps), 1)
    capture = cv2.VideoCapture(str(path))
    try:
        index = 0
        while capture.grab():
            if index % step == 0:
                ok, image = capture.retrieve()
                if ok:
                    yield index / fps, limit_size(image, side)
            index += 1
    finally:
        capture.release()


def draw_threats(image: np.ndarray, threats: list[Threat]) -> np.ndarray:
    marked = image.copy()
    for threat in threats:
        if threat.box:
            x, y, w, h = threat.box
            cv2.rectangle(marked, (x, y), (x + w, y + h), (0, 0, 255), 3)
    return limit_size(marked, 960)


class ThreatLog:
    """Groups detections of one kind across frames into events."""

    def __init__(self, gap_seconds: float) -> None:
        self.gap = gap_seconds
        self.events: list[dict] = []

    def add(self, seconds: float, image: np.ndarray, threats: list[Threat]) -> None:
        for kind in {t.kind for t in threats}:
            same = [t for t in threats if t.kind == kind]
            score = max(t.score for t in same)
            event = next((e for e in reversed(self.events) if e["kind"] == kind), None)
            if event is None or seconds - event["end"] > self.gap:
                event = {"kind": kind, "start": seconds, "frames": 0, "score": 0.0}
                self.events.append(event)
            event["end"] = seconds
            event["frames"] += 1
            if score > event["score"]:
                event["score"] = score
                event["image"] = draw_threats(image, same)

    def save(self) -> list[dict]:
        saved = []
        for event in self.events:
            likely = event["frames"] >= 2 or event["score"] >= SURE_SCORE
            saved.append({
                "kind": event["kind"], "title": THREAT_NAMES[event["kind"]],
                "confidence": "likely" if likely else "possible",
                "score": round(event["score"], 2), "frames": event["frames"],
                "start": round(event["start"], 1), "end": round(event["end"], 1),
                "snapshot": media.save_image(event["image"], "analysis"),
            })
        return saved


def staffing(people: int) -> dict:
    if people <= 100:
        return {"police": 0, "medics": 0}
    return {
        "police": math.ceil(people / PEOPLE_PER_POLICE),
        "medics": math.ceil(people / PEOPLE_PER_MEDIC),
    }


def overall_risk(level: str | None, threats: list[dict]) -> str:
    likely = [t for t in threats if t["confidence"] == "likely"]
    if level == "critical" or any(t["kind"] in ("firearm", "fire") for t in likely):
        return "high"
    if level == "high" or threats:
        return "medium"
    return "low"


def report_crowd(zone: dict | None, camera_id: int | None, crowd: CrowdResult, place: str) -> None:
    """Store a live reading for the map and risk score, and alert on dangerous levels."""
    db.insert(
        "readings", zone_id=zone["id"] if zone else None, camera_id=camera_id,
        people=crowd.people, level=crowd.level, density=crowd.density, created_at=db.now(),
    )
    key = f"crowd:{zone['id'] if zone else f'camera-{camera_id}'}"
    if crowd.level in ("high", "critical"):
        measure = f"{crowd.density:.1f} people per m²" if crowd.density else "relative level"
        raise_alert(
            "crowd", "critical" if crowd.level == "critical" else "warning",
            f"{crowd.level.capitalize()} crowding at {place}", key=key,
            detail=f"About {crowd.people} people in view ({measure}).",
            zone_id=zone["id"] if zone else None, link="/monitoring",
        )
    else:
        resolve(key)


def write_heatmap_video(samples: list[tuple[bytes, np.ndarray]], seconds_per_sample: float) -> str:
    """WebM with VP8 plays in every current browser; the MP4 codecs OpenCV ships may not."""
    peak = max(float(cv2.GaussianBlur(h, (0, 0), 1.5).max()) for _, h in samples)
    first = cv2.imdecode(np.frombuffer(samples[0][0], np.uint8), cv2.IMREAD_COLOR)
    height, width = first.shape[0] // 2 * 2, first.shape[1] // 2 * 2
    name = media.save_image(first, "analysis").replace(".jpg", ".webm")
    media.delete_media(name.replace(".webm", ".jpg"))
    rate = min(max(2 / seconds_per_sample, 2), 8)
    writer = cv2.VideoWriter(
        str(get_settings().media_dir / name), cv2.VideoWriter_fourcc(*"VP80"), rate, (width, height)
    )
    for data, heat in samples:
        image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
        writer.write(draw_heatmap(cv2.resize(image, (width, height)), heat, max(peak, 0.05)))
    writer.release()
    return name


def analyse_file(path: Path, params: dict, on_progress: Callable[[float], None], job_id: str) -> dict:
    settings = get_settings()
    checks = set(params["checks"])
    zone = db.row("SELECT * FROM zones WHERE id = ?", params.get("zone_id"))
    place = params.get("place") or (zone["name"] if zone else None)
    recorded_at = datetime.fromisoformat(params["recorded_at"]) if params.get("recorded_at") else None

    matcher = Matcher("missing") if "faces" in checks else None
    searching = matcher is not None and len(matcher) > 0
    fps, total = probe(path)
    duration = total / fps
    # Long footage is sampled more sparsely, so a job always has a bounded cost.
    full_interval = max(CROWD_INTERVAL, duration / settings.max_frames_per_job)
    face_limit = settings.max_frames_per_job * FACE_FRAMES_FACTOR
    interval = max(FACE_INTERVAL, duration / face_limit) if searching else full_interval
    tracker = SightingTracker(
        max(3.0, interval * 2), source="video", job_id=job_id, place=place,
        lat=zone["lat"] if zone else None, lon=zone["lon"] if zone else None,
    )
    threats = ThreatLog(full_interval * 2.5)
    timeline: list[dict] = []
    samples: list[tuple[bytes, np.ndarray]] = []
    best: tuple[CrowdResult, np.ndarray] | None = None
    next_full, face_frames = 0.0, 0

    for seconds, image in frames(path, fps, total, interval):
        due = seconds >= next_full
        active = checks if due else checks & {"faces"}
        outcome = analyse_frame(image, active, matcher, params.get("area_m2"))
        face_frames += searching
        tracker.add(seconds, image, outcome.matches)
        threats.add(seconds, image, outcome.threats)
        if due:
            next_full = seconds + full_interval - interval / 2
            point = {"seconds": round(seconds, 1)}
            if outcome.crowd:
                crowd = outcome.crowd
                point |= {"people": crowd.people, "level": crowd.level}
                small = limit_size(image, 640)
                samples.append((cv2.imencode(".jpg", small)[1].tobytes(), crowd.heat))
                if best is None or crowd.people > best[0].people:
                    best = (crowd, image)
            timeline.append(point)
        on_progress(min(seconds / duration, 0.99))

    if not timeline:
        raise ValueError("No frames could be read from this video.")
    events = threats.save()

    def seen_at(seconds: float) -> str | None:
        return (recorded_at + timedelta(seconds=seconds)).isoformat() if recorded_at else None

    sightings = tracker.save(seen_at)
    result: dict = {
        "checks": sorted(checks), "duration": round(duration, 1) if total > 1 else 0, "frames": len(timeline),
        "place": place, "timeline": timeline, "threats": events,
        "risk": overall_risk(best[0].level if best else None, events),
    }
    if best:
        crowd, image = best
        result["crowd"] = {
            "peak": crowd.people, "average": round(sum(p["people"] for p in timeline) / len(timeline)),
            "level": crowd.level, "method": crowd.method,
            "density": round(crowd.density, 2) if crowd.density else None,
            "hotspots": hotspots(crowd.heat), "staffing": staffing(crowd.people),
            "original": media.save_image(limit_size(image, 960), "analysis"),
            "heatmap": media.save_image(draw_heatmap(limit_size(image, 960), crowd.heat), "analysis"),
            "video": write_heatmap_video(samples, full_interval) if len(samples) > 1 else None,
        }
    if matcher is not None:
        result["lost_people"] = {
            "cases_searched": len(matcher), "frames_searched": face_frames, "sighting_ids": sightings,
        }
    for event in events:
        if event["confidence"] == "likely":
            raise_alert(
                event["kind"], "critical" if event["kind"] in ("firearm", "fire") else "warning",
                f"{event['title']} at {place or 'uploaded footage'}", key=f"job:{job_id}:{event['kind']}",
                detail="Detected in uploaded footage. Check the frame before acting.",
                link=f"/analysis?job={job_id}", snapshot=event["snapshot"],
                zone_id=zone["id"] if zone else None,
            )
    return result


def worst_level(levels: list[str]) -> str | None:
    return max(levels, key=LEVELS.index, default=None)
