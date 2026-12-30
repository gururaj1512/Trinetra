import os
import tempfile
from pathlib import Path

os.environ["TRINETRA_DATA_DIR"] = tempfile.mkdtemp(prefix="trinetra-test-")
os.environ["TRINETRA_GEMINI_API_KEY"] = ""

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from trinetra import external
from trinetra.db import Base, SessionLocal, User, engine
from trinetra.main import app
from trinetra.modules import auth
from trinetra.vision import faces

PASSWORD = "correct horse"


@pytest.fixture(autouse=True)
def fresh_state():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    external._cache.clear()
    auth._attempts.clear()


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


@pytest.fixture
def account():
    """Sign up a person and return their own browser."""

    def make(name: str, role: str = "pilgrim") -> TestClient:
        client = TestClient(app)
        email = f"{name.lower()}@example.org"
        body = {"email": email, "name": name, "password": PASSWORD, "phone": "100"}
        assert client.post("/api/auth/register", json=body).status_code == 201
        with SessionLocal() as session:
            user = session.query(User).filter_by(email=email).one()
            user.role = role
            session.commit()
            client.user_id = user.id
        return client

    return make


def person(seed: int, noise: float = 0.0, variant: int = 0) -> np.ndarray:
    """A made-up unit-length embedding. noise makes another photo of the same person."""
    base = np.random.default_rng(seed).normal(size=128)
    base = base / np.linalg.norm(base)
    if noise:
        extra = np.random.default_rng(1000 + variant).normal(size=128)
        base = base + noise * extra / np.linalg.norm(extra)
    return (base / np.linalg.norm(base)).astype(np.float32)


def photo(*people: tuple[int, float]) -> bytes:
    """A blank picture whose first pixels encode who fake_faces should find in it."""
    image = np.full((200, 200, 3), 128, np.uint8)
    for i, (seed, noise) in enumerate(people):
        image[i * 8 : i * 8 + 8, :8] = (seed, int(noise * 100), 255)
    ok, data = cv2.imencode(".png", image)
    assert ok
    return data.tobytes()


@pytest.fixture
def fake_faces(monkeypatch):
    """Replace the neural networks, so the tests need no model files and no photos of real people."""

    def find(image):
        found = []
        for i in range(10):
            seed, noise, mark = (int(v) for v in image[i * 8 + 3, 3])
            if mark == 255:
                found.append(faces.Face((50, 50, 80, 80), person(seed, noise / 100, seed + noise), 0.9, []))
        return found

    monkeypatch.setattr(faces, "find_faces", find)


@pytest.fixture
def media() -> Path:
    from trinetra.config import get_settings

    return get_settings().media_dir
