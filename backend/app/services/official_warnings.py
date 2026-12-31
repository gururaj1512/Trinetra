"""Official disaster warnings from SACHET, the public alert service of India's NDMA.

The list has no location filter, so each warning's own area is compared with the event location. New warnings
are read a few at a time in the background and kept, because one refresh can bring a hundred of them.
"""

import hashlib
import logging
import re
import time
from datetime import UTC, datetime
from xml.etree.ElementTree import ParseError

import httpx
from defusedxml import DefusedXmlException
from defusedxml.ElementTree import fromstring

from .. import db
from ..config import get_settings
from .http_cache import SourceUnavailable, record

logger = logging.getLogger(__name__)
CAP = "{urn:oasis:names:tc:emergency:cap:1.2}"
CHECK_EVERY, BATCH, MAX_BYTES = 900, 15, 4 * 1024 * 1024
STALE_AFTER = 3 * 3600
SCORES = {"Extreme": 90, "Severe": 65, "Moderate": 40, "Minor": 20}
_waiting: list[tuple[str, str]] = []
_checked_at = _tried_at = float("-inf")


def _get(url: str) -> str:
    response = httpx.get(url, timeout=12, follow_redirects=True,
                         headers={"User-Agent": get_settings().http_user_agent})
    response.raise_for_status()
    if len(response.content) > MAX_BYTES:
        raise ValueError("answer too large")
    return response.text


def _document(kind: str, identifier: str) -> str:
    return _get(httpx.URL(get_settings().warnings_url).join(f"../{kind}?identifier={identifier}").__str__())


def inside(lat: float, lon: float, polygon: list[tuple[float, float]]) -> bool:
    """Count how many edges a line going east from the point crosses."""
    result = False
    for (lat1, lon1), (lat2, lon2) in zip(polygon, polygon[1:] + polygon[:1], strict=True):
        if (lat1 > lat) != (lat2 > lat) and lon < (lon2 - lon1) * (lat - lat1) / (lat2 - lat1) + lon1:
            result = not result
    return result


def _polygons(xml: str) -> list[list[tuple[float, float]]]:
    return [
        [(float(lat), float(lon)) for lat, lon in (pair.split(",") for pair in (node.text or "").split())]
        for node in fromstring(xml).iter() if node.tag.rsplit("}", 1)[-1] == "polygon"
    ]


def parse(xml: str) -> dict:
    """The parts of one CAP message that people need."""
    root = fromstring(xml)

    def text(node, name: str) -> str | None:
        value = node.findtext(f"{CAP}{name}") if node is not None else None
        return value.strip() if value and value.strip() else None

    infos = {(text(info, "language") or "")[:2].lower(): info for info in root.iter(f"{CAP}info")}
    main = infos.get("en", next(iter(infos.values()), None))
    if main is None:
        raise ValueError("no information block")
    return {
        "status": text(root, "status"), "type": text(root, "msgType"),
        # Written as "sender,IN-1798703553082009_65,time". An update can keep the number of the message it changes.
        "replaces": re.findall(r",(?:IN-)?(\d+)(?:_\d+)?,", text(root, "references") or ""),
        "event": text(main, "event"), "severity": text(main, "severity"), "certainty": text(main, "certainty"),
        "headline": text(main, "headline"), "headline_hi": text(infos.get("hi"), "headline"),
        "instruction": text(main, "instruction"), "sender": text(root, "sender"),
        "effective": _utc(text(main, "effective") or text(root, "sent")), "expires": _utc(text(main, "expires")),
    }


def _utc(value: str | None) -> str | None:
    return datetime.fromisoformat(value).astimezone(UTC).isoformat(timespec="seconds") if value else None


def _listed(page: str) -> dict[str, str]:
    """Each number on the list with a fingerprint of its entry, which changes when the warning does."""
    entries = re.findall(r"<item\b.*?</item>", page, re.DOTALL) or page.splitlines()
    return {number: hashlib.sha256(entry.encode()).hexdigest()[:16]
            for entry in entries for number in re.findall(r"FetchXMLFile\?identifier=(\d+)", entry)}


def _read(identifier: str, listed: str) -> None:
    settings = get_settings()
    warning = parse(_document("FetchXMLFile", identifier))
    status, kind, replaces = (warning.pop(k) for k in ("status", "type", "replaces"))
    applies = False
    if status == "Actual" and kind != "Cancel" and (warning["expires"] or "") > db.now():
        areas = _polygons(_document("FetchPolygonXMLFile", identifier))
        applies = any(inside(settings.event_lat, settings.event_lon, area) for area in areas if len(area) > 2)
    db.execute("DELETE FROM warnings WHERE identifier = ?", identifier)
    db.insert("warnings", identifier=identifier, **warning, applies=int(applies), listed=listed,
              replaces="".join(f",{old}," for old in replaces if old != identifier))


def refresh() -> None:
    """Called often by housekeeping. Asks for the list every 15 minutes and reads new warnings in batches."""
    global _checked_at, _tried_at
    if not _waiting and time.monotonic() - _tried_at < CHECK_EVERY:
        return
    try:
        if not _waiting:
            _tried_at = time.monotonic()
            page = _get(get_settings().warnings_url)
            listed = _listed(page)
            if not listed:
                raise ValueError("empty list")
            # Current warnings are read again every time, because an update can keep the same number.
            known = {r["identifier"]: r["listed"] for r in db.rows(
                "SELECT identifier, listed FROM warnings WHERE expires <= ? OR expires IS NULL", db.now())}
            _waiting.extend((i, entry) for i, entry in listed.items() if known.get(i) != entry)
            db.execute("DELETE FROM warnings WHERE expires < ? AND identifier NOT IN "  # noqa: S608
                       f"({','.join('?' * len(listed))})", db.now(), *listed)
            if not _waiting:
                _checked_at = time.monotonic()
        for _ in range(min(BATCH, len(_waiting))):
            identifier, entry = _waiting.pop(0)
            try:
                _read(identifier, entry)
            except (ParseError, DefusedXmlException, ValueError) as error:
                logger.warning("skipped an unreadable official warning: %s", type(error).__name__)
            if not _waiting:
                _checked_at = time.monotonic()
        record("official warnings", True)
    except (httpx.HTTPError, ValueError) as error:
        _waiting.clear()
        record("official warnings", False)
        logger.warning("official warnings unavailable: %s", type(error).__name__)


def current() -> dict:
    """Warnings whose area contains the event location."""
    if time.monotonic() - _checked_at > STALE_AFTER:
        raise SourceUnavailable("Official warnings could not be checked yet. See sachet.ndma.gov.in.")
    found = db.rows(
        "SELECT * FROM warnings w WHERE applies = 1 AND expires > ? AND NOT EXISTS (SELECT 1 FROM warnings "
        "WHERE replaces LIKE '%,' || w.identifier || ',%') ORDER BY effective DESC", db.now())
    found.sort(key=lambda warning: -SCORES.get(warning["severity"], 30))
    return {"age_seconds": round(time.monotonic() - _checked_at), "source": "SACHET, NDMA India", "items": found}


def risk(data: dict) -> tuple[int, str]:
    if not data["items"]:
        return 5, "No official warning covers this place"
    worst = data["items"][0]
    return SCORES.get(worst["severity"], 30), f"Official: {worst['headline'] or worst['event']}"[:300]
