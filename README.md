# AVOW Web

A standalone local replacement for AVOW Tutor, with React, TypeScript and SVG editors and a Python 3.14/FastAPI engine. It uses the supplied cT source, manual and technical notes as its behavioral specification. The original files are preserved. No cT interpreter or tutorial loader is used.

## Start

The workspace is already provisioned with **CPython 3.14.8 in `.venv`**, using a workspace-managed interpreter under `.python`. Node.js 24 is used for the frontend.

```bash
cd /Users/yingzhang/Documents/AVOW
bash scripts/start.sh
```

Open **http://127.0.0.1:9443**. The launch command builds the frontend and serves everything from FastAPI. Stop with Ctrl+C. The application requires no network connection after setup; fonts are bundled locally.

On a fresh checkout, install Node.js 22.12+ or 24, then run:

```bash
bash scripts/setup.sh
bash scripts/start.sh
```

Setup downloads project-local uv and standard CPython 3.14.8, creates `.venv`, and installs from `uv.lock` and `package-lock.json`. It does not install Python or uv globally. All Python development, server and test commands use `.venv/bin/python`. Environment validation checks the Python version, local interpreter location, virtual environment prefix and isolation from system packages.

## Work in the studio

- **Explore:** starts with a correct mixed circuit. Add components or boxes from the palettes; drag to move; use the property panel for values, dimensions and constraints. Click two terminals to connect them. Double-click a wire to insert a junction. Select a wire or junction and Delete to remove it. Deleting a two-wire junction reconnects its remaining ends.
- **Learn:** eight newly authored introductory exercises cover a single resistor, series, parallel, mixed circuits, source modes, a power constraint, repairing an inconsistency, and a numerical answer. Start the course or select an exercise. Submit, reveal hints, retry, skip, quit and review results. Switch to Explore or Author at any time; return to Learn to resume with the same diagram, hints and score. Refresh restores your selected tab and preserves the active run. Exercise timing continues while you use other tabs. Quit the current tutorial before opening another project or previewing a different exercise.
- **Author:** edit course and exercise text, checks, answers, hints, feedback and permissions; add, reorder or delete exercises. **Capture starting diagrams** explicitly saves the current workspace into the exercise. Reference solutions can be loaded or captured separately. Preview runs a copy, protecting the authored starting state.

Select circuit or AVOW items with Tab or the pointer. Arrow keys move selected items, R rotates circuit components, and Delete returns components or boxes to the palette. Wiring terminals support Enter/Space. Pointer events support touch dragging and resizing; palette buttons also work by tapping.

Each editor toolbar has **Delete selected** to remove just its selected item, and **Clear all** to clear that editor. Deleting a component also removes its attached wires and keeps its settings in the palette. The header mode switcher stays in place as the save status changes.

The circuit editor supports fixed resistors, variable resistors, diodes and constant voltage/current sources. As in AVOW Tutor, diodes are diagram components; this is a representation and consistency tutor, not a nonlinear electrical simulator. R9/Ri retains the original internal-resistor type restriction.

An AVOW box uses height for voltage, width for current, slope for resistance and area for power. Hold one property at a time. The editor fits boxes against boundaries and collisions while retaining that property. Model coordinates remain independent of window size. Held voltage/current boundaries determine whether completeness requires the whole available axis extent.

## Save and import

Changes autosave after a short pause. The status in the header distinguishes saved work, unsaved changes and browser-only drafts. **Open** lists local SQLite projects. **Save a copy** downloads a self-contained `.avow.json` backup including diagrams, tutorial starting states, reference solutions and display settings. Tutorial runs and scores are stored separately in SQLite; results can be downloaded as JSON.

Import `.avow.json`, `.cct`, `.avo`, `.tut`, or a legacy tutorial ZIP. For `.tut`, select its companion files together, or use a ZIP containing `tutorial.tut`, `cct/<label>.cct`, and `avow/<label>.avo`. Missing companions and malformed input are reported before the current project changes.

Legacy exports use MacRoman text, CR line endings, the original coordinate transformation, constraint codes and tutorial flags. Unsupported characters produce an explicit export error. Legacy tutorials store one text block whose first line is the question and whose remaining lines are hints; multiline modern questions follow that convention on import. The legacy format has no fields for course titles/descriptions, reference solutions, native identifiers for exercises, or display settings. Keep the native backup to retain these. The UI explains this when exporting a legacy bundle. Circuit wire IDs are regenerated on legacy import; terminal identity and connectivity are preserved. Junction indices are canonicalized within the original available slots.

