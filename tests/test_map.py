"""Region outlines, map points and the dashboard numbers."""

import struct

from conftest import CIDENG, make_place

from backend import shapes


def test_outlines_by_box_and_code(client, places):
    places([make_place(1)])
    cities = client.get("/api/regions/shapes", params={"level": 1}).json()
    assert len(cities) == 514 and next(c for c in cities if c["code"] == "31.71")["places"] == 1
    near = client.get("/api/regions/shapes", params={"level": 3, "box": "106.80,-6.18,106.82,-6.16"}).json()
    cideng = next(v for v in near if v["code"] == CIDENG)
    assert cideng["name"] == "Cideng" and cideng["villages"] == 1 and len(near) < 200
    assert client.get("/api/regions/shapes", params={"code": CIDENG}).json() == [cideng]
    # the outline really is where the village is
    ring = shapes.outer_ring(shapes.of([CIDENG])[0][1])
    assert all(106.79 < x < 106.83 and -6.20 < y < -6.15 for x, y in ring) and ring[0] == ring[-1]


def test_outlines_reject_bad_requests(client):
    for params in ({"box": "1,2,3"}, {"level": 9}, {"level": 3}):       # every village at once would be 30 MB
        assert client.get("/api/regions/shapes", params=params).status_code == 422
    assert client.get("/api/regions/shapes", params={"code": "99.99"}).json() == []
    assert client.get("/api/jobs/999999/shapes").status_code == 404


def test_points_are_compact_and_filtered(client, places):
    big = "0x2e69f5d2e764b12d:0xfedcba9876543210"
    places([make_place(1), make_place(2, place_key=big, rating=5.0, longitude=-179.5, latitude=52.25),
            make_place(3, latitude=None), make_place(4, status="tutup_permanen")])

    def points(**f):
        r = client.post("/api/places/points", json=f)
        n = struct.unpack_from("<I", r.content)[0]
        assert len(r.content) == 8 + n * 27
        coords = struct.unpack_from(f"<{2 * n}i", r.content, 8)
        keys = struct.unpack_from(f">{2 * n}Q", r.content, 8 + 8 * n)
        return {f"0x{keys[2 * i]:x}:0x{keys[2 * i + 1]:x}": coords[2 * i:2 * i + 2] for i in range(n)}

    assert points() == {"0x1:0x1": (106_810_000, -6_170_000), big: (-179_500_000, 52_250_000)}
    assert list(points(min_rating=5)) == [big]
    assert points(search="nothing like this") == {}
    assert list(points(box=[106.8, -6.2, 106.9, -6.1])) == ["0x1:0x1"] and points(box=[0, 0, 1, 1]) == {}
    assert client.post("/api/places/count", json={"box": [106.8, -6.2, 106.9, -6.1]}).json()["count"] == 1
    assert client.post("/api/places/count", json={"box": [1, 2, 3]}).status_code == 422


def test_overview(client, places):
    assert client.get("/api/overview").json()["places"] == 0
    places([make_place(1, telepon="021"), make_place(2, telepon="021", rating=4.0), make_place(3, website="https://a.id"),
            make_place(4, status="tutup_permanen", telepon="021"), make_place(5, rating=None, instagram="https://b.id")])
    o = client.get("/api/overview").json()
    assert (o["places"], o["open"], o["closed"]) == (5, 4, 1)
    assert (o["phone"], o["website"], o["social"], o["email"]) == (2, 1, 1, 0)
    assert o["leads"] == 1                                  # place 2: phone, no website, 4 stars, 20 reviews
    assert {r["from"]: r["count"] for r in o["ratings"] if r["count"]} == {4.0: 1, 4.5: 2}
    assert len(o["weeks"]) == 12 and o["weeks"][-1]["count"] == 5
    assert o["villages"] == 83_345 and o["categories"] == [{"name": "Kafe", "count": 4}]
    assert [(c["label"], c["count"]) for c in o["cities"]] == [("Jakarta Pusat", 4)]
