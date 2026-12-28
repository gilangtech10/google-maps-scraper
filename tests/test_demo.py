"""Demo mode must feel like the real thing while never touching Google or the user's own data."""

import pytest
from conftest import CIDENG, make_place

from backend import demo, shapes
from backend.core import db, wilayah
from backend.core import engine as engine_module


@pytest.fixture
def demo_mode(client, services, places, monkeypatch):
    def forbidden(*_):
        raise AssertionError("demo mode tried to reach the internet")
    monkeypatch.setattr(engine_module, "MapsClient", forbidden)
    monkeypatch.setattr(engine_module.enrich, "SiteCrawler", forbidden)
    monkeypatch.setattr(demo, "CITIES", [("34.71", 3, 0.2, "selesai"), ("31.71", 0, 0.1, "dijeda")])
    monkeypatch.setattr(demo.time, "sleep", lambda _: None)
    places([make_place(1)])
    yield
    services.runner.stop()
    services.runner.wait_idle(10)
    client.post("/api/demo", json={"on": False})


def test_places_are_fixed_and_inside_their_village():
    first = [dict(p) for p in demo.places_in(CIDENG)]
    demo.places_in.cache_clear()
    assert demo.places_in(CIDENG) == first and len({p["place_key"] for p in first}) == len(first) >= 70
    ring = shapes.outer_ring(shapes.of([CIDENG])[0][1])
    assert all(demo._inside(p["longitude"], p["latitude"], ring) for p in first)
    assert all((p["telepon"] or "0800-0000-").startswith("0800-0000-") for p in first)
    p = first[3]
    found = wilayah.get().resolve(p["_wil_seg"], p["alamat"], p["_wil_kota"])
    assert found["kode_kelurahan"] == CIDENG


def test_switching_keeps_both_worlds_apart(client, services, demo_mode):
    r = client.post("/api/demo", json={"on": True})
    assert r.json() == {"phase": "ready", "demo": True} and client.get("/api/status").json()["demo"] is True
    assert client.get("/api/places/0x1:0x1").status_code == 404
    assert {x["lead_stage"] for x in client.get("/api/leads").json()} == {"new", "contacted", "interested", "won", "lost"}
    before = client.get("/api/stats").json()["places"]
    assert before > 500 and {j["status"] for j in client.get("/api/jobs").json()} == {"completed", "paused"}

    target = "31.71.06.1004"
    jid = client.post("/api/jobs", json={"villages": [target], "depth": "Quick", "find_emails": True,
                                         "fetch_details": True}).json()["id"]
    assert services.runner.wait_idle(50)
    assert [j["status"] for j in client.get("/api/jobs").json()][:3] == ["completed"] * 3    # scan, emails, details
    found = client.post("/api/places/count", json={"job_id": jid, "hide_closed": False}).json()["count"]
    assert found > 0.8 * len(demo.places_in(target))
    query = {"filter": {"job_id": jid, "has_email": True}, "columns": ["email", "details_at"]}
    rows = client.post("/api/places/query", json=query).json()["rows"]
    assert rows and all(x["key"].startswith("0xde") and x["details_at"] for x in rows)

    # one place at a time is invented too, down to its lack of photos
    with services.pool.connection() as conn:
        key = conn.execute("SELECT place_key FROM places WHERE detail_at IS NULL AND website IS NOT NULL LIMIT 1").fetchone()[0]
    assert client.post(f"/api/places/{key}/details").json()["details_at"]
    assert client.post(f"/api/places/{key}/contacts").json()["website_checked_at"]
    assert client.get(f"/api/places/{key}").json()["photos"] == []

    assert client.post("/api/demo", json={"on": False}).json() == {"phase": "ready", "demo": False}
    assert client.get("/api/stats").json()["places"] == 1 and client.get("/api/jobs").json() == []


def test_cannot_switch_while_a_job_runs(client, services, demo_mode, monkeypatch):
    monkeypatch.setattr(type(services.runner), "busy", True)
    assert client.post("/api/demo", json={"on": True}).status_code == 409
    monkeypatch.undo()
    assert services.demo is False


def test_seeding_never_replaces_someone_elses_places(client, services, places):
    places([make_place(1)])
    with services.pool.connection() as conn:
        conn.execute("UPDATE places SET first_seen = now() - interval '1 year'")
        demo.prepare(conn)
        assert db.total_places(conn) == 1
