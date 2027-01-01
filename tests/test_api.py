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
