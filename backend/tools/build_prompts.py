"""Rebuild app/vision/prompts.npz after editing the prompts below.

Development only. Needs `pip install tokenizers` and, from
https://huggingface.co/Xenova/clip-vit-base-patch32, the files
onnx/text_model_quantized.onnx (as text.onnx) and tokenizer.json.

    python tools/build_prompts.py FOLDER_WITH_CLIP_TEXT_MODEL
"""

import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

WEAPONS = {
    "firearm": ["a photo of a handgun", "a photo of a gun", "a photo of a rifle"],
    "knife": ["a photo of a knife"],
    # Look-alikes. A box that matches one of these better is not reported.
    "other": [
        "a photo of a mobile phone", "a photo of a camera",
        "a photo of a stick", "a photo of an umbrella",
    ],
}
SCENES = {
    "fire": [
        "a photo of a building on fire", "a photo of large flames and thick smoke",
        "a photo of a tent on fire", "a photo of a fire emergency",
    ],
    "fighting": [
        "a photo of people fighting", "a photo of a violent street brawl",
        "a photo of men punching each other", "a photo of a riot",
    ],
    "calm": [
        "a photo of a crowd of people", "a photo of people walking on a street",
        "a photo of a religious gathering at a river", "a photo of a market",
        "a photo of oil lamps at a hindu ceremony",
        "a photo of a priest holding a fire lamp at night", "a photo of people dancing",
        "a photo of a street with buildings", "a photo of a person standing",
        "a photo of a landscape",
    ],
}

folder = Path(sys.argv[1])
tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json")).compile()
text_model = ort.InferenceSession(str(folder / "text.onnx"), providers=["CPUExecutionProvider"])

weapon_groups, ids = [], []
for group, prompts in WEAPONS.items():
    for prompt in prompts:
        tokens = tokenizer.encode(prompt).ids
        ids.append(tokens + [0] * (16 - len(tokens)))
        weapon_groups.append(group)
scene_groups, vectors = [], []
for group, prompts in SCENES.items():
    for prompt in prompts:
        tokens = np.array([tokenizer.encode(prompt).ids], np.int64)
        vector = text_model.run(["text_embeds"], {"input_ids": tokens})[0][0]
        vectors.append(vector / np.linalg.norm(vector))
        scene_groups.append(group)
np.savez(
    Path(__file__).parent.parent / "app" / "vision" / "prompts.npz",
    weapon_ids=np.array(ids, np.int64), weapon_groups=np.array(weapon_groups),
    scene_vectors=np.array(vectors, np.float32), scene_groups=np.array(scene_groups),
)
