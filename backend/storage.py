import json
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from .models import Project, TutorialRun

SCHEMA_VERSION = 2
DEFAULT_OWNER = "local"


class QuotaExceeded(ValueError):
    pass


class Store:
    def __init__(
        self,
        path=None,
        *,
        max_projects_per_owner: int | None = None,
        max_runs_per_owner: int | None = None,
        max_total_projects: int | None = None,
        max_total_runs: int | None = None,
        ttl_seconds: float | None = None,
    ):
        self.path = Path(path or os.environ.get("AVOW_DB", ".data/avow.sqlite"))
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.max_projects_per_owner = max_projects_per_owner
        self.max_runs_per_owner = max_runs_per_owner
        self.max_total_projects = max_total_projects
        self.max_total_runs = max_total_runs
        self.ttl_seconds = ttl_seconds
        self._last_prune = 0.0
        with self.connect() as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version > SCHEMA_VERSION:
                raise RuntimeError(
                    f"Unsupported AVOW database schema version: {version}"
                )
            if version == 0:
                self._create_v2(db)
            elif version == 1:
                self._migrate_v1_to_v2(db)
        if self.ttl_seconds is not None:
            self.prune()

    def _create_v2(self, db: sqlite3.Connection):
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS projects (
                owner TEXT NOT NULL,
                id TEXT NOT NULL,
                name TEXT NOT NULL,
                document TEXT NOT NULL,
                updated REAL NOT NULL,
                PRIMARY KEY (owner, id)
            );
            CREATE INDEX IF NOT EXISTS idx_projects_owner_updated
                ON projects (owner, updated DESC);
            CREATE INDEX IF NOT EXISTS idx_projects_updated
                ON projects (updated);
            CREATE TABLE IF NOT EXISTS runs (
                owner TEXT NOT NULL,
                id TEXT NOT NULL,
                document TEXT NOT NULL,
                updated REAL NOT NULL,
                PRIMARY KEY (owner, id)
            );
            CREATE INDEX IF NOT EXISTS idx_runs_owner_updated
                ON runs (owner, updated DESC);
            CREATE INDEX IF NOT EXISTS idx_runs_updated
                ON runs (updated);
            PRAGMA user_version=2;
            """
        )

    def _migrate_v1_to_v2(self, db: sqlite3.Connection):
        db.execute("ALTER TABLE projects RENAME TO projects_v1")
        db.execute("ALTER TABLE runs RENAME TO runs_v1")
        self._create_v2(db)
        for row in db.execute("SELECT id, document, updated FROM projects_v1"):
            try:
                name = str(json.loads(row["document"]).get("name") or "Untitled exploration")[:200]
            except Exception:
                name = "Untitled exploration"
            db.execute(
                "INSERT INTO projects (owner, id, name, document, updated) VALUES (?, ?, ?, ?, ?)",
                (DEFAULT_OWNER, row["id"], name, row["document"], row["updated"]),
            )
        for row in db.execute("SELECT id, document, updated FROM runs_v1"):
            db.execute(
                "INSERT INTO runs (owner, id, document, updated) VALUES (?, ?, ?, ?)",
                (DEFAULT_OWNER, row["id"], row["document"], row["updated"]),
            )
        db.execute("DROP TABLE projects_v1")
        db.execute("DROP TABLE runs_v1")

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def prune(self, now: float | None = None):
        if self.ttl_seconds is None:
            return
        ts = time.time() if now is None else now
        cutoff = ts - self.ttl_seconds
        with self.connect() as db:
            db.execute("DELETE FROM projects WHERE updated < ?", (cutoff,))
            db.execute("DELETE FROM runs WHERE updated < ?", (cutoff,))
        self._last_prune = ts

    def save(self, obj, owner: str = DEFAULT_OWNER, *, now: float | None = None):
        ts = time.time() if now is None else now
        if self.ttl_seconds is not None and (
            now is not None or ts - self._last_prune >= 300
        ):
            self.prune(ts)
        is_project = isinstance(obj, Project)
        table = "projects" if is_project else "runs"
        max_per_owner = (
            self.max_projects_per_owner if is_project else self.max_runs_per_owner
        )
        max_total = self.max_total_projects if is_project else self.max_total_runs
        with self.connect() as db:
            exists = (
                db.execute(
                    f"SELECT 1 FROM {table} WHERE owner=? AND id=?",
                    (owner, obj.id),
                ).fetchone()
                is not None
            )
            if not exists:
                if max_per_owner is not None:
                    count = db.execute(
                        f"SELECT COUNT(*) FROM {table} WHERE owner=?", (owner,)
                    ).fetchone()[0]
                    if count >= max_per_owner:
                        kind = "saved projects" if is_project else "tutorial runs"
                        raise QuotaExceeded(
                            f"Limit of {max_per_owner} {kind} reached for this browser session. Delete an older item or download a backup."
                        )
                if max_total is not None:
                    total = db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
                    if total >= max_total:
                        overflow = total - max_total + 1
                        db.execute(
                            f"DELETE FROM {table} WHERE rowid IN (SELECT rowid FROM {table} ORDER BY updated ASC LIMIT ?)",
                            (overflow,),
                        )
            if is_project:
                db.execute(
                    "INSERT INTO projects (owner, id, name, document, updated) VALUES (?,?,?,?,?) "
                    "ON CONFLICT(owner, id) DO UPDATE SET name=excluded.name, document=excluded.document, updated=excluded.updated",
                    (owner, obj.id, obj.name, obj.model_dump_json(), ts),
                )
            else:
                db.execute(
                    "INSERT INTO runs (owner, id, document, updated) VALUES (?,?,?,?) "
                    "ON CONFLICT(owner, id) DO UPDATE SET document=excluded.document, updated=excluded.updated",
                    (owner, obj.id, obj.model_dump_json(), ts),
                )

    def get(self, table, key, owner: str = DEFAULT_OWNER):
        with self.connect() as db:
            row = db.execute(
                f"SELECT document FROM {table} WHERE owner=? AND id=?", (owner, key)
            ).fetchone()
        if row is None:
            raise KeyError(key)
        return (Project if table == "projects" else TutorialRun).model_validate_json(
            row[0]
        )

    def projects(self, owner: str = DEFAULT_OWNER):
        with self.connect() as db:
            rows = db.execute(
                "SELECT id, name, updated FROM projects WHERE owner=? ORDER BY updated DESC",
                (owner,),
            ).fetchall()
        return [
            {"id": r["id"], "name": r["name"], "updated": r["updated"]} for r in rows
        ]

    def delete(self, key, owner: str = DEFAULT_OWNER):
        with self.connect() as db:
            db.execute("DELETE FROM projects WHERE owner=? AND id=?", (owner, key))
