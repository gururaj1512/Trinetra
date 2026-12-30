#!/usr/bin/env bash
# Prepares Trinetra on one machine. Needs Python 3.11+ and Node 22+. No Docker.
# Use ./setup.sh --slim to delete the web build tools afterwards (saves about 250 MB).
set -euo pipefail
cd "$(dirname "$0")"

python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' || { echo "Please install Python 3.11 or newer."; exit 1; }
command -v npm >/dev/null || { echo "Please install Node.js 22 or newer."; exit 1; }

echo "1/3 Server"
[ -d server/.venv ] || python3 -m venv server/.venv
server/.venv/bin/pip install --quiet --no-cache-dir -e server

echo "2/3 Models"
server/.venv/bin/python server/scripts/download_models.py

echo "3/3 Web app"
(cd web && npm ci --no-audit --no-fund --silent && npm run build --silent)
if [ "${1:-}" = "--slim" ]; then rm -rf web/node_modules; fi

echo
echo "Ready. Create your admin account:"
echo "  (cd server && .venv/bin/python -m trinetra.cli create-user you@example.org \"Your Name\" admin)"
echo "Then start everything with ./start.sh and open http://localhost:8000"
