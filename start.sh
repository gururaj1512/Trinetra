#!/usr/bin/env bash
# Runs the whole system as one process. Access logs are off because their lines contain map positions.
set -euo pipefail
cd "$(dirname "$0")/server"
exec .venv/bin/uvicorn trinetra.main:app --host "${HOST:-127.0.0.1}" --port "${PORT:-8000}" --no-access-log
