"""Download the open models Trinetra uses (about 59 MB) and check their SHA-256 sums.

Run from the server folder: python scripts/download_models.py
"""

import hashlib
import sys
import urllib.request
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent / "models"
ZOO = "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models"
MODELS = {
    # People detection. YOLOX, Apache-2.0.
    "yolox_tiny.onnx": (
        "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.onnx",
        "427cc366d34e27ff7a03e2899b5e3671425c262ea2291f88bb942bc1cc70b0f7",
    ),
    # Face detection. YuNet, MIT.
    "face_detection_yunet_2023mar.onnx": (
        f"{ZOO}/face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    ),
    # Face matching. SFace, Apache-2.0.
    "face_recognition_sface_2021dec.onnx": (
        f"{ZOO}/face_recognition_sface/face_recognition_sface_2021dec.onnx",
        "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79",
    ),
}


def checksum(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def main() -> int:
    FOLDER.mkdir(exist_ok=True)
    for name, (url, expected) in MODELS.items():
        path = FOLDER / name
        if path.exists() and checksum(path) == expected:
            print(f"ok        {name}")
            continue
        print(f"download  {name}")
        partial = path.with_suffix(".part")
        urllib.request.urlretrieve(url, partial)
        if checksum(partial) != expected:
            partial.unlink()
            print(f"The download of {name} does not match its checksum. Please try again.", file=sys.stderr)
            return 1
        partial.replace(path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
