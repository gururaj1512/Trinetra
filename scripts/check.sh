#!/usr/bin/env bash
# Run every check. The independent parts run at the same time.
set -uo pipefail
cd "$(dirname "$0")/.."
[ -x backend/.venv/bin/pytest ] || backend/.venv/bin/python -m pip install --quiet -r backend/requirements-dev.txt
pids=()
(cd backend && .venv/bin/ruff check . && .venv/bin/pytest -q tests/test_api.py tests/test_assistant.py tests/test_crowd.py tests/test_accounts.py tests/test_calls.py tests/test_incidents.py tests/test_live_sources.py tests/test_lost_found_with_models.py) & pids+=($!)
(cd backend && .venv/bin/pytest -q tests/test_footage_with_models.py) & pids+=($!)
(cd backend && .venv/bin/pytest -q tests/test_vision_with_models.py) & pids+=($!)
(cd web && npm run --silent lint && npm run --silent test && npm run --silent build) & pids+=($!)
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
[ "$status" = 0 ] && echo "All checks passed." || echo "Some checks failed."
exit "$status"
