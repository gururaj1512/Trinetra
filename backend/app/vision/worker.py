"""Runs the models in one helper process that exits when idle.

Unloading a model inside a process leaves most of its memory with the allocator
(about 500 MB was measured). Ending the process returns all of it, and a crash in
native model code cannot take the web server down.
"""

import functools
import importlib
import logging
import multiprocessing
import os
import threading
import time
from collections.abc import Callable
from typing import Any

logger = logging.getLogger(__name__)
_context = multiprocessing.get_context("spawn")
_inside = os.environ.get("TRINETRA_VISION_INLINE") == "1"  # set by tests that need no isolation


def isolated[F: Callable[..., Any]](function: F) -> F:
    """Run a module-level function in the helper process."""

    @functools.wraps(function)
    def call(*args: Any, **kwargs: Any) -> Any:
        if _inside:
            return function(*args, **kwargs)
        return worker.call(function.__module__, function.__name__, args, kwargs)

    return call  # type: ignore[return-value]


def _serve(connection: Any) -> None:
    global _inside
    _inside = True
    from ..config import get_settings
    from .runtime import ModelMissingError, pool

    while True:
        try:
            module, name, args, kwargs = connection.recv()
        except (EOFError, KeyboardInterrupt):
            return
        try:
            result, error = getattr(importlib.import_module(module), name)(*args, **kwargs), None
        except Exception as problem:
            # OpenCV errors cannot be sent between processes, so pass on their text.
            known = type(problem).__module__ == "builtins" or isinstance(problem, ModelMissingError)
            result, error = None, problem if known else RuntimeError(str(problem))
        # A busy camera must not keep models loaded that only an earlier upload needed.
        pool.unload_idle(get_settings().model_idle_seconds)
        connection.send((result, error, pool.loaded()))


class Worker:
    def __init__(self) -> None:
        self._lock = threading.Lock()  # one call at a time bounds memory and CPU
        self._process: Any = None
        self._connection: Any = None
        self._last_used = 0.0
        self._loaded: list[str] = []

    def call(self, module: str, name: str, args: tuple, kwargs: dict) -> Any:
        with self._lock:
            if self._process is None or not self._process.is_alive():
                self._close()
                self._connection, child_end = _context.Pipe()
                self._process = _context.Process(target=_serve, args=(child_end,), name="vision", daemon=True)
                self._process.start()
                child_end.close()
            try:
                self._connection.send((module, name, args, kwargs))
                result, error, self._loaded = self._connection.recv()
            except (EOFError, OSError) as problem:
                self._close()
                raise RuntimeError("The image analysis process stopped unexpectedly. Please try again.") from problem
            finally:
                self._last_used = time.monotonic()
            if error is not None:
                raise error
            return result

    def stop_if_idle(self, seconds: float) -> bool:
        if not self._lock.acquire(blocking=False):
            return False
        try:
            if self._process is None or time.monotonic() - self._last_used < seconds:
                return False
            self._close()
            logger.info("stopped the idle vision process")
            return True
        finally:
            self._lock.release()

    def stop(self) -> None:
        with self._lock:
            self._close()

    def loaded(self) -> list[str]:
        return self._loaded

    def _close(self) -> None:
        if self._connection is not None:
            self._connection.close()  # the helper exits when its pipe closes
        if self._process is not None:
            self._process.join(2)
            if self._process.is_alive():
                self._process.kill()
                self._process.join()
        self._process = self._connection = None
        self._loaded = []


worker = Worker()
