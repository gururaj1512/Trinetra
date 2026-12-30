"""Lazy, self-unloading model holder.

Used inside the helper process (see worker.py). Models load on first use and are
released after a period without use.
"""

import gc
import logging
import threading
import time
from collections.abc import Callable
from contextlib import contextmanager
from typing import Any

logger = logging.getLogger(__name__)


class ModelMissingError(RuntimeError):
    """A model file has not been downloaded yet."""


class ModelPool:
    def __init__(self) -> None:
        self._factories: dict[str, Callable[[], Any]] = {}
        self._loaded: dict[str, tuple[Any, float]] = {}
        # Reentrant, and held during inference: one model runs at a time, which
        # bounds memory and CPU, and nothing is unloaded while it is in use.
        self._lock = threading.RLock()

    def register(self, name: str, factory: Callable[[], Any]) -> None:
        self._factories[name] = factory

    @contextmanager
    def use(self, name: str):
        with self._lock:
            entry = self._loaded.get(name)
            if entry is None:
                logger.info("loading model %s", name)
                model = self._factories[name]()
            else:
                model = entry[0]
            self._loaded[name] = (model, time.monotonic())
            try:
                yield model
            finally:
                self._loaded[name] = (model, time.monotonic())

    def unload_idle(self, max_idle_seconds: float) -> list[str]:
        if not self._lock.acquire(blocking=False):
            return []  # a model is running, so nothing is idle
        try:
            now = time.monotonic()
            idle = [n for n, (_, used) in self._loaded.items() if now - used >= max_idle_seconds]
            for name in idle:
                del self._loaded[name]
        finally:
            self._lock.release()
        if idle:
            gc.collect()
            logger.info("unloaded idle models: %s", ", ".join(idle))
        return idle

    def loaded(self) -> list[str]:
        return sorted(self._loaded)


pool = ModelPool()
