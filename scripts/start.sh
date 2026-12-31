#!/usr/bin/env bash
# Run the API, the workers and the built web app in one process. Ctrl+C stops it.
set -euo pipefail
cd "$(dirname "$0")/../backend"
echo "Trinetra: http://localhost:${PORT:-8000}  (first administrator: see .env)"
exec .venv/bin/uvicorn app.main:app --host "${HOST:-127.0.0.1}" --port "${PORT:-8000}"
