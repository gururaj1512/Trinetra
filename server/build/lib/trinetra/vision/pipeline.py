"""Reads a photo or video once and runs every selected check on the same sampled frames."""

from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from ..config import get_settings
from ..media import shrink
from . import crowd, faces, weapons

CHECKS = ("crowd", "faces", "weapons")
WORK_SIDE = 1920
MAX_FLOW_PAIRS = 12
FLOW_GAP = 0.25  # seconds between the two frames used to measure movement


class UnreadableMedia(ValueError):
    pass


@dataclass
class Frame:
    second: float
    image: np.ndarray
    after: np.ndarray | None = None  # a frame shortly later, only when movement is measured
    gap: float = 0.0


@dataclass
class Report:
    kind: str = "photo"
    frames: int = 0
    duration: float = 0.0
    crowd: dict | None = None
    weapons: list[dict] = field(default_factory=list)
    tracks: list[dict] = field(default_factory=list)
    images: dict[str, np.ndarray] = field(default_factory=dict)


def _video_frames(path: Path, with_movement: bool) -> tuple[float, Iterator[Frame]]:
    settings = get_settings()
    video = cv2.VideoCapture(str(path))
    if not video.isOpened():
        raise UnreadableMedia("This file is not a photo or video we can read.")
    fps = video.get(cv2.CAP_PROP_FPS)
    fps = fps if 1 <= fps <= 240 else 25.0
    total = max(0.0, video.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = total / fps  # 0 for browser recordings, which carry no length
    step = max(settings.sample_every_seconds, duration / settings.max_sampled_frames)
    flow_every = max(1, int(duration / step / MAX_FLOW_PAIRS)) if duration else 5
    gap_frames = max(1, round(FLOW_GAP * fps))

    def read() -> Iterator[Frame]:
        nonlocal step
        index, sampled, due = 0, 0, 0.0
        waiting: Frame | None = None
        waiting_until = 0
        try:
            while video.grab():
                second = index / fps
                if waiting and index >= waiting_until:
                    ok, image = video.retrieve()
                    if ok:
                        waiting.after, waiting.gap = shrink(image, 640), second - waiting.second
                    yield waiting
                    waiting = None
                if second + 1e-6 >= due:
                    ok, image = video.retrieve()
                    if ok:
                        if waiting:
                            yield waiting
                        frame = Frame(second, shrink(image, WORK_SIDE))
                        waiting = None
                        if with_movement and sampled % flow_every == 0:
                            waiting, waiting_until = frame, index + gap_frames
                        else:
                            yield frame
                        sampled += 1
                        if sampled % settings.max_sampled_frames == 0:
                            step *= 2  # unknown length: sample a long video ever more thinly
                    due = second + step
                index += 1
            if waiting:
                yield waiting
        finally:
            video.release()

    return duration, read()


def _draw(image: np.ndarray, xywh: np.ndarray, colour: tuple[int, int, int], labels=None) -> np.ndarray:
    drawn = image.copy()
    thick = max(1, round(image.shape[1] / 640))
    for i, (x, y, w, h) in enumerate(xywh.astype(int)):
        cv2.rectangle(drawn, (x, y), (x + w, y + h), colour, thick)
        if labels:
            size = image.shape[1] / 1400 + 0.3
            cv2.putText(drawn, labels[i], (x, max(16, y - 6)), cv2.FONT_HERSHEY_SIMPLEX, size, colour, thick)
    return drawn


class _CrowdCheck:
    def __init__(self, detail: str, area_m2: float | None) -> None:
        self.detail, self.area = detail, area_m2
        self.series: list[dict] = []
        self.covers: list[float] = []
        self.flows: list[dict] = []
        self.peak: tuple[int, np.ndarray, np.ndarray] | None = None
        self.heat: crowd.Heatmap | None = None

    def add(self, frame: Frame) -> None:
        boxes = crowd.count_people(frame.image, self.detail)
        self.series.append({"second": round(frame.second, 1), "people": len(boxes)})
        self.covers.append(crowd.coverage(boxes, frame.image.shape))
        self.heat = self.heat or crowd.Heatmap(frame.image.shape)
        self.heat.add(boxes)
        if self.peak is None or len(boxes) > self.peak[0]:
            self.peak = (len(boxes), frame.image, boxes.xywh)
        if frame.after is not None and (flow := crowd.movement(frame.image, frame.after, frame.gap)):
            self.flows.append(flow)

    def finish(self, report: Report) -> None:
        people, image, boxes = self.peak
        counts = [s["people"] for s in self.series]
        median = float(np.median(counts))
        report.images["people"] = _draw(image, boxes, (60, 200, 60))
        report.images["heatmap"] = self.heat.render(image)
        report.crowd = {
            "peak": people,
            "typical": round(median),
            "series": self.series,
            "movement": self._movement(),
            **crowd.crowd_level(median, float(np.median(self.covers)), self.area),
        }

    def _movement(self) -> dict | None:
        if not self.flows:
            return None
        weight = {
            d: sum(f["share"] for f in self.flows if f["direction"] == d) for d in ("right", "down", "left", "up")
        }
        against = float(np.mean([f["against"] for f in self.flows]))
        return {
            "direction": max(weight, key=weight.get),
            "against_percent": round(against * 100),
            "opposing": against > 0.3,
            "speed_percent": round(float(np.median([f["speed"] for f in self.flows])) * 100, 1),
        }


class _WeaponCheck:
    """Groups hits in neighbouring samples into one event per weapon type."""

    def __init__(self) -> None:
        self.events: list[dict] = []
        self.open: dict[str, dict] = {}

    def add(self, frame: Frame) -> None:
        found = weapons.find_weapons(frame.image)
        for class_id, label in enumerate(weapons.LABELS):
            mine = found.classes == class_id
            if not mine.any():
                self.open.pop(label, None)
                continue
            score = float(found.scores[mine].max())
            event = self.open.get(label)
            if event is None:
                event = {"label": label, "first_second": round(frame.second, 1), "score": 0.0, "samples": 0}
                self.open[label] = event
                self.events.append(event)
            event["last_second"] = round(frame.second, 1)
            event["samples"] += 1
            if score > event["score"]:
                text = [f"possible {label} {s:.0%}" for s in found.scores[mine]]
                event["score"] = score
                event["image"] = shrink(_draw(frame.image, found.xywh[mine], (40, 40, 230), text), 1280)

    def finish(self, report: Report) -> None:
        for event in self.events:
            event["score"] = round(event["score"], 2)
            # One weak hit in one frame is usually a phone or a stick.
            event["likely"] = event["score"] >= weapons.CERTAIN or event["samples"] >= 3
        report.weapons = sorted(self.events, key=lambda e: (e["likely"], e["score"]), reverse=True)[:20]


def analyse(
    path: Path,
    checks: list[str],
    detail: str = "standard",
    area_m2: float | None = None,
    progress: Callable[[int], None] = lambda percent: None,
) -> Report:
    report = Report()
    image = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if image is not None:
        frames: Iterator[Frame] = iter([Frame(0.0, shrink(image))])
    else:
        report.kind = "video"
        report.duration, frames = _video_frames(path, "crowd" in checks)

    crowd_check = _CrowdCheck(detail, area_m2) if "crowd" in checks else None
    weapon_check = _WeaponCheck() if "weapons" in checks else None
    tracks = faces.FaceTracks() if "faces" in checks else None
    last = 0.0
    for frame in frames:
        report.frames += 1
        last = frame.second
        if crowd_check:
            crowd_check.add(frame)
        if weapon_check:
            weapon_check.add(frame)
        if tracks:
            tracks.add(frame.image, frame.second, faces.find_faces(frame.image))
        if report.duration:
            progress(min(99, int(frame.second / report.duration * 100)))
    if report.frames == 0:
        raise UnreadableMedia("This video has no readable frames.")
    report.duration = round(report.duration or last, 1)
    if crowd_check:
        crowd_check.finish(report)
    if weapon_check:
        weapon_check.finish(report)
    if tracks:
        report.tracks = tracks.tracks
    return report
