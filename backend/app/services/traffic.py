"""Live traffic colours for the map, from TomTom. Needs a free key; without one the layer is not offered.

The server asks for the tiles, so the key never reaches a browser and visitors share one small cache.
"""

import math
import threading
import time
from collections import OrderedDict

import httpx

from ..config import get_settings
from .http_cache import SourceUnavailable, record

URL = "https://api.tomtom.com/maps/orbis/traffic/flow/raster/tile/{z}/{x}/{y}"
TILE = {"apiVersion": 2, "style": "light", "tileSize": 256}
KEEP_SECONDS, KEEP_TILES, REACH_KM = 300, 300, 40
DAILY_LIMIT = 6000  # the free plan allows 200,000 tiles a month
_tiles: OrderedDict[tuple[int, int, int], tuple[float, bytes]] = OrderedDict()
_lock = threading.Lock()
_used = {"day": 0, "count": 0}


def near_event(z: int, x: int, y: int) -> bool:
    """Only the area around the event, so that nobody can use the key for other places."""
    if not 9 <= z <= 18:
        return False
    settings = get_settings()
    scale = 2**z
    lat = math.radians(settings.event_lat)
    own_x = (settings.event_lon + 180) / 360 * scale
    own_y = (1 - math.asinh(math.tan(lat)) / math.pi) / 2 * scale
    reach = REACH_KM / (40075 * math.cos(lat) / scale) + 1
    return abs(x + 0.5 - own_x) <= reach and abs(y + 0.5 - own_y) <= reach


def tile(z: int, x: int, y: int) -> bytes:
    spot, now = (z, x, y), time.time()
    with _lock:
        if spot in _tiles and now - _tiles[spot][0] < KEEP_SECONDS:
            _tiles.move_to_end(spot)
            return _tiles[spot][1]
        today = int(now // 86400)
        if _used["day"] != today:
            _used.update(day=today, count=0)
        if _used["count"] >= DAILY_LIMIT:
            raise SourceUnavailable("The free traffic allowance for today is used up.")
        _used["count"] += 1
    settings = get_settings()
    try:
        response = httpx.get(
            URL.format(z=z, x=x, y=y), timeout=10, params=TILE,
            headers={"TomTom-Api-Key": settings.tomtom_api_key, "User-Agent": settings.http_user_agent})
        response.raise_for_status()
    except httpx.HTTPError as error:
        record("traffic", False)
        raise SourceUnavailable("Live traffic is not answering.") from error
    record("traffic", True)
    with _lock:
        _tiles[spot] = (now, response.content)
        while len(_tiles) > KEEP_TILES:
            _tiles.popitem(last=False)
    return response.content
