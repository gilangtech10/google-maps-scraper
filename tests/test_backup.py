"""Values that change between scans are kept, and a backup brings everything back without deleting anything."""

import json
import time
import zipfile

import pytest
from conftest import CIDENG, make_place

from backend import backup
from backend.core import db

KEY = "0x1:0x1"


def run(services, sql, *params):
    with services.pool.connection() as conn:
        cur = conn.execute(sql, params)
        return cur.fetchall() if cur.description else None


def age(services, days):
    run(services, "UPDATE places SET last_seen = now() - make_interval(days => %s)", days)


def test_history_keeps_what_a_new_scan_replaces(client, services, places):
    places([make_place(1)])
    places([make_place(1, jumlah_ulasan=12)])               # the same day: only the latest value counts
    assert client.get(f"/api/places/{KEY}").json()["history"] == []
    age(services, 30)
    places([make_place(1, jumlah_ulasan=12)])               # nothing changed
    assert client.get(f"/api/places/{KEY}").json()["history"] == []
    age(services, 20)
    places([make_place(1, jumlah_ulasan=40, rating=None)])  # a missing value is not a change
    age(services, 10)
    with services.pool.connection() as conn:                # fetching details is recorded too
        db.update_detail(conn, make_place(1, jumlah_ulasan=40, status="tutup_permanen"))
    p = client.get(f"/api/places/{KEY}").json()
    assert [(h["rating"], h["reviews"], h["status"]) for h in p["history"]] == [(4.5, 12, "open"), (4.5, 40, "open")]
    assert p["history"][0]["date"] < p["history"][1]["date"]
    assert p["reviews"] == 40 and p["status"] == "permanently_closed"


@pytest.fixture
def files(client, services, tmp_path):
    target = tmp_path / "backup.zip"
    client.app.state.desktop.update(save_dialog=lambda *_: target, open_dialog=lambda *_: target)

    def go(action):
        before = len(services.exporter.finished)
        r = client.post(f"/api/{action}")
        assert r.status_code == 200, r.text
        deadline = time.time() + 15
        while services.exporter.busy and time.time() < deadline:
            time.sleep(0.02)
        assert not services.exporter.busy
        return len(services.exporter.finished) > before
    go.path = target
    return go


def fill(client, services, places):
    places([make_place(1, deskripsi="Tab\t, baris\nbaru \\ dan 'kutip'", jam_buka={"Senin": "09-17"}), make_place(2)])
    age(services, 5)
    places([make_place(1, jumlah_ulasan=99)])
    client.post("/api/leads", json={"keys": [KEY]})
    client.patch(f"/api/leads/{KEY}", json={"stage": "interested", "notes": "Baris 1\nBaris 2", "follow_up": "2027-01-05"})
    with services.pool.connection() as conn:
        job = db.create_job(conn, "Scan", "keyword", {"keywords": ["kafe"]}, [CIDENG])
        db.add_tasks(conn, job, [(CIDENG, "kafe", 0)])
        db.add_sources(conn, job, "kafe", CIDENG, [KEY])
        db.set_job_status(conn, job, "berjalan")
    return job


def test_backup_brings_everything_back(client, services, places, files):
    job = fill(client, services, places)
    before = client.get(f"/api/places/{KEY}").json()
    assert before["history"] and files("backup") and not list(files.path.parent.glob("*.part"))
    run(services, "DELETE FROM places")
    run(services, "DELETE FROM jobs")
    assert files("restore")
    assert client.get(f"/api/places/{KEY}").json() == before
    assert client.get("/api/stats").json()["places"] == 2
    assert [(j["id"], j["status"]) for j in client.get("/api/jobs").json()] == [(job, "paused")]     # it is not running here
    assert client.post("/api/places/count", json={"job_id": job}).json()["count"] == 1
    with services.pool.connection() as conn:
        assert db.create_job(conn, "Next", "keyword", {}) == job + 1


def test_restore_merges_and_the_newer_side_wins(client, services, places, files):
    fill(client, services, places)
    client.post("/api/leads", json={"keys": ["0x2:0x2"]})
    client.patch("/api/leads/0x2:0x2", json={"notes": "from the backup"})
    assert files("backup")
    places([make_place(1, jumlah_ulasan=150), make_place(3)])
    client.patch(f"/api/leads/{KEY}", json={"notes": "written later"})
    client.delete("/api/leads/0x2:0x2")
    with services.pool.connection() as conn:
        db.create_job(conn, "Local", "keyword", {})
    assert files("restore")
    notes = {x["key"]: x["lead_notes"] for x in client.get("/api/leads").json()}
    assert notes == {KEY: "written later", "0x2:0x2": "from the backup"}
    assert client.get(f"/api/places/{KEY}").json()["reviews"] == 150
    assert client.get("/api/stats").json()["places"] == 3 and len(client.get("/api/jobs").json()) == 2


def test_bad_files_change_nothing(client, services, places, files):
    files.path.write_text("not a zip")
    assert client.post("/api/restore").status_code == 422
    with zipfile.ZipFile(files.path, "w") as z:
        manifest = {"format": 1, "app": "google-maps-scraper", "rows": 1, "tables": {"pg_authid": ["x"]}}
        z.writestr("manifest.json", json.dumps(manifest))
        z.writestr("pg_authid", "x")
    assert client.post("/api/restore").status_code == 422
    fill(client, services, places)
    assert files("backup")
    with zipfile.ZipFile(files.path) as z:
        content = {n: z.read(n) for n in z.namelist()}
    content["leads"] = b"half a line"                       # comes after places, so those must be rolled back
    with zipfile.ZipFile(files.path, "w") as z:
        for name, data in content.items():
            z.writestr(name, data)
    run(services, "DELETE FROM places")
    assert not files("restore")
    services.cache.clear()
    assert client.get("/api/stats").json()["places"] == 0


def test_backup_and_scans_stay_out_of_each_others_way(client, services, files, monkeypatch):
    client.app.state.desktop.update(save_dialog=lambda *_: None, open_dialog=lambda *_: None)      # dialog cancelled
    assert client.post("/api/backup").json() == client.post("/api/restore").json() == {"id": None}
    monkeypatch.setattr(services.exporter, "restoring", True)
    assert client.post("/api/jobs", json={"villages": [CIDENG]}).status_code == 409
    monkeypatch.undo()
    monkeypatch.setattr(type(services.runner), "busy", True)
    assert client.post("/api/restore").status_code == 409
    monkeypatch.undo()
    monkeypatch.setattr(services, "demo", True)
    assert client.post("/api/backup").status_code == 409 and client.post("/api/restore").status_code == 409
    assert backup.FILE_TYPE.endswith("(*.zip)")
