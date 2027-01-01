#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tools .python .cache/uv
export UV_PYTHON_INSTALL_DIR="$PWD/.python"
export UV_CACHE_DIR="$PWD/.cache/uv"
export UV_MANAGED_PYTHON=1
if [ ! -x .tools/uv ]; then
  curl --fail --location --silent --show-error https://astral.sh/uv/0.13.0/install.sh -o .cache/install-uv.sh
  UV_UNMANAGED_INSTALL="$PWD/.tools" sh .cache/install-uv.sh
fi
.tools/uv python install 3.14.8 --no-bin
if [ ! -x .venv/bin/python ]; then
  .tools/uv venv --python 3.14.8 .venv
fi
.tools/uv sync --locked --python 3.14.8
.venv/bin/python scripts/check_environment.py
npm ci
bash scripts/types.sh
printf '\nSetup complete. Run bash scripts/start.sh\n'
