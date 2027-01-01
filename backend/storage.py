import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from .models import Project, TutorialRun


class Store:
    def __init__(self, path=None):
        self.path = Path(path or os.environ.get("AVOW_DB", ".data/avow.sqlite"))
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version not in (0, 1):
                raise RuntimeError(
                    f"Unsupported AVOW database schema version: {version}"
                )
            db.executescript(
                "CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, document TEXT NOT NULL, updated REAL NOT NULL); CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, document TEXT NOT NULL, updated REAL NOT NULL); PRAGMA user_version=1;"
            )

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def save(self, obj):
        table = "projects" if isinstance(obj, Project) else "runs"
        with self.connect() as db:
            db.execute(
                f"INSERT INTO {table} VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document, updated=excluded.updated",
                (obj.id, obj.model_dump_json(), time.time()),
            )

    def get(self, table, key):
        with self.connect() as db:
            row = db.execute(
                f"SELECT document FROM {table} WHERE id=?", (key,)
            ).fetchone()
        if row is None:
            raise KeyError(key)
        return (Project if table == "projects" else TutorialRun).model_validate_json(
            row[0]
        )

    def projects(self):
        with self.connect() as db:
            rows = db.execute(
                "SELECT id,document,updated FROM projects ORDER BY updated DESC"
            ).fetchall()
        return [
            {
                "id": r["id"],
                "name": Project.model_validate_json(r["document"]).name,
                "updated": r["updated"],
            }
            for r in rows
        ]

    def delete(self, key):
        with self.connect() as db:
            db.execute("DELETE FROM projects WHERE id=?", (key,))