Educational errors, including incomplete rectangles, unknown resistance and incorrect connections, can be saved. If the API becomes unavailable while the page is open, editing and browser recovery continue, checks and scoring are disabled, and saving resumes when the API returns. Opening or refreshing the page itself requires the frontend to be served (the app is not an installed PWA).

Local data lives in `.data/avow.sqlite`. Copy that file while the server is stopped to back up all projects and tutorial runs. Browser drafts live in localStorage for this localhost origin. `AVOW_DB` may select another SQLite path.

## Public VPS deployment

For public hosting behind Nginx without user accounts, set `AVOW_PUBLIC_MODE=1`. In public mode:

- Each browser receives an `HttpOnly; SameSite=Lax; Secure` session cookie (`avow_session`) isolating its saved projects and tutorial runs in SQLite.
- Public `/docs`, `/redoc`, and `/openapi.json` endpoints are disabled.
- Defaults cap storage and uploads (`AVOW_MAX_PROJECTS_PER_OWNER=20`, `AVOW_MAX_RUNS_PER_OWNER=50`, `AVOW_MAX_TOTAL_PROJECTS=5000`, `AVOW_MAX_TOTAL_RUNS=10000`, `AVOW_TTL_DAYS=30`, `AVOW_MAX_IMPORT_BYTES=5000000`). Set `AVOW_SECURE_COOKIE=0` only when testing public mode over plain HTTP.
- Built frontend assets and API requests use relative URLs (`./assets/...`, `./api/v1/...`), so the same build works both at `/` and under a reverse-proxied subpath like `/AVOW/` (set `AVOW_BASE_PATH=/AVOW` to scope the session cookie to that subpath).

See [deploy/avow.service](deploy/avow.service) and [deploy/nginx.conf](deploy/nginx.conf) for ready-to-adapt `systemd` and Nginx templates. Keep Uvicorn bound to `127.0.0.1:9443` with `--workers 1` behind TLS.

## Development and verification

```bash
bash scripts/dev.sh        # Vite localhost:5173; API localhost:9443, hot reload
bash scripts/types.sh      # regenerate TypeScript types from FastAPI OpenAPI
bash scripts/build.sh      # environment validation, contracts, type check, Vite build
bash scripts/test.sh       # pytest, Vitest, build and Playwright
```

Playwright uses installed Google Chrome on macOS when available; otherwise install its bundled browser with `npx playwright install chromium`. Tests launch a separate server on port 8011 and use `.data/e2e.sqlite`, leaving the normal application database intact.

Source-derived fixtures reproduce the circuit, AVOW and tutorial examples in Technical Notes figures 4–6. They are separate format examples, not a matching circuit/AVOW solution pair. Additional topology and scoring fixtures verify correct series, parallel and mixed diagrams, all check flag combinations, resistance tolerance, terminal reversals, scoring, timing, legacy conversions and restart persistence. Browser tests build and complete every starter lesson through the real editors, author and preview a lesson, import/export files, verify stale-response handling, test offline recovery and inspect responsive resizing.

See [the behavioral specification](docs/behavioral-specification.md), [the complete 289-unit source map](docs/source-unit-map.csv), and [verification notes](docs/verification.md). The source map records functional replacements, not line-for-line translation. A cT runtime, the unavailable original lesson collection, ReMIS-CL, classroom management and public hosting are outside this implementation.

## Structure

```text
backend/models.py       Pydantic contracts and capacity limits
backend/domain.py       circuit topology, AVOW grid and four consistency checks
backend/tutorial.py     scoring, timing, permissions and run transitions
backend/legacy.py       original file parsers and exporters
backend/storage.py      SQLite documents and schema version
backend/lessons.py      eight new exercises and reference solutions
backend/app.py          /api/v1 endpoints and built frontend serving
frontend/App.tsx        editors, tutor, authoring, files and draft recovery
frontend/geometry.ts    constraints, collision fitting and circuit manipulation
frontend/api-types.ts   generated OpenAPI contracts
tests/                  Python reference tests and legacy fixtures
e2e/                    complete browser workflows
```

The Python environment follows the [Python 3.14 venv specification](https://docs.python.org/3.14/library/venv.html). The locked FastAPI/Pydantic versions run successfully under that interpreter; [FastAPI release notes](https://fastapi.tiangolo.com/release-notes/) document its compatibility changes.
