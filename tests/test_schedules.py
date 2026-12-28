"""Scans that repeat by themselves, and what they report afterwards."""

from datetime import datetime, time, timedelta

import pytest
from conftest import CIDENG, make_place
from test_jobs import google, job  # noqa: F401

from backend.scheduler import Scheduler, first_run, next_run

NOON = datetime(2026, 12, 28, 12, 0)


def test_times():
    assert first_run(NOON, time(22)) == datetime(2026, 12, 28, 22)
    assert first_run(NOON, time(12)) == datetime(2026, 12, 29, 12)
    assert next_run(datetime(2026, 12, 28, 8), NOON, 7, time(8)) == datetime(2027, 1, 4, 8)
    # three weeks closed: one run now, and the next one on the usual weekday
    assert next_run(datetime(2026, 12, 7, 8), NOON, 7, time(8)) == datetime(2027, 1, 4, 8)
    # the time of day was moved to later today
    assert next_run(datetime(2026, 12, 28, 8), NOON, 7, time(20)) == datetime(2026, 12, 28, 20)


@pytest.fixture
def scheduler(client, services):
    return client.app.state.scheduler


def create(client, **over):
    r = client.post("/api/schedules", json={"villages": [CIDENG], "keywords": ["kafe"], "every": 7, "time": "03:00", **over})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def listed(client, sid):
    return next(x for x in client.get("/api/schedules").json() if x["id"] == sid)


def test_runs_when_due_and_only_once(client, services, scheduler, google):  # noqa: F811
    sid = create(client)
    plan = listed(client, sid)
    assert (plan["name"], plan["every"], plan["time"], plan["active"], plan["last"]) == (
        "kafe @ Cideng, Gambir, Jakarta Pusat", 7, "03:00", True, None)
    assert scheduler.run_due() == []
    due = datetime.fromisoformat(plan["next_at"]).replace(tzinfo=None)
    google.gate.clear()
    first, = scheduler.run_due(due + timedelta(minutes=1))
    assert scheduler.run_due(due + timedelta(minutes=2)) == []
    assert datetime.fromisoformat(listed(client, sid)["next_at"]).replace(tzinfo=None) == due + timedelta(days=7)
    assert scheduler.run_due(due + timedelta(days=8)) == []          # the first run is still busy
    google.gate.set()
    assert services.runner.wait_idle(10)
    last = listed(client, sid)["last"]
    assert (last["id"], last["status"], last["new"], last["closed"], last["risers"]) == (first, "completed", 3, 0, [])


def test_pause_change_run_now_and_delete(client, services, scheduler, google):  # noqa: F811
    sid = create(client)
    assert client.patch(f"/api/schedules/{sid}", json={"active": False}).status_code == 204
    assert scheduler.run_due(datetime.now() + timedelta(days=30)) == []
    before = listed(client, sid)["next_at"]
    assert client.post(f"/api/schedules/{sid}/run").json()["outcome"] == "running"       # by hand, even while paused
    assert services.runner.wait_idle(10)
    assert listed(client, sid)["next_at"] == before and listed(client, sid)["last"]["status"] == "completed"

    client.patch(f"/api/schedules/{sid}", json={"active": True, "every": 1, "time": "04:30"})
    plan = listed(client, sid)
    assert (plan["active"], plan["every"], plan["time"], plan["next_at"][11:16]) == (True, 1, "04:30", "04:30")
    assert datetime.now() < datetime.fromisoformat(plan["next_at"]).replace(tzinfo=None) <= datetime.now() + timedelta(days=1)
    assert client.patch(f"/api/schedules/{sid}", json={"every": 3}).status_code == 422
    assert client.delete(f"/api/schedules/{sid}").status_code == 204
    assert client.get("/api/schedules").json() == [] and len(client.get("/api/jobs").json()) == 1
    assert client.post(f"/api/schedules/{sid}/run").status_code == 404
    assert client.post("/api/schedules", json={"villages": ["31.71"], "every": 7, "time": "03:00"}).status_code == 422


def test_reports_what_changed(client, services, places, google):  # noqa: F811
    sid = create(client)
    client.post(f"/api/schedules/{sid}/run")
    assert services.runner.wait_idle(10)
    with services.pool.connection() as conn:        # a month ago: two places had fewer reviews
        keys = [r[0] for r in conn.execute("SELECT place_key FROM places ORDER BY place_key")]
        conn.execute("UPDATE places SET last_seen = now() - interval '30 days', jumlah_ulasan = 2 WHERE place_key = ANY(%s)",
                     (keys[:2],))
    services.cache.clear()
    client.post(f"/api/schedules/{sid}/run")
    assert services.runner.wait_idle(10)
    last = listed(client, sid)["last"]
    assert (last["new"], last["closed"]) == (0, 0)
    assert [(r["key"], r["gained"]) for r in last["risers"]] == [(k, 3) for k in sorted(keys[:2])]


def test_refresh_does_not_stop_at_places_already_known(client, services, google):  # noqa: F811
    full = {"villages": [CIDENG], "depth": "Quick"}
    client.post("/api/jobs", json=full)
    assert services.runner.wait_idle(60)
    def queries():
        return client.get("/api/jobs").json()[0]["queries_done"]
    first = queries()
    client.post("/api/jobs", json=full)
    assert services.runner.wait_idle(60)
    top_up = queries()
    sid = create(client, keywords=[], depth="Quick")
    client.post(f"/api/schedules/{sid}/run")
    assert services.runner.wait_idle(60)
    assert top_up < 50 < first and queries() > 0.9 * first
    client.post("/api/jobs", json={**full, "refresh": True})
    assert services.runner.wait_idle(60)
    assert queries() > 0.9 * first
    assert client.get("/api/jobs").json()[0]["new"] == 0


def test_unknown_villages_pause_the_schedule(client, services, scheduler, places):
    places([make_place(1)])
    sid = create(client)
    with services.pool.connection() as conn:
        conn.execute("""UPDATE jadwal SET pemindaian = jsonb_set(pemindaian, '{villages}', '["99.99.99.9999"]')""")
    assert scheduler.run_due(datetime.now() + timedelta(days=30)) == []
    assert listed(client, sid)["active"] is False


def test_nothing_starts_while_a_backup_is_restored(client, services, monkeypatch):
    create(client)
    monkeypatch.setattr(services.exporter, "restoring", True)
    assert Scheduler(services).run_due(datetime.now() + timedelta(days=30)) == []
