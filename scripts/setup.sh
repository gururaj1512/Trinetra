#!/usr/bin/env bash
# Prepare Trinetra on macOS or Linux. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")/.."

for name in python3.12 python3.13 python3.14; do
  if command -v "$name" >/dev/null; then PYTHON=$name; break; fi
done
[ -n "${PYTHON:-}" ] || { echo "Python 3.12, 3.13 or 3.14 is needed."; exit 1; }
command -v npm >/dev/null || { echo "Node.js 22 or newer is needed."; exit 1; }

if [ ! -f .env ]; then
  "$PYTHON" - <<'PY'
import os, secrets
text = open(".env.example").read()
for name, size in (("SECRET_KEY", 32), ("ADMIN_PASSWORD", 9), ("MEDICAL_PASSWORD", 9)):
    text = text.replace(f"TRINETRA_{name}=\n", f"TRINETRA_{name}={secrets.token_urlsafe(size)}\n")
with os.fdopen(os.open(".env", os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "w") as file:
    file.write(text)
PY
  echo "Created .env with random staff passwords."
fi

[ -d backend/.venv ] || "$PYTHON" -m venv backend/.venv
backend/.venv/bin/python -m pip install --quiet --disable-pip-version-check -r backend/requirements.txt
(cd backend && .venv/bin/python -m app.vision.models)
(cd web && npm ci --no-audit --no-fund && npm run build)
echo "Ready. Start with: scripts/start.sh"
