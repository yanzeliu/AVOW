from pathlib import Path
import sys

root = Path(__file__).resolve().parent.parent
assert sys.version_info[:2] == (3, 14), "AVOW requires CPython 3.14"
assert sys.implementation.name == "cpython", "Use standard CPython"
assert Path(sys.prefix).resolve() == root / ".venv", "Use the project-local .venv"
assert sys.prefix != sys.base_prefix, "The virtual environment must be isolated"
assert Path(sys.base_prefix).resolve().is_relative_to(root / ".python"), (
    "The interpreter must be managed inside the workspace"
)
assert "include-system-site-packages = false" in (root / ".venv/pyvenv.cfg").read_text()
print(f"CPython {sys.version.split()[0]}; isolated environment: {sys.prefix}")
