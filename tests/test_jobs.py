"""Whole jobs, from the API down to the database, with Google replaced by a fake client."""

import threading
import time
import zlib

import pytest
from conftest import CIDENG, GAMBIR, make_place

from backend.core import engine as engine_module
from backend.core.client import Stopped


@pytest.fixture
def google(monkeypatch):
    """Every query answers instantly with places named after its keyword and village."""
    class Fake:
        gate = threading.Event()
        gate.set()

        def __init__(self, throttle):
            self.throttle = throttle

        def search(self, query, offset, stop):
            while not self.gate.is_set():
                if stop.is_set():
                    raise Stopped
                time.sleep(0.01)
            self.throttle.requests += 1
            return [f"{query}|{i}" for i in range(3)] if offset == 0 else []

    def parse(payload):
        query, i = payload.split("|")
        keyword, _, area = query.partition(" in ")
        village = area.split(",")[0]
        n = zlib.crc32(f"{keyword}|{village}|{i}".encode())
        place = make_place(n, nama=f"{keyword} {i}", kategori=[keyword], kategori_utama=keyword, jumlah_ulasan=5)
        for k in ("kode_kelurahan", "kelurahan", "kecamatan", "kota", "provinsi"):
            place.pop(k)
        return {**place, "_wil_seg": f"{village}, Kecamatan Gambir", "_wil_kota": "Kota Jakarta Pusat"}

    monkeypatch.setattr(engine_module, "MapsClient", Fake)
    monkeypatch.setattr(engine_module.parser, "parse_place", parse)
    yield Fake
    Fake.gate.set()


def wait_for(fn, seconds=10):
    end = time.time() + seconds
    while time.time() < end:
        if fn():
            return
        time.sleep(0.02)
    raise AssertionError("timed out")


def job(client, jid):
    return next(j for j in client.get("/api/jobs").json() if j["id"] == jid)


def test_keyword_job_runs_and_chains_followup(client, services, google):
    r = client.post("/api/jobs", json={"villages": [CIDENG, GAMBIR], "keywords": ["Kafe ", "kafe", "hotel"],
                                       "find_emails": True}).json()
    assert r["outcome"] == "running"
    assert services.runner.wait_idle(10)
    done = job(client, r["id"])
    assert done["name"] == "kafe, hotel @ 2 villages, Gambir, Jakarta Pusat"
    assert (done["status"], done["villages_done"], done["new"]) == ("completed", 2, 12)
    followup = client.get("/api/jobs").json()[0]
    assert (followup["mode"], followup["status"]) == ("emails", "completed")
    areas = client.get(f"/api/jobs/{r['id']}/areas").json()
    assert [(a["name"], a["status"], a["found"]) for a in areas] == [("Cideng", "completed", 6), ("Gambir", "completed", 6)]
    assert client.post("/api/places/count", json={"job_id": r["id"]}).json()["count"] == 12
    assert client.post(f"/api/jobs/{r['id']}/resume").status_code == 409


def test_full_scan_marks_village_as_scanned(client, services, google):
    jid = client.post("/api/jobs", json={"villages": [CIDENG], "depth": "Quick"}).json()["id"]
    assert services.runner.wait_idle(50)
    assert job(client, jid)["status"] == "completed"
    region = client.get("/api/regions", params={"parent": "31.71.01"}).json()
    assert next(v for v in region if v["code"] == CIDENG)["scanned"] == 1


def test_stop_resume_and_queue(client, services, google):
    google.gate.clear()
    first = client.post("/api/jobs", json={"villages": [CIDENG], "keywords": ["kafe"]}).json()
    second = client.post("/api/jobs", json={"villages": [GAMBIR], "keywords": ["hotel"]}).json()
    assert second["outcome"] == "queued"
    assert client.delete(f"/api/jobs/{first['id']}").status_code == 409
    assert client.post("/api/jobs/stop").json()["stopping"] is True
    assert services.runner.wait_idle(10)
    assert job(client, first["id"])["status"] == "paused"
    assert job(client, second["id"])["status"] == "pending"
    google.gate.set()
    client.post(f"/api/jobs/{first['id']}/resume")
    client.post(f"/api/jobs/{second['id']}/resume")
    wait_for(lambda: job(client, second["id"])["status"] == "completed")
    assert job(client, first["id"])["status"] == "completed"
    assert client.delete(f"/api/jobs/{first['id']}").status_code == 204
    assert client.post("/api/places/count", json={}).json()["count"] == 6       # places outlive their job


def test_rejects_bad_jobs(client):
    assert client.post("/api/jobs", json={"villages": []}).status_code == 422
    assert client.post("/api/jobs", json={"villages": ["31.71"]}).status_code == 422
    assert client.post("/api/jobs", json={"villages": [CIDENG], "depth": "Endless"}).status_code == 422
    assert client.post("/api/places/enrich", json={"mode": "emails"}).status_code == 409


def test_live_events(client, services, google):
    with client.websocket_connect("/api/events?token=test-token", headers={"Host": "127.0.0.1"}) as ws:
        assert ws.receive_json()["type"] == "snapshot"
        client.post("/api/jobs", json={"villages": [CIDENG], "keywords": ["kafe"]})
        seen = {}
        while "job_finished" not in seen:
            m = ws.receive_json()
            seen[m["type"]] = m["data"]
    assert seen["query"]["village"] == "Cideng" and seen["query"]["new_in_village"] == 3
    assert seen["area"]["status"] == "completed" and seen["job_finished"]["status"] == "completed"
