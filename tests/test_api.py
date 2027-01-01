import pytest
from fastapi.testclient import TestClient
import backend.app as server
from backend.storage import Store
from backend.lessons import starter_project


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "store", Store(tmp_path / "avow.sqlite"))
    with TestClient(server.app) as c:
        yield c


def test_crud_restart_and_revision_protection(client):
    p = starter_project().model_dump(mode="json")
    p["revision"] = 10
    assert client.get("/api/v1/health").status_code == 200
    assert client.put("/api/v1/projects/starter", json=p).status_code == 200
    assert client.get("/api/v1/projects/starter").json() == p
    assert client.get("/api/v1/projects").json()[0]["id"] == "starter"
    p["revision"] = 9
    assert client.put("/api/v1/projects/starter", json=p).status_code == 409
    server.store = Store(server.store.path)
    assert client.get("/api/v1/projects/starter").json()["revision"] == 10
    assert client.delete("/api/v1/projects/starter").status_code == 200
    assert client.get("/api/v1/projects/starter").status_code == 404


def test_run_round_trip_and_failed_import_keeps_saved_project(client):
    p = starter_project().model_dump(mode="json")
    client.put("/api/v1/projects/starter", json=p)
    r = client.post("/api/v1/runs", json={"project": p, "index": 7}).json()
    q = {"action": "submit", "expected_revision": 0, "answer": "3", "revision": 24}
    response = client.post(f"/api/v1/runs/{r['id']}/events", json=q)
    assert response.status_code == 200 and response.json()["analysis"]["revision"] == 24
    assert client.post(f"/api/v1/runs/{r['id']}/events", json=q).status_code == 409
    assert client.get(f"/api/v1/runs/{r['id']}").json() == response.json()
    assert (
        client.post(
            "/api/v1/import",
            files=[("files", ("bad.avo", b"bad"))],
            data={"base": starter_project().model_dump_json()},
        ).status_code
        == 422
    )
    assert client.get("/api/v1/projects/starter").json() == p
    bundle = client.post("/api/v1/export/legacy", json=p)
    assert bundle.status_code == 200
    assert (
        client.post(
            "/api/v1/import", files=[("files", ("course.zip", bundle.content))]
        ).status_code
        == 200
    )


def test_public_mode_session_isolation_quotas_docs_and_import_limit(tmp_path):
    cfg = server.RuntimeConfig(
        public_mode=True,
        secure_cookie=False,
        max_import_bytes=1024,
        max_projects_per_owner=2,
        max_runs_per_owner=2,
        max_total_projects=3,
        max_total_runs=4,
        ttl_seconds=60.0,
    )
    public_store = server.make_store(cfg, path=tmp_path / "public.sqlite")
    public_app = server.create_app(cfg=cfg, custom_store=public_store)

    with TestClient(public_app) as visitor_a, TestClient(public_app) as visitor_b:
        # Swagger/OpenAPI endpoints are disabled in public mode.
        assert visitor_a.get("/docs").status_code == 404
        assert visitor_a.get("/openapi.json").status_code == 404
        assert visitor_a.get("/api/v1/health").json()["public_mode"] is True

        # First API call mints an HttpOnly session cookie.
        r_a = visitor_a.get("/api/v1/starter")
        assert r_a.status_code == 200
        assert "avow_session=" in r_a.headers.get("set-cookie", "")
        assert "httponly" in r_a.headers.get("set-cookie", "").lower()

        p_a = starter_project().model_dump(mode="json")
        p_a["id"] = "shared-id"
        p_a["name"] = "Visitor A Project"
        assert visitor_a.put("/api/v1/projects/shared-id", json=p_a).status_code == 200
        run_a = visitor_a.post(
            "/api/v1/runs", json={"project": p_a, "index": 0}
        ).json()

        # Visitor B cannot list, read, overwrite, or delete Visitor A's project or run.
        assert visitor_b.get("/api/v1/projects").json() == []
        assert visitor_b.get("/api/v1/projects/shared-id").status_code == 404
        assert visitor_b.get(f"/api/v1/runs/{run_a['id']}").status_code == 404
        assert visitor_b.delete("/api/v1/projects/shared-id").status_code == 200
        assert visitor_a.get("/api/v1/projects/shared-id").status_code == 200

        # Visitor B can independently save a project with the exact same ID.
        p_b = starter_project().model_dump(mode="json")
        p_b["id"] = "shared-id"
        p_b["name"] = "Visitor B Project"
        assert visitor_b.put("/api/v1/projects/shared-id", json=p_b).status_code == 200
        assert visitor_a.get("/api/v1/projects/shared-id").json()["name"] == "Visitor A Project"
        assert visitor_b.get("/api/v1/projects/shared-id").json()["name"] == "Visitor B Project"

        # Per-owner quota (2 projects max) rejects a third project.
        p_a2 = starter_project().model_dump(mode="json")
        p_a2["id"] = "a-second"
        assert visitor_a.put("/api/v1/projects/a-second", json=p_a2).status_code == 200
        p_a3 = starter_project().model_dump(mode="json")
        p_a3["id"] = "a-third"
        res_quota = visitor_a.put("/api/v1/projects/a-third", json=p_a3)
        assert res_quota.status_code == 422
        assert "Limit of 2 saved projects" in res_quota.json()["detail"]

        # Global cap (3 total) evicts oldest row when a fourth is added by Visitor B.
        p_b2 = starter_project().model_dump(mode="json")
        p_b2["id"] = "b-second"
        assert visitor_b.put("/api/v1/projects/b-second", json=p_b2).status_code == 200
        assert visitor_a.get("/api/v1/projects/shared-id").status_code == 404

        # Public import byte limit (1024 bytes) rejects oversized uploads.
        big = visitor_a.post(
            "/api/v1/import",
            files=[("files", ("big.avow.json", b"x" * 2048))],
        )
        assert big.status_code == 422
        assert "limited to" in big.json()["detail"]

        # Field length validation rejects oversized project names.
        p_long = starter_project().model_dump(mode="json")
        p_long["id"] = "long-name"
        p_long["name"] = "A" * 300
        assert visitor_b.put("/api/v1/projects/long-name", json=p_long).status_code == 422

        # TTL pruning cleans expired rows.
        public_store.prune(now=10**12)
        assert visitor_a.get("/api/v1/projects").json() == []
        assert visitor_b.get("/api/v1/projects").json() == []


def test_base_path_normalization_and_cookie_scope(tmp_path):
    assert server.normalize_base_path(None) == "/"
    assert server.normalize_base_path("/") == "/"
    assert server.normalize_base_path("AVOW") == "/AVOW"
    assert server.normalize_base_path("/AVOW/") == "/AVOW"
    cfg = server.RuntimeConfig(
        public_mode=True,
        secure_cookie=False,
        base_path="/AVOW/",
    )
    scoped_app = server.create_app(
        cfg=cfg, custom_store=server.make_store(cfg, path=tmp_path / "scoped.sqlite")
    )
    with TestClient(scoped_app) as c:
        res = c.get("/api/v1/starter")
        assert res.status_code == 200
        assert "Path=/AVOW" in res.headers.get("set-cookie", "")
