import csv
import json
import time

from conftest import CIDENG, make_place
from openpyxl import load_workbook

from backend.vocab import COLUMNS


def test_requires_token_and_local_host(client):
    assert client.get("/api/status", headers={"X-App-Token": "wrong"}).status_code == 403
    assert client.get("/api/status", headers={"Host": "evil.example"}).status_code == 400
    assert client.get("/api/status").json()["phase"] == "ready"


def test_columns_cover_every_database_column(services):
    from backend.core import db
    assert {c.db for c in COLUMNS} == {c for c, _ in db.DATA_COLUMNS}


def test_regions_drill_down_and_search(client, places):
    places([make_place(1), make_place(2)])
    provinces = client.get("/api/regions").json()
    jakarta = next(p for p in provinces if p["code"] == "31")
    assert len(provinces) == 38 and jakarta["places"] == 2
    districts = client.get("/api/regions", params={"parent": "31.71"}).json()
    assert next(d for d in districts if d["name"] == "Gambir")["places"] == 2
    codes = client.get("/api/regions/31.71.01/villages").json()
    assert CIDENG in codes and len(codes) == 6
    hit = client.get("/api/regions/search", params={"q": "cideng"}).json()[0]
    assert hit["code"] == CIDENG and hit["path"][-2:] == ["Jakarta Pusat", "Gambir"]


def query(client, **f):
    rows = client.post("/api/places/query", json={"filter": f, "columns": ["name"], "order": "name", "desc": False}).json()
    count = client.post("/api/places/count", json=f).json()["count"]
    assert count == len(rows["rows"])
    return [r["name"] for r in rows["rows"]]


def test_filters(client, places):
    places([make_place(1, website="https://a.id", telepon="021"), make_place(2, belum_diklaim=True, rating=3.0),
            make_place(3, status="tutup_permanen"), make_place(4, kategori=["Hotel"], kategori_utama="Hotel", nama="Hotel X")])
    assert query(client) == ["Hotel X", "Place 1", "Place 2"]
    assert query(client, hide_closed=False) == ["Hotel X", "Place 1", "Place 2", "Place 3"]
    assert query(client, website="yes") == ["Place 1"]
    assert query(client, website="no") == ["Hotel X", "Place 2"]
    assert query(client, has_phone=True) == ["Place 1"]
    assert query(client, unclaimed=True) == ["Place 2"]
    assert query(client, min_rating=4) == ["Hotel X", "Place 1"]
    assert query(client, min_reviews=20) == ["Hotel X", "Place 2"]
    assert query(client, category="Hotel") == ["Hotel X"]
    assert query(client, search="hotel") == ["Hotel X"]
    assert query(client, search="100%") == []


def test_facets_follow_the_filters_above(client, places):
    places([make_place(1), make_place(2, kecamatan="Menteng", kelurahan="Cikini", kode_kelurahan="31.71.06.1004")])
    def facet(level, **f):
        r = client.post("/api/places/facets", json={"level": level, "filter": f}).json()
        return {x["label"]: x["count"] for x in r}
    assert facet("city") == {"Jakarta Pusat": 2}
    assert facet("village") == {"Cideng": 1, "Cikini": 1}
    assert facet("village", district="Menteng") == {"Cikini": 1}
    assert facet("category", district="Menteng") == {"Kafe": 1}


def test_place_detail_uses_english_names(client, places):
    places([make_place(1, jam_buka={"Selasa": "09-17", "Senin": "Tutup"}, atribut={"Bayar": {"QRIS": True, "Cek": False}})])
    p = client.get("/api/places/0x1:0x1").json()
    assert list(p["hours"].items()) == [("Monday", "Tutup"), ("Tuesday", "09-17")]
    assert p["attributes"] == {"Bayar": ["QRIS"]} and p["status"] == "open" and p["city"] == "Jakarta Pusat"
    assert p["maps_link"].endswith("0x1:0x1")
    assert client.get("/api/places/nope").status_code == 404


def export(client, services, tmp_path, fmt, **body):
    target = tmp_path / f"out.{fmt}"
    client.app.state.desktop["save_dialog"] = lambda *_: target
    q_len = len(services.exporter.finished)
    r = client.post("/api/export", json={"format": fmt, "columns": ["name", "reviews", "hours"], **body})
    assert r.status_code == 200, r.text
    deadline = time.time() + 10
    while len(services.exporter.finished) == q_len and time.time() < deadline:
        time.sleep(0.02)
    assert target.exists() and not list(tmp_path.glob("*.part"))
    return target


def test_exports(client, services, places, tmp_path):
    places([make_place(1, nama="=1+1", jam_buka={"Senin": "09-17"}), make_place(2, nama="B\x01 & Co", latitude=None)])
    rows = list(csv.reader(export(client, services, tmp_path, "csv").open(encoding="utf-8-sig")))
    assert rows[0] == ["Name", "Reviews", "Opening hours"]
    assert rows[1:] == [["'=1+1", "10", "Monday 09-17"], ["B & Co", "20", ""]]
    ws = load_workbook(export(client, services, tmp_path, "xlsx")).active
    assert ws["A2"].value == "=1+1" and ws["A2"].data_type == "s" and ws["B3"].value == 20
    geo = json.loads(export(client, services, tmp_path, "geojson").read_text(encoding="utf-8"))
    assert [f["geometry"]["coordinates"] for f in geo["features"]] == [[106.81, -6.17]]
    assert geo["features"][0]["properties"]["name"] == "=1+1"


def test_export_edge_cases(client, places):
    assert client.post("/api/export", json={"format": "csv"}).status_code == 409       # nothing to export
    places([make_place(1)])
    client.app.state.desktop["save_dialog"] = lambda *_: None                            # dialog cancelled
    assert client.post("/api/export", json={"format": "csv"}).json() == {"id": None}


def test_settings_are_validated_and_saved(client, services):
    assert client.patch("/api/settings", json={"speed": "Warp"}).status_code == 422
    assert client.patch("/api/settings", json={"palette": "neon"}).status_code == 422
    assert client.patch("/api/settings", json={"palette": "ocean"}).json()["palette"] == "ocean"
    assert client.patch("/api/settings", json={"speed": "Safe", "theme": "dark"}).json()["theme"] == "dark"
    assert services.runner.state()["speed"] == "Safe"
    from backend.settings import Settings
    assert Settings().get("speed") == "Safe"
    client.patch("/api/settings", json={"speed": "Normal"})


def test_closing_cancels_a_running_export(client, services, places, tmp_path, monkeypatch):
    from backend import exporter
    places([make_place(1)])

    def endless(path, _keys, rows, tick):
        path.write_text("partial")
        while True:
            tick()

    monkeypatch.setitem(exporter.WRITERS, "csv", endless)
    client.app.state.desktop["save_dialog"] = lambda *_: tmp_path / "out.csv"
    assert client.post("/api/export", json={"format": "csv"}).json()["id"]
    services.exporter.shutdown()
    assert list(tmp_path.iterdir()) == []
