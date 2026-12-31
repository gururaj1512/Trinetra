#!/usr/bin/env bash
# Develop: the server restarts and the web page updates when a file changes. Ctrl+C stops both.
# --demo uses a separate database with invented records and one account for each role.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
[ -x backend/.venv/bin/uvicorn ] || { echo "Run scripts/setup.sh first."; exit 1; }

if [ "${1:-}" = "--demo" ]; then
  export TRINETRA_DATA_DIR="$root/backend/data/demo"
  if [ ! -f "$TRINETRA_DATA_DIR/trinetra.db" ]; then
    mkdir -p "$TRINETRA_DATA_DIR"
    [ -e "$TRINETRA_DATA_DIR/models" ] || ln -s ../models "$TRINETRA_DATA_DIR/models"
    (cd backend && .venv/bin/python -m app.seed_demo --password demo-pass-1)
  fi
  echo "Demo sign-in: pilgrim@demo.example, volunteer@..., medical@..., control@... or admin@demo.example"
  echo "Password: demo-pass-1. Start again from zero: rm -r backend/data/demo"
fi

port=${PORT:-8000}
trap 'kill 0' EXIT
(cd backend && exec .venv/bin/uvicorn app.main:app --port "$port" --reload --reload-dir app) &
echo "Open http://localhost:5174"
cd web && TRINETRA_API="http://127.0.0.1:$port" npm run --silent dev
