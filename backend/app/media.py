"""Uploads and generated images on disk."""

import secrets
from pathlib import Path

import cv2
import numpy as np
from fastapi import HTTPException, UploadFile

from .config import get_settings

VIDEO_SUFFIXES = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"}
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
MAX_IMAGE_BYTES = 15 * 1024 * 1024
MAX_PIXELS = 50_000_000


async def save_upload(file: UploadFile, allowed: set[str], folder: Path | None = None) -> Path:
    """Stream an upload to disk under a random name, enforcing the size limit."""
    settings = get_settings()
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in allowed:
        raise HTTPException(415, f"Unsupported file type. Use {', '.join(sorted(allowed))}.")
    target = (folder or settings.uploads_dir) / f"{secrets.token_hex(12)}{suffix}"
    limit, size = settings.max_upload_mb * 1024 * 1024, 0
    try:
        with target.open("wb") as handle:
            while chunk := await file.read(1 << 20):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"File is larger than {settings.max_upload_mb} MB.")
                handle.write(chunk)
        if size == 0:
            raise HTTPException(400, "The file is empty.")
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    return target


def decode_image(data: bytes) -> np.ndarray:
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Photo is larger than 15 MB.")
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None
    if image is None:
        raise HTTPException(415, "This file could not be read as an image.")
    if image.shape[0] * image.shape[1] > MAX_PIXELS:
        raise HTTPException(413, "Photo has too many pixels.")
    return image


def save_image(image: np.ndarray, folder: str, quality: int = 82) -> str:
    """Write a JPEG and return its path relative to the media folder."""
    name = f"{folder}/{secrets.token_hex(12)}.jpg"
    path = get_settings().media_dir / name
    path.parent.mkdir(parents=True, exist_ok=True)
    if not cv2.imwrite(str(path), image, [cv2.IMWRITE_JPEG_QUALITY, quality]):
        raise RuntimeError("Could not write image")
    return name


def media_path(name: str) -> Path | None:
    root = get_settings().media_dir.resolve()
    path = (root / name).resolve()
    return path if path.is_relative_to(root) and path.is_file() else None


def delete_media(*names: str | None) -> None:
    for name in names:
        if name and (path := media_path(name)):
            path.unlink(missing_ok=True)
