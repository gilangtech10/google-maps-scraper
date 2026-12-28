"""Sizes on disk, clean-ups, and changing many places at once."""

import time

from conftest import make_place
from test_api import query
from test_backup import age, run

from backend import storage
from backend.core import parser


def clean(client, services, **body):
    done = []
    publish, services.hub.publish = services.hub.publish, lambda kind, data: done.append(data) if kind == "export" else None
    try:
        r = client.post("/api/storage/clean", json=body)
        assert r.status_code == 200, r.text
        deadline = time.time() + 30
        while services.exporter.busy and time.time() < deadline:
            time.sleep(0.02)
    finally:
        services.hub.publish = publish
    assert done[-1]["state"] == "done", done[-1]
    assert not services.exporter.locked
    return done[-1]["freed"]


def test_sizes_add_up(client, services, places, monkeypatch):
    places([make_place(1, payload_mentah=b"x"), make_place(2)])
    use = client.get("/api/storage").json()
    assert sum(use["parts"].values()) == use["total"] > 0 and min(use["parts"].values()) >= 0
    assert use["places"] == 2 and use["with_originals"] == 1
    assert use["per_place"] is None     # too few to say
    monkeypatch.setattr(storage, "FEW", 1)
    services.cache.clear()
    use = client.get("/api/storage").json()
    assert use["per_place"] == (use["total"] - use["parts"]["system"]) / 2


def test_clean_up_removes_originals_but_not_those_of_leads(client, services, places):
    data = parser.compress(["photos"])
    places([make_place(i, payload_mentah=data) for i in range(1, 4)])
    client.post("/api/leads", json={"keys": ["0x1:0x1"]})
    clean(client, services)
    assert client.get("/api/storage").json()["with_originals"] == 2
    clean(client, services, originals=True)
    assert client.get("/api/storage").json()["with_originals"] == 0
    assert run(services, "SELECT place_key FROM places WHERE payload_mentah IS NOT NULL") == [("0x1:0x1",)]
    assert query(client) == ["Place 1", "Place 2", "Place 3"]
    assert client.get("/api/places/0x2:0x2").json()["photos"] == []


def test_clean_up_gives_space_back(client, services, places):
    places([make_place(i) for i in range(1, 3001)])
    run(services, "DELETE FROM places")
    assert clean(client, services) > 100_000


def test_clean_up_needs_room_and_quiet(client, services, monkeypatch):
    monkeypatch.setattr(storage, "free_space", lambda _conn: 10)
    r = client.post("/api/storage/clean", json={})
    assert r.status_code == 409 and "free disk space" in r.json()["detail"]
    monkeypatch.undo()
    monkeypatch.setattr(type(services.runner), "busy", True)
    assert client.post("/api/storage/clean", json={}).status_code == 409
    assert client.post("/api/places/delete", json={"filter": {}, "expect": 0}).status_code == 409


def test_filters_for_tidying_up(client, services, places):
    places([make_place(1, telepon="021"), make_place(2, telepon="021"), make_place(3, telepon="022"), make_place(4)])
    assert query(client, shared_phone=True) == ["Place 1", "Place 2"]
    assert query(client, keys=["0x3:0x3", "0x4:0x4", "nope"]) == ["Place 3", "Place 4"]
    assert client.post("/api/places/count", json={"keys": []}).status_code == 422      # never "everything" by accident
    age(services, 100)
    places([make_place(4)])
    assert query(client, stale_days=90) == ["Place 1", "Place 2", "Place 3"] and query(client, stale_days=180) == []
    places([make_place(5, status="tutup_permanen")])
    assert query(client, only_closed=True) == query(client, only_closed=True, hide_closed=False) == ["Place 5"]


def test_delete_many(client, services, places):
    places([make_place(1), make_place(2), make_place(3, rating=2.0), make_place(4, status="tutup_permanen")])
    client.post("/api/leads", json={"keys": ["0x1:0x1"]})
    assert client.get("/api/stats").json()["places"] == 4

    def delete(expect, **f):
        return client.post("/api/places/delete", json={"filter": f, "expect": expect})
    assert delete(9, min_rating=4).status_code == 409 and len(query(client, hide_closed=False)) == 4
    assert delete(1, keys=["0x1:0x1"]).json() == {"deleted": 1}
    assert client.get("/api/leads").json() == [] and client.get("/api/stats").json()["places"] == 3
    assert run(services, "SELECT count(*) FROM place_categories WHERE place_key = '0x1:0x1'") == [(0,)]
    assert delete(1, min_rating=4).json() == {"deleted": 1}         # hidden closed places are not touched
    assert query(client, hide_closed=False) == ["Place 3", "Place 4"]


def test_add_everything_that_matches_to_leads(client, places, monkeypatch):
    from backend import api
    places([make_place(i) for i in range(1, 5)])
    client.post("/api/leads", json={"keys": ["0x1:0x1"]})
    client.patch("/api/leads/0x1:0x1", json={"stage": "won"})
    monkeypatch.setattr(api, "MAX_LEADS", 3)
    assert client.post("/api/leads/matching", json={}).status_code == 409
    assert client.post("/api/leads/matching", json={"min_reviews": 30}).json() == {"added": 2}
    monkeypatch.undo()
    assert client.post("/api/leads/matching", json={}).json() == {"added": 1}
    assert next(x for x in client.get("/api/leads").json() if x["key"] == "0x1:0x1")["lead_stage"] == "won"


def test_saved_filters(client):
    wanted = {"hide_closed": True, "category": "Kafe", "box": [1, 2, 3, 4]}
    view = {"name": "Cafes", "filter": wanted, "order": "rating", "desc": True}
    assert client.patch("/api/settings", json={"views": [view]}).json()["views"] == [view]
    assert client.get("/api/status").json()["settings"]["views"] == [view]
    assert client.patch("/api/settings", json={"views": [{**view, "name": ""}]}).status_code == 422
    assert client.patch("/api/settings", json={"views": []}).json()["views"] == []
