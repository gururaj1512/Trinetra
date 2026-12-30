"""Loads each network on first use and frees it again when idle, to keep memory low."""

import ctypes
import sys
import threading
import time
from collections.abc import Callable
from typing import Any

import cv2

from ..config import get_settings

cv2.setNumThreads(get_settings().vision_threads)

FILES = {
    "people": "yolox_tiny.onnx",
    "weapons": "weapons_yolox_tiny.onnx",
    "face_detector": "face_detection_yunet_2023mar.onnx",
    "face_embedder": "face_recognition_sface_2021dec.onnx",
}


_libc = ctypes.CDLL(None) if sys.platform != "win32" else None


class ModelMissing(RuntimeError):
    pass


class ModelStore:
    """One network runs at a time: `lock` guards both loading and inference."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self._loaded: dict[str, tuple[Any, float]] = {}

    def path(self, name: str) -> str:
        path = get_settings().model_dir / FILES[name]
        if not path.is_file():
            raise ModelMissing(f"Model file {path.name} is missing. Run: python scripts/download_models.py")
        return str(path)

    def available(self, name: str) -> bool:
        return (get_settings().model_dir / FILES[name]).is_file()

    def get(self, name: str, load: Callable[[str], Any]) -> Any:
        with self.lock:
            entry = self._loaded.get(name)
            net = entry[0] if entry else load(self.path(name))
            self._loaded[name] = (net, time.monotonic())
            return net

    def release_idle(self) -> None:
        limit = time.monotonic() - get_settings().model_idle_seconds
        with self.lock:
            idle = [name for name, (_, used) in self._loaded.items() if used < limit]
            for name in idle:
                del self._loaded[name]
        if idle and hasattr(_libc, "malloc_trim"):
            _libc.malloc_trim(0)  # Linux keeps freed memory otherwise

    @property
    def loaded(self) -> list[str]:
        return sorted(self._loaded)


store = ModelStore()
