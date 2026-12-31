"""Create .env with random staff passwords. Extra NAME=value arguments replace or add settings."""

import os
import secrets
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
values = {f"TRINETRA_{name}": secrets.token_urlsafe(size)
          for name, size in (("SECRET_KEY", 32), ("ADMIN_PASSWORD", 9), ("MEDICAL_PASSWORD", 9))}
values |= dict(argument.split("=", 1) for argument in sys.argv[1:])

lines = (root / ".env.example").read_text().splitlines()
for number, line in enumerate(lines):
    name = line.split("=", 1)[0]
    if name in values:
        lines[number] = f"{name}={values.pop(name)}"
lines += [f"{name}={value}" for name, value in values.items()]
# O_EXCL never overwrites an existing file, and only the owner may read the new one.
with os.fdopen(os.open(root / ".env", os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "w") as file:
    file.write("\n".join(lines) + "\n")
