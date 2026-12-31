"""The model files Trinetra uses, where they come from, and how to verify them."""

import hashlib
import os
from dataclasses import dataclass
from pathlib import Path

import httpx

from ..config import get_settings
from .runtime import ModelMissingError


@dataclass(frozen=True)
class ModelFile:
    filename: str
    url: str
    sha256: str
    license: str


_ZOO = "https://github.com/opencv/opencv_zoo/raw/main/models"
_HF = "https://huggingface.co"
_YOLOX = "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0"

MODELS: dict[str, ModelFile] = {
    "face_detector": ModelFile(
        "face_detection_yunet_2023mar.onnx",
        f"{_ZOO}/face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
        "MIT",
    ),
    "face_embedder": ModelFile(
        "face_recognition_sface_2021dec.onnx",
        f"{_ZOO}/face_recognition_sface/face_recognition_sface_2021dec.onnx",
        "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79",
        "Apache-2.0",
    ),
    "person_detector": ModelFile(
        "yolox_s.onnx",
        f"{_YOLOX}/yolox_s.onnx",
        "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063",
        "Apache-2.0",
    ),
    "crowd_density": ModelFile(
        "dmcount.onnx",
        f"{_HF}/mlboydaisuke/DM-Count-Crowd-OpenVINO/resolve/main/dmcount.onnx",
        "3e5a6c65a35f68f3115b23483f07cd7f0c1e7ad3c87db39638f1184852d96197",
        "MIT",
    ),
    "weapon_detector": ModelFile(
        "owlvit_quantized.onnx",
        f"{_HF}/Xenova/owlvit-base-patch32/resolve/main/onnx/model_quantized.onnx",
        "06af49bd5db977936bcddad2b45d0031072673517579d15b8cb42bf015a94156",
        "Apache-2.0",
    ),
    "scene_classifier": ModelFile(
        "clip_vision_quantized.onnx",
        f"{_HF}/Xenova/clip-vit-base-patch32/resolve/main/onnx/vision_model_quantized.onnx",
        "583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299",
        "MIT",
    ),
}


def _digest(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def model_path(name: str) -> Path:
    path = get_settings().models_dir / MODELS[name].filename
    if not path.exists():
        raise ModelMissingError(
            f"Model '{name}' is not installed. Run: python -m app.vision.models"
        )
    return path


def missing_models() -> list[str]:
    folder = get_settings().models_dir
    return [name for name, spec in MODELS.items() if not (folder / spec.filename).exists()]


def download_models() -> None:
    folder = get_settings().models_dir
    for name, spec in MODELS.items():
        target = folder / spec.filename
        if target.exists() and _digest(target) == spec.sha256:
            print(f"ok        {name}")
            continue
        partial = target.with_suffix(".part")
        print(f"download  {name} ({spec.license})")
        with httpx.stream("GET", spec.url, follow_redirects=True, timeout=120) as response:
            response.raise_for_status()
            with partial.open("wb") as handle:
                for chunk in response.iter_bytes(1 << 20):
                    handle.write(chunk)
        if _digest(partial) != spec.sha256:
            partial.unlink()
            raise SystemExit(f"Checksum mismatch for {name}; the download was discarded.")
        os.replace(partial, target)


if __name__ == "__main__":
    download_models()
