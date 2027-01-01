import threading
import zipfile
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.responses import Response, FileResponse
from fastapi.staticfiles import StaticFiles

from .models import *
from .domain import analyze, circuit_issues
from .lessons import starter_project
from .storage import Store
from .tutorial import start_run, event, EventConflict
from .legacy import import_files, export_cct, export_avo, export_bundle

app = FastAPI(title="AVOW Web", version="1.0.0")
store = Store()
lock = threading.RLock()


def get(table, key):
    try:
        return store.get(table, key)
    except KeyError:
        raise HTTPException(404, "Document not found")


@app.get("/api/v1/health")
def health():
    return {"status": "ok", "schema_version": 1}


@app.get("/api/v1/starter", response_model=Project)
def starter():
    return starter_project()


@app.get("/api/v1/projects")
def projects():
    return store.projects()


@app.get("/api/v1/projects/{key}", response_model=Project)
def project(key: str):
    return get("projects", key)


@app.put("/api/v1/projects/{key}", response_model=Project)
def save_project(key: str, p: Project):
    if key != p.id:
        raise HTTPException(422, "Project identifier mismatch")
    with lock:
        try:
            existing = store.get("projects", key)
            if existing.revision > p.revision:
                raise HTTPException(
                    409,
                    "A newer project has already been saved. Export your draft before reloading.",
                )
        except KeyError:
            pass
        store.save(p)
    return p


@app.delete("/api/v1/projects/{key}")
def delete_project(key: str):
    store.delete(key)
    return {"deleted": key}


@app.post("/api/v1/analyze/avow", response_model=AnalysisResult)
def check_avow(req: AnalysisRequest):
    return analyze(req)


@app.post("/api/v1/analyze/circuit", response_model=AnalysisResult)
def check_circuit(req: AnalysisRequest):
    issues = circuit_issues(req.circuit)
    return AnalysisResult(
        revision=req.revision,
        passed=not issues,
        failed_check="circuit" if issues else None,
        issues=issues,
    )


@app.post("/api/v1/runs", response_model=TutorialRun)
def run_start(req: RunStart):
    try:
        with lock:
            run = start_run(req)
            save_project(req.project.id, req.project)
            store.save(run)
            return run
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/api/v1/runs/{key}", response_model=TutorialRun)
def run_get(key: str):
    return get("runs", key)


@app.post("/api/v1/runs/{key}/events", response_model=TutorialRun)
def run_event(key: str, ev: RunEvent):
    with lock:
        try:
            run = event(get("runs", key), ev)
            store.save(run)
            return run
        except EventConflict as e:
            raise HTTPException(409, str(e))
        except ValueError as e:
            raise HTTPException(422, str(e))


@app.post("/api/v1/import", response_model=Project)
async def import_project(files: list[UploadFile] = File(...), base: str = Form("")):
    try:
        uploads = [(f.filename or "", await f.read(20_000_001)) for f in files]
        if sum(len(data) for _, data in uploads) > 20_000_000:
            raise ValueError("Import is limited to 20 MB")
        return import_files(
            uploads, Project.model_validate_json(base) if base else None
        )
    except (ValueError, KeyError, IndexError, zipfile.BadZipFile, UnicodeError) as e:
        raise HTTPException(422, str(e))


@app.post("/api/v1/export/{format}")
def export_project(format: Literal["native", "cct", "avo", "legacy"], p: Project):
    try:
        if format == "native":
            data = p.model_dump_json(indent=2).encode()
            filename = "project.avow.json"
            mime = "application/json"
        elif format == "cct":
            data = export_cct(p.circuit)
            filename = "exploration.cct"
            mime = "application/octet-stream"
        elif format == "avo":
            data = export_avo(p.avow, p.circuit)
            filename = "exploration.avo"
            mime = "application/octet-stream"
        else:
            data = export_bundle(p)
            filename = "avow-tutorial.zip"
            mime = "application/zip"
        return Response(
            data,
            media_type=mime,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except ValueError as e:
        raise HTTPException(422, str(e))


dist = Path(__file__).resolve().parent.parent / "dist"
if dist.exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(dist / "index.html")
