#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/build.sh
printf '\nAVOW is available at http://127.0.0.1:9443\n'
exec .venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 9443
