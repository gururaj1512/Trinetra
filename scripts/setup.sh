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
  "$PYTHON" scripts/create_env.py
  echo "Created .env with a random administrator password."
fi

[ -d backend/.venv ] || "$PYTHON" -m venv backend/.venv
backend/.venv/bin/python -m pip install --quiet --disable-pip-version-check -r backend/requirements.txt
(cd backend && .venv/bin/python -m app.vision.models)
(cd web && npm ci --no-audit --no-fund && npm run build)
echo "Ready."
echo "  scripts/start.sh        run it at http://localhost:8000"
echo "  scripts/dev.sh --demo   develop with invented records, at http://localhost:5174"
