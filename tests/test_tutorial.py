import pytest
from backend.models import *
from backend.lessons import starter_project
from backend.tutorial import start_run, event, EventConflict
from backend.storage import Store


def send(run, action, now=110, **kw):
    return event(
        run,
        RunEvent(action=action, expected_revision=run.event_revision, **kw),
        now=now,
    )


def test_penalties_new_hints_and_frozen_submission_timing():
    p = starter_project()
    run = start_run(RunStart(project=p), now=100)
    run = send(run, "submit")
    assert run.score == 8
    run = send(run, "hint")
    assert run.score == 7 and run.hints_shown == 1
    run = send(run, "hint")
    assert run.score == 6 and run.hints_shown == 2
    run = send(run, "hint")
    assert run.score == 6 and run.hints_shown == 2
    run = send(
        run, "submit", now=120, avow=p.tutorial.exercises[0].solution_avow, revision=27
    )
    assert run.pending_completion and run.analysis.revision == 27
    run = send(run, "acknowledge", now=155)
    assert run.results[0].seconds == 20 and run.results[0].score == 6
    assert run.index == 1 and run.score == 10 and run.started_at == 155
    assert not p.tutorial.exercises[0].avow.boxes  # authored state protected


def test_zero_score_and_hint_exhaustion_advancement():
    r = start_run(RunStart(project=starter_project()), now=0)
    for _ in range(5):
        r = send(r, "submit")
    assert r.score == 0 and r.pending_completion and not r.completed
    r = send(r, "acknowledge")
    assert r.results[0].outcome == "exhausted" and r.index == 1
    p = starter_project()
    p.tutorial.exercises[0].hints = ["hint"] * 10
    r = start_run(RunStart(project=p), now=0)
    for _ in range(10):
        r = send(r, "hint")
    assert r.index == 1 and r.results[0].score == 0 and r.results[0].hints == 10


def test_skip_quit_selected_start_and_event_conflict():
    r = start_run(RunStart(project=starter_project(), index=5), now=100)
    with pytest.raises(EventConflict):
        event(r, RunEvent(action="hint", expected_revision=1))
    r = send(r, "skip", now=125)
    assert r.index == 6 and r.results[0].score == 0 and r.results[0].seconds == 25
    r = send(r, "quit", now=126)
    assert r.completed and r.results[-1].outcome == "quit" and r.results[-1].score == 0


def test_locks_and_completed_result_protection():
    p = starter_project()
    r = start_run(RunStart(project=p), now=0)
    changed = r.circuit.model_copy(deep=True)
    changed.components = []
    changed.wires = []
    with pytest.raises(ValueError, match="locked"):
        send(r, "draft", circuit=changed)
    r = send(r, "submit", avow=p.tutorial.exercises[0].solution_avow)
    with pytest.raises(ValueError, match="[Aa]cknowledge"):
        send(r, "hint")
    with pytest.raises(ValueError, match="locked"):
        send(r, "draft", avow=AvowDiagram())


def test_restart_recovery_and_full_course(tmp_path):
    p = starter_project()
    db = tmp_path / "avow.sqlite"
    store = Store(db)
    r = start_run(RunStart(project=p), now=0)
    store.save(p)
    store.save(r)
    store = Store(db)
    assert store.get("projects", p.id) == p
    r = store.get("runs", r.id)
    for i, e in enumerate(p.tutorial.exercises):
        r = send(
            r,
            "submit",
            now=i * 10 + 5,
            circuit=e.solution_circuit,
            avow=e.solution_avow,
            answer="3",
        )
        assert r.analysis.passed, e.label
        r = send(r, "acknowledge", now=i * 10 + 6)
        store.save(r)
        r = Store(db).get("runs", r.id)
    assert r.completed and len(r.results) == 8
    assert sum(x.score for x in r.results) == 80


def test_future_database_schema_is_not_silently_downgraded(tmp_path):
    import sqlite3

    path = tmp_path / "future.sqlite"
    with sqlite3.connect(path) as db:
        db.execute("PRAGMA user_version=3")
    with pytest.raises(RuntimeError, match="schema version"):
        Store(path)
    with sqlite3.connect(path) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 3


def test_v1_database_migrates_cleanly_to_v2(tmp_path):
    import sqlite3

    path = tmp_path / "v1.sqlite"
    p = starter_project()
    p.name = "Legacy local project"
    r = start_run(RunStart(project=p), now=123.0)
    with sqlite3.connect(path) as db:
        db.executescript(
            "CREATE TABLE projects (id TEXT PRIMARY KEY, document TEXT NOT NULL, updated REAL NOT NULL);"
            "CREATE TABLE runs (id TEXT PRIMARY KEY, document TEXT NOT NULL, updated REAL NOT NULL);"
            "PRAGMA user_version=1;"
        )
        db.execute(
            "INSERT INTO projects VALUES (?,?,?)",
            (p.id, p.model_dump_json(), 100.0),
        )
        db.execute(
            "INSERT INTO runs VALUES (?,?,?)",
            (r.id, r.model_dump_json(), 101.0),
        )
    store = Store(path)
    assert store.projects() == [{"id": p.id, "name": "Legacy local project", "updated": 100.0}]
    assert store.get("projects", p.id) == p
    assert store.get("runs", r.id) == r
    with sqlite3.connect(path) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 2
