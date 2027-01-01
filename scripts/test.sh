#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
.venv/bin/python scripts/check_environment.py
.venv/bin/python -m pytest
npm test
bash scripts/build.sh
npm run test:e2e
