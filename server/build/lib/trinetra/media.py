"""Uploads and stored pictures. Pictures show real people, so every one is served behind a login."""

import secrets
from pathlib import Path

import cv2
import numpy as np
from fastapi import HTTPException, UploadFile

from .config import get_settings

CHUNK = 1024 * 1024
MAX_PIXELS_SIDE = 2560


async def save_upload(upload: UploadFile) -> Path:
    """Stream an upload to disk so that a large video never sits in memory."""
    settings = get_settings()
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    path = settings.upload_dir / secrets.token_hex(12)
    size = 0
    try:
        with path.open("wb") as target:
            while chunk := await upload.read(CHUNK):
                size += len(chunk)
                if size > settings.max_upload_mb * CHUNK:
                    raise HTTPException(413, f"Files can be at most {settings.max_upload_mb} MB.")
                target.write(chunk)
        if size == 0:
            raise HTTPException(400, "The file is empty.")
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return path


async def read_image(upload: UploadFile, max_mb: int = 15) -> np.ndarray:
    data = await upload.read(max_mb * CHUNK + 1)
    if len(data) > max_mb * CHUNK:
        raise HTTPException(413, f"Photos can be at most {max_mb} MB.")
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None
    if image is None:
        raise HTTPException(400, f"{upload.filename or 'The file'} is not a photo we can read.")
    return shrink(image)


def shrink(image: np.ndarray, side: int = MAX_PIXELS_SIDE) -> np.ndarray:
    scale = side / max(image.shape[:2])
    if scale >= 1:
        return image
    return cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)


def save_image(image: np.ndarray, quality: int = 85) -> str:
    folder = get_settings().media_dir
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_urlsafe(18)}.jpg"
    cv2.imwrite(str(folder / name), image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return name


def encode_jpeg(image: np.ndarray, quality: int = 75) -> bytes:
    return cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])[1].tobytes()


def delete_image(name: str | None) -> None:
    if name:
        (get_settings().media_dir / Path(name).name).unlink(missing_ok=True)
