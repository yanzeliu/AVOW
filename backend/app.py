from dataclasses import dataclass
import os
from pathlib import Path
import re
import secrets
import threading
from typing import Literal
import zipfile

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .domain import analyze, circuit_issues
from .legacy import export_avo, export_bundle, export_cct, import_files
from .lessons import starter_project
from .models import *
from .storage import DEFAULT_OWNER, QuotaExceeded, Store
from .tutorial import EventConflict, event, start_run

SESSION_COOKIE = "avow_session"
SESSION_RE = re.compile(r"^[A-Za-z0-9_-]{24,128}$")


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int | None) -> int | None:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    return max(1, int(raw))


def normalize_base_path(raw: str | None) -> str:
    if not raw or not raw.strip() or raw.strip() == "/":
        return "/"
    return "/" + raw.strip().strip("/")


@dataclass
class RuntimeConfig:
    public_mode: bool = False
    secure_cookie: bool = False
    base_path: str = "/"
    max_import_bytes: int = 20_000_000
    max_projects_per_owner: int | None = None
    max_runs_per_owner: int | None = None
    max_total_projects: int | None = None
    max_total_runs: int | None = None
    ttl_seconds: float | None = None


def load_config() -> RuntimeConfig:
    public_mode = _env_bool("AVOW_PUBLIC_MODE", False)
    base_path = normalize_base_path(os.environ.get("AVOW_BASE_PATH"))
    if not public_mode:
        return RuntimeConfig(
            public_mode=False,
            secure_cookie=False,
            base_path=base_path,
            max_import_bytes=_env_int("AVOW_MAX_IMPORT_BYTES", 20_000_000) or 20_000_000,
        )
    ttl_days = _env_int("AVOW_TTL_DAYS", 30)
    return RuntimeConfig(
        public_mode=True,
        secure_cookie=_env_bool("AVOW_SECURE_COOKIE", True),
        base_path=base_path,
        max_import_bytes=_env_int("AVOW_MAX_IMPORT_BYTES", 5_000_000) or 5_000_000,
        max_projects_per_owner=_env_int("AVOW_MAX_PROJECTS_PER_OWNER", 20),
        max_runs_per_owner=_env_int("AVOW_MAX_RUNS_PER_OWNER", 50),
        max_total_projects=_env_int("AVOW_MAX_TOTAL_PROJECTS", 5000),
        max_total_runs=_env_int("AVOW_MAX_TOTAL_RUNS", 10000),
        ttl_seconds=(ttl_days * 86400.0) if ttl_days else None,
    )


def make_store(cfg: RuntimeConfig, path=None) -> Store:
    return Store(
        path=path,
        max_projects_per_owner=cfg.max_projects_per_owner,
        max_runs_per_owner=cfg.max_runs_per_owner,
        max_total_projects=cfg.max_total_projects,
        max_total_runs=cfg.max_total_runs,
        ttl_seconds=cfg.ttl_seconds,
    )


config = load_config()
store = make_store(config)
lock = threading.RLock()


