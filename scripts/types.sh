#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .cache
.venv/bin/python - <<'PY'
import json
from pathlib import Path
from backend.app import app
Path('.cache/openapi.json').write_text(json.dumps(app.openapi(),indent=2))
PY
npm run types
