# Verification record

Verified locally on 12 October 2026 with the project-local standard CPython **3.14.8** environment.

| Verification | Result |
|---|---|
| Python version, `.venv` prefix, interpreter location and isolation | Passed |
| Locked setup (`scripts/setup.sh`, `uv.lock`, `npm ci`) | Passed |
| pytest | **66 passed** |
| Vitest | **26 passed** |
| Playwright with installed Chrome | **12 workflows passed** |
| OpenAPI contract generation and strict TypeScript compilation | Passed |
| Production Vite build | Passed |
| Documented localhost launch; frontend HTTP response | Passed, HTTP 200 |
| Source catalog | **289 unique cT units mapped** |
| Original source digest | Matched recorded SHA-256 |
| npm audit | No findings after dependency updates; final runtime audit clean |

The Python environment used FastAPI 0.143.0, Pydantic 2.14.1, Uvicorn 0.54.0 and pytest 9.1.1. The frontend used Vite 7.3.7 and Vitest 4.1.11. Complete exact package versions are recorded in the lockfiles. The Python suite reports one dependency deprecation notice about Starlette's httpx TestClient adapter; the API tests pass.

The browser workflows verify exploration, keyboard movement/rotation/deletion, property retention on palette return, native download, saving and refresh recovery, stale analysis suppression, all eight lessons completed through the editors, penalties and hints, authoring/capture/preview, permission locks, legacy ZIP export/import, atomic malformed-import failure, backend outage/reconnection without changing scores, responsive sizing, pointer resizing, touch dragging, keyboard terminal wiring, and recovery of a recent draft after creating another project.

The navigation regression verifies Learn → Explore → Author → Learn during an unfinished tutorial, independent authoring autosave, preserved student diagrams/hints/scores, protected tutorial snapshots, editing permissions scoped to Learn, and refresh restoring the selected tab. The rebuilt app was also reloaded in the existing localhost browser tab and Learn → Explore was verified directly.

Editor controls regressions verify removing individual components and their attached wires, individual wires and junctions, and individual AVOW boxes, leaving other items intact; saved deletions survive refresh. Tutorial locks and deletion using touch are covered. Header bounding boxes stay unchanged through unsaved, saving, saved, and offline status updates at 1440, 1024, 780, and 390 pixels. The updated controls are visible in [editor-controls.png](editor-controls.png).

The resistance-field regression adds R2 through Ri with unknown resistance, verifies that the circuit's `?` agrees with the field's `Unknown` placeholder, and checks that focus/blur leaves values unknown. Entering a number, switching between known and unknown components, explicitly toggling unknown resistance, and refresh recovery keep the field and circuit synchronized. See [unknown-resistance.png](unknown-resistance.png).

Python fixtures independently cover source-backed file examples, topology errors and source-free loops, all four consistency checks and their flag combinations, tolerance boundaries, reversed terminals, fractional values, scoring/exhaustion/skip/quit, submission timing, concurrent event rejection, SQLite restart recovery and future schema protection, Unicode export failures, line endings, multiline length prefixes, missing companions, and malformed records. Geometry tests check each held property under scale changes, obstacles and bounds, including the original minimum power.

The saved preview is [avow-web-preview.png](avow-web-preview.png).

Compatibility is established against supplied source semantics and Technical Notes examples, rather than comparison to a running cT binary. The eight lessons are new content. Exact undocumented runtime behavior and the unavailable original lesson collection are excluded as agreed. Legacy exports preserve the original data model; native-only course metadata and reference solutions require a native backup, as explained by the export notice.