def create_app(cfg: RuntimeConfig | None = None, custom_store: Store | None = None) -> FastAPI:
    active_cfg = cfg
    active_store = custom_store

    def current_cfg() -> RuntimeConfig:
        return active_cfg if active_cfg is not None else config

    def current_store() -> Store:
        return active_store if active_store is not None else store

    is_public = current_cfg().public_mode
    api = FastAPI(
        title="AVOW Web",
        version="1.0.0",
        docs_url=None if is_public else "/docs",
        redoc_url=None if is_public else "/redoc",
        openapi_url=None if is_public else "/openapi.json",
    )

    def resolve_owner(request: Request, response: Response) -> str:
        c = current_cfg()
        if not c.public_mode:
            return DEFAULT_OWNER
        existing = request.cookies.get(SESSION_COOKIE, "")
        if SESSION_RE.fullmatch(existing):
            return existing
        token = secrets.token_urlsafe(32)
        response.set_cookie(
            key=SESSION_COOKIE,
            value=token,
            httponly=True,
            samesite="lax",
            secure=c.secure_cookie,
            max_age=int(c.ttl_seconds or 30 * 86400),
            path=normalize_base_path(c.base_path),
        )
        return token

    def get_doc(table: str, key: str, owner: str):
        try:
            return current_store().get(table, key, owner=owner)
        except KeyError:
            raise HTTPException(404, "Document not found")

    def save_project_for(key: str, p: Project, owner: str) -> Project:
        if key != p.id:
            raise HTTPException(422, "Project identifier mismatch")
        s = current_store()
        with lock:
            try:
                existing = s.get("projects", key, owner=owner)
                if existing.revision > p.revision:
                    raise HTTPException(
                        409,
                        "A newer project has already been saved. Export your draft before reloading.",
                    )
            except KeyError:
                pass
            try:
                s.save(p, owner=owner)
            except QuotaExceeded as e:
                raise HTTPException(422, str(e))
        return p

    @api.get("/api/v1/health")
    def health():
        return {
            "status": "ok",
            "schema_version": 1,
            "public_mode": current_cfg().public_mode,
        }

    @api.get("/api/v1/starter", response_model=Project)
    def starter(owner: str = Depends(resolve_owner)):
        _ = owner
        return starter_project()

    @api.get("/api/v1/projects")
    def projects(owner: str = Depends(resolve_owner)):
        return current_store().projects(owner=owner)

    @api.get("/api/v1/projects/{key}", response_model=Project)
    def project(key: str, owner: str = Depends(resolve_owner)):
        return get_doc("projects", key, owner)

    @api.put("/api/v1/projects/{key}", response_model=Project)
    def save_project(key: str, p: Project, owner: str = Depends(resolve_owner)):
        return save_project_for(key, p, owner)

    @api.delete("/api/v1/projects/{key}")
    def delete_project(key: str, owner: str = Depends(resolve_owner)):
        current_store().delete(key, owner=owner)
        return {"deleted": key}

    @api.post("/api/v1/analyze/avow", response_model=AnalysisResult)
    def check_avow(req: AnalysisRequest):
        return analyze(req)

    @api.post("/api/v1/analyze/circuit", response_model=AnalysisResult)
    def check_circuit(req: AnalysisRequest):
        issues = circuit_issues(req.circuit)
        return AnalysisResult(
            revision=req.revision,
            passed=not issues,
            failed_check="circuit" if issues else None,
            issues=issues,
        )

    @api.post("/api/v1/runs", response_model=TutorialRun)
    def run_start(req: RunStart, owner: str = Depends(resolve_owner)):
        try:
            with lock:
                run = start_run(req)
                save_project_for(req.project.id, req.project, owner)
                current_store().save(run, owner=owner)
                return run
        except (ValueError, QuotaExceeded) as e:
            raise HTTPException(422, str(e))

    @api.get("/api/v1/runs/{key}", response_model=TutorialRun)
    def run_get(key: str, owner: str = Depends(resolve_owner)):
        return get_doc("runs", key, owner)

    @api.post("/api/v1/runs/{key}/events", response_model=TutorialRun)
    def run_event(key: str, ev: RunEvent, owner: str = Depends(resolve_owner)):
        with lock:
            try:
                run = event(get_doc("runs", key, owner), ev)
                current_store().save(run, owner=owner)
                return run
            except EventConflict as e:
                raise HTTPException(409, str(e))
            except (ValueError, QuotaExceeded) as e:
                raise HTTPException(422, str(e))

    @api.post("/api/v1/import", response_model=Project)
    async def import_project(
        files: list[UploadFile] = File(...),
        base: str = Form(""),
        owner: str = Depends(resolve_owner),
    ):
        _ = owner
        max_bytes = current_cfg().max_import_bytes
        limit_mb = f"{max_bytes / 1_000_000:g} MB"
        try:
            if len(files) > 150:
                raise ValueError("Too many files selected")
            uploads = [(f.filename or "", await f.read(max_bytes + 1)) for f in files]
            if sum(len(data) for _, data in uploads) > max_bytes:
                raise ValueError(f"Import is limited to {limit_mb}")
            return import_files(
                uploads,
                Project.model_validate_json(base) if base else None,
                max_bytes=max_bytes,
            )
        except (ValueError, KeyError, IndexError, zipfile.BadZipFile, UnicodeError) as e:
            raise HTTPException(422, str(e))

    @api.post("/api/v1/export/{format}")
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
        api.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @api.get("/", include_in_schema=False)
        def index():
            return FileResponse(dist / "index.html")

    return api


app = create_app()
