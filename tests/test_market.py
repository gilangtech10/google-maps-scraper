"""The market page: what is usual, what is missing, and when there is too little data to say so."""

import itertools

import pytest
from conftest import CIDENG, GAMBIR, make_place

MENTENG = "31.71.06.1004"
AREAS = {CIDENG: ("Cideng", "Gambir"), GAMBIR: ("Gambir", "Gambir"), MENTENG: ("Cikini", "Menteng")}


@pytest.fixture
def town(client, services, places):
    """Two full districts: Gambir has plenty of cafés, Menteng one very popular café among many shops."""
    ids = itertools.count(1)

    def add(code, kind, n, **over):
        village, district = AREAS[code]
        places([make_place(next(ids), kode_kelurahan=code, kelurahan=village, kecamatan=district, kategori=[kind],
                           kategori_utama=kind, **{"jumlah_ulasan": 10, **over}) for _ in range(n)])
    add(CIDENG, "Kafe", 12)
    add(CIDENG, "Toko", 28)
    add(GAMBIR, "Kafe", 7, rating=3.5, website="https://a.id")
    add(MENTENG, "Kafe", 1, jumlah_ulasan=500)
    add(MENTENG, "Toko", 32)
    add(MENTENG, "Kafe", 5, status="tutup_permanen")
    from backend.core import wilayah
    codes = [a.kode for a in wilayah.get().kelurahan_di("31.71")]
    with services.pool.connection() as conn:
        job = conn.execute("INSERT INTO jobs (nama, mode) VALUES ('x', 'sapu') RETURNING id").fetchone()[0]
        conn.cursor().executemany("INSERT INTO job_areas (job_id, kode_kelurahan, urutan, status) VALUES (%s, %s, 0, 'selesai')",
                                  [(job, c) for c in codes])
    services.cache.clear()


def areas(client, **params):
    r = client.get("/api/market/areas", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_where_a_category_is_missing(client, town):
    r = areas(client, category="Kafe", parent="31.71")
    assert [p["name"] for p in r["scope"]["path"]] == ["DKI Jakarta", "Jakarta Pusat"] and r["scope"]["scanned"] == 1
    gambir, menteng = r["rows"]
    # 20 of 80 businesses are cafés, so a quarter is usual
    assert (gambir["name"], gambir["places"], gambir["usual"], gambir["opening"]) == ("Gambir", 19, 11.8, False)
    assert (menteng["name"], menteng["places"], menteng["usual"], menteng["opening"]) == ("Menteng", 1, 8.2, True)
    assert (menteng["reviews_each"], menteng["rating"], menteng["weak"], menteng["no_website"]) == (500, 4.5, 0, 1)
    assert gambir["weak"] == pytest.approx(7 / 19) and gambir["no_website"] == pytest.approx(12 / 19)
    # the filter leads to exactly these places
    assert client.post("/api/places/count", json={**gambir["filter"], "category": "Kafe"}).json()["count"] == 19

    villages = areas(client, category="Kafe", parent="31.71.01")["rows"]
    assert [(v["name"], v["places"]) for v in villages] == [("Cideng", 12), ("Gambir", 7)]
    assert [(c["name"], c["places"]) for c in areas(client, category="Kafe")["rows"]] == [("Jakarta Pusat", 20)]
    assert areas(client, category="Hotel", parent="31.71")["rows"] == []


def test_popular_is_not_enough_when_scanning_is_unfinished(client, services, town):
    with services.pool.connection() as conn:
        conn.execute("DELETE FROM job_areas WHERE kode_kelurahan LIKE '31.71.06%'")
    services.cache.clear()
    menteng = areas(client, category="Kafe", parent="31.71")["rows"][1]
    assert menteng["scanned"] == 0 and menteng["opening"] is False


def test_what_a_region_is_missing(client, town):
    r = client.get("/api/market/categories", params={"parent": "31.71.06"}).json()
    rows = {x["name"]: x for x in r["rows"]}
    assert (rows["Toko"]["places"], rows["Toko"]["usual"], rows["Toko"]["opening"]) == (32, 24.8, False)
    assert (rows["Kafe"]["places"], rows["Kafe"]["usual"], rows["Kafe"]["opening"]) == (1, 8.2, True)
    gambir = {x["name"]: x for x in client.get("/api/market/categories", params={"parent": GAMBIR}).json()["rows"]}
    # not one shop where four or five would be usual
    assert (gambir["Toko"]["places"], gambir["Toko"]["reviews_each"], gambir["Toko"]["opening"]) == (0, None, True)
    country = client.get("/api/market/categories").json()["rows"]
    assert [(x["name"], x["usual"], x["opening"]) for x in country] == [("Toko", None, False), ("Kafe", None, False)]


def test_unknown_regions_and_empty_data(client):
    assert client.get("/api/market/areas", params={"category": "Kafe", "parent": "99"}).status_code == 404
    assert client.get("/api/market/categories", params={"parent": "31.7%"}).status_code == 404
    assert areas(client, category="Kafe")["rows"] == [] and client.get("/api/market/categories").json()["rows"] == []
