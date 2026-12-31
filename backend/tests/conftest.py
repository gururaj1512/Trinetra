import importlib
import os
import shutil
from pathlib import Path

os.environ["TRINETRA_VISION_INLINE"] = "1"  # test_worker covers the helper process

import cv2
import pytest

from app import config

FIXTURES = Path(__file__).parent / "fixtures"
REAL_MODELS = config.BACKEND_DIR / "data" / "models"


def pytest_collection_modifyitems(items):
    """Tests named *_with_models need the downloaded model files."""
    from app.vision.models import MODELS

    if all((REAL_MODELS / spec.filename).exists() for spec in MODELS.values()):
        return
    for item in items:
        if "with_models" in item.nodeid:
            item.add_marker(pytest.mark.skip(reason="run: python -m app.vision.models"))


@pytest.fixture
def settings(tmp_path, monkeypatch):
    monkeypatch.setenv("TRINETRA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("TRINETRA_ADMIN_PASSWORD", "admin-test")
    monkeypatch.setenv("TRINETRA_GEMINI_API_KEY", "")
    config.get_settings.cache_clear()
    current = config.get_settings()
    shutil.rmtree(current.models_dir)
    if REAL_MODELS.exists():
        current.models_dir.symlink_to(REAL_MODELS)
    yield current
    config.get_settings.cache_clear()


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Tests never call public services."""
    import httpx

    def refuse(*_args, **_kwargs):
        raise httpx.ConnectError("network is disabled in tests")

    monkeypatch.setattr(httpx, "get", refuse)
    monkeypatch.setattr(httpx, "post", refuse)


@pytest.fixture
def database(settings):
    from app import db

    db.init_db()
    return db


@pytest.fixture
def client(database, monkeypatch):
    """The API without its background workers; tests run those steps themselves."""
    from fastapi.testclient import TestClient

    from app import security
    from app.main import app
    from app.services import calls, cameras, housekeeping, http_cache, jobs

    for module in (jobs, cameras, housekeeping, calls):
        monkeypatch.setattr(module, "start", lambda: None)
        monkeypatch.setattr(module, "stop", lambda: None)
    security._hits.clear()
    for state in (calls._team, calls._sides, calls._left, calls._queue):
        state.clear()
    http_cache._failures.clear()
    http_cache._status.clear()
    importlib.invalidate_caches()
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def admin(client):
    sign_in(client, "admin")
    return client


def sign_in(client, role: str) -> dict:
    """Sign in as a role, creating the account the first time."""
    from app import db
    from app.services import accounts

    email = {"admin": "admin@trinetra.local"}.get(role, f"{role}@test.example")
    if not db.row("SELECT 1 FROM users WHERE email = ?", email):
        accounts.create(role.capitalize(), email, f"{role}-test", role)
    answer = client.post("/api/session", json={"email": email, "password": f"{role}-test"})
    assert answer.status_code == 200, answer.text
    return answer.json()["user"]


@pytest.fixture
def image():
    return lambda name: cv2.imread(str(FIXTURES / f"{name}.jpg"))


@pytest.fixture
def photo():
    return lambda name: (f"{name}.jpg", (FIXTURES / f"{name}.jpg").read_bytes(), "image/jpeg")


@pytest.fixture
def make_video(tmp_path):
    """Build a video from (photo, seconds) scenes."""
    def build(*scenes, name="clip.mp4", fps=10, size=(960, 720)):
        path = tmp_path / name
        codec = "VP80" if name.endswith("webm") else "mp4v"
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*codec), fps, size)
        for scene, seconds in scenes:
            source = cv2.imread(str(FIXTURES / f"{scene}.jpg"))
            scale = min(size[0] / source.shape[1], size[1] / source.shape[0])
            small = cv2.resize(source, None, fx=scale, fy=scale)
            frame = cv2.copyMakeBorder(small, 0, size[1] - small.shape[0], 0, size[0] - small.shape[1],
                                       cv2.BORDER_CONSTANT, value=(90, 90, 90))
            for _ in range(int(seconds * fps)):
                writer.write(frame)
        writer.release()
        return path
    return build
