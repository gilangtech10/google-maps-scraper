import csv
from datetime import date

from conftest import make_place
from test_api import export, query


def test_score_ranks_need_and_demand(client, places):
    places([make_place(1, website="https://a.id", telepon="021"),
            make_place(2, telepon="021", belum_diklaim=True, jumlah_ulasan=500),
            make_place(3, telepon="021", rating=None, jumlah_ulasan=None), make_place(4, status="tutup_permanen")])
    body = {"filter": {"hide_closed": False}, "columns": ["lead_score"], "order": "lead_score", "desc": True}
    rows = client.post("/api/places/query", json=body).json()["rows"]
    assert [(r["key"][-1], r["lead_score"]) for r in rows] == [("2", 97), ("3", 60), ("1", 34), ("4", 0)]


def test_pipeline(client, places):
    places([make_place(1, telepon="021"), make_place(2, whatsapp="https://wa.me/62811"), make_place(3)])
    assert query(client, reachable=True) == ["Place 1", "Place 2"]
    key = "0x1:0x1"
    assert client.post("/api/leads", json={"keys": [key, "0x2:0x2", "nope"]}).json() == {"added": 2}
    change = {"stage": "contacted", "notes": "Call", "follow_up": "2026-12-30"}
    assert client.patch(f"/api/leads/{key}", json=change).status_code == 204
    assert client.post("/api/leads", json={"keys": [key]}).json() == {"added": 0}       # adding again keeps the work done
    first, second = client.get("/api/leads").json()
    assert first["key"] == key and {k: first[f"lead_{k}"] for k in change} == change
    assert (second["lead_stage"], second["lead_notes"], second["lead_follow_up"]) == ("new", "", None)
    assert query(client, lead="yes") == ["Place 1", "Place 2"] and query(client, lead="no") == ["Place 3"]

    client.patch(f"/api/leads/{key}", json={"follow_up": None})
    detail = client.get(f"/api/places/{key}").json()
    assert detail["lead_stage"] == "contacted" and detail["lead_follow_up"] is None and detail["lead_notes"] == "Call"
    assert client.get("/api/places/0x3:0x3").json()["lead_stage"] is None

    assert client.patch(f"/api/leads/{key}", json={"stage": None}).status_code == 422
    assert client.patch(f"/api/leads/{key}", json={"stage": "maybe"}).status_code == 422
    assert client.patch("/api/leads/0x3:0x3", json={"stage": "won"}).status_code == 404
    assert client.delete(f"/api/leads/{key}").status_code == 204
    assert [x["key"] for x in client.get("/api/leads").json()] == ["0x2:0x2"]


def test_same_phone_number_is_pointed_out(client, places):
    places([*(make_place(i, telepon="021") for i in (1, 2, 3)), make_place(4, telepon="022"), make_place(5)])
    client.post("/api/leads", json={"keys": ["0x3:0x3"]})
    twins = client.get("/api/places/0x1:0x1").json()["same_phone"]
    assert [(t["name"], t["lead_stage"]) for t in twins] == [("Place 3", "new"), ("Place 2", None)]
    assert client.get("/api/places/0x4:0x4").json()["same_phone"] == client.get("/api/places/0x5:0x5").json()["same_phone"] == []


def test_ranking_uses_the_score_index(client, services, places):
    places([make_place(1)])
    from backend.core import db
    with services.pool.connection() as conn, conn.transaction():
        conn.execute("SET LOCAL enable_sort = off")
        plan = conn.execute("EXPLAIN SELECT place_key FROM places WHERE status = 'aktif' "
                            f"ORDER BY {db.order_sql('skor')} DESC NULLS LAST, place_key LIMIT 5").fetchall()
    assert "places_skor1_idx" in str(plan)


def test_scanning_again_keeps_the_lead(client, places):
    places([make_place(1)])
    client.post("/api/leads", json={"keys": ["0x1:0x1"]})
    client.patch("/api/leads/0x1:0x1", json={"stage": "won"})
    places([make_place(1, nama="Renamed")])
    lead = client.get("/api/leads").json()[0]
    assert lead["name"] == "Renamed" and lead["lead_stage"] == "won"


def test_pipeline_can_be_exported(client, services, places, tmp_path):
    places([make_place(1), make_place(2)])
    client.post("/api/leads", json={"keys": ["0x1:0x1"]})
    client.patch("/api/leads/0x1:0x1", json={"stage": "interested", "follow_up": str(date(2027, 1, 5))})
    path = export(client, services, tmp_path, "csv", filter={"lead": "yes"}, columns=["name", "lead_stage", "lead_follow_up"])
    rows = list(csv.reader(path.open(encoding="utf-8-sig")))
    assert rows == [["Name", "Lead stage", "Follow up"], ["Place 1", "Interested", "2027-01-05"]]
