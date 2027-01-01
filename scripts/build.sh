#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
.venv/bin/python scripts/check_environment.py
bash scripts/types.sh
npm run build
