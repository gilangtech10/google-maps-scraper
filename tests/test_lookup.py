"""Everything about one place, fetched when someone asks for it."""

import time

import pytest
from conftest import make_place

from backend.core import db, kinds, parser
from backend.core import engine as engine_module
from backend.core.client import Blocked

KEY = "0x1:0x1"
PHOTO = "https://lh3.googleusercontent.com/grass-cs/{}=w86-h114-k-no"
STREET = "https://streetviewpixels-pa.googleapis.com/v1/thumbnail?panoid={}&w=211&h=120&yaw=1"


def nest(node: list, path: tuple, value) -> None:
    """Puts a value deep inside nested lists, the way Google's payloads look."""
    for i, step in enumerate(path):
        node.extend([None] * (step + 1 - len(node)))
        if i == len(path) - 1:
            node[step] = value
        else:
            node[step] = node[step] or []
            node = node[step]


def entry(name: str, url: str) -> list:
    return [name, 10, 12, "", None, None, [url]]


def payload(website=None) -> list:
    p: list = [None] * 230
    for path, value in {(10,): KEY, (11,): "Place 1", (13,): ["Kafe"], (4, 7): 4.5, (4, 8): 12, (4, 2): "Rp 25-50 rb",
                        (7, 0): website,
                        (72, 0): [entry("a", PHOTO.format("a"))],
                        (51, 0): [entry("a", PHOTO.format("a")), entry("b", PHOTO.format("b")), entry("x", "https://evil.example/x.jpg")],
                        (37, 0): [entry("s", STREET.format("s")), entry("t", STREET.format("t"))]}.items():
        nest(p, path, value)
    review: list = []
    for path, value in {(0, 1, 2): 1_783_265_235_525_449, (0, 1, 4, 5, 0): "Ani", (0, 2, 0, 0): 5, (0, 2, 15, 0, 0): "Enak",
                        (0, 2, 2): [["r", entry("r", PHOTO.format("r"))]], (0, 3, 14, 0, 0): "Terima kasih"}.items():
        nest(review, path, value)
    nest(p, (175, 9, 0, 0), [review, [["no stars"]]])
    return p


@pytest.fixture
def google(services, monkeypatch):
    class Fake:
        answer = payload("https://kafe.id")
        asked: list = []

        def __init__(self, throttle):
            self.asked.clear()
            self.crawler = self

        def detail(self, key, stop=None):
            self.asked.append(key)
            if isinstance(self.answer, Exception):
                raise self.answer
            return self.answer

        def crawl(self, url, stop=None):
            self.asked.append(url)
            return {"email": "halo@kafe.id", "instagram": "https://instagram.com/kafe"}

    monkeypatch.setattr(engine_module, "MapsClient", Fake)
    yield Fake
    services.runner.throttle.pause_until = 0


def test_photos_and_reviews_from_the_payload():
    photos = parser.parse_photos(payload())
    assert [p["small"].split("/")[-1] for p in photos[:2]] == ["a=w480-h320-k-no", "b=w480-h320-k-no"]
    # no doubles, only Google's own, and one street view at the end
    assert len(photos) == 3 and photos[2]["street"] and "w=1200&h=900" in photos[2]["large"]
    assert parser.parse_reviews(payload()) == [{
        "name": "Ani", "stars": 5, "at": 1_783_265_235_525, "text": "Enak", "reply": "Terima kasih",
        "photos": [{"small": PHOTO.format("r").replace("w86-h114", "w480-h320"), "street": False,
                    "large": PHOTO.format("r").replace("w86-h114", "w1200-h900")}]}]
    for nothing in (None, [], {"nama": "demo"}):
        assert parser.parse_photos(nothing) == [] and parser.parse_reviews(nothing) == []


def test_details_are_fetched_and_kept(client, places, google):
    places([make_place(1)])
    before = client.get(f"/api/places/{KEY}").json()
    assert before["photos"] == [] and before["details_at"] is None and before["kind"] == kinds.FOOD
    after = client.post(f"/api/places/{KEY}/details").json()
    assert after["price"] == "Rp 25-50 rb" and len(after["photos"]) == 3 and after["top_reviews"][0]["name"] == "Ani"
    assert after["village"] == "Cideng"                 # the region found by the scan stays
    assert client.get(f"/api/places/{KEY}").json() == after and google.asked == [KEY]

    found = client.post(f"/api/places/{KEY}/contacts").json()
    assert found["email"] == "halo@kafe.id" and found["website_checked_at"] and google.asked == [KEY, "https://kafe.id"]


def test_failures_say_what_to_do_and_change_nothing(client, services, places, google):
    places([make_place(1)])
    assert client.post("/api/places/0x9:0x9/details").status_code == 404 and google.asked == []
    for answer, words in ((None, "nothing"), (OSError("offline"), "internet"), (Blocked("429"), "break")):
        google.answer = answer
        r = client.post(f"/api/places/{KEY}/details")
        assert r.status_code == 503 and words in r.json()["detail"]
    asked = len(google.asked)
    services.runner.throttle.pause_until = time.monotonic() + 120
    assert "2 min" in client.post(f"/api/places/{KEY}/details").json()["detail"] and len(google.asked) == asked
    assert client.get(f"/api/places/{KEY}").json()["details_at"] is None
    # without a website there is nothing to visit
    assert client.post(f"/api/places/{KEY}/contacts").json()["website_checked_at"] is None


def test_kinds():
    expected = {"Kedai Kopi": kinds.FOOD, "Toko Roti": kinds.SHOP, "Fotokopi": kinds.SERVICE, "Dokter Gigi": kinds.HEALTH,
                "Hotel": kinds.STAY, "Masjid": kinds.PUBLIC, "Kantor Perusahaan": kinds.OFFICE, "Grosir makanan": kinds.OFFICE,
                "Stasiun Pengisian Kendaraan Listrik": kinds.SERVICE, "Komplek perumahan": kinds.OTHER, None: kinds.OTHER}
    assert {category: kinds.kind_of(category) for category in expected} == expected


def test_every_point_carries_its_kind(client, services, places):
    places([make_place(1), make_place(2, kategori_utama="Hotel", kategori=["Hotel"]),
            make_place(3, kategori_utama=None, kategori=[])])
    with services.pool.connection() as conn:
        coords, keys, found = db.map_points(conn, {"cari": "Place"})
    by_key = {int.from_bytes(keys[16 * i:16 * i + 8]): tuple(found[3 * i:3 * i + 3]) for i in range(3)}
    # the second byte grows with the number of reviews: 10, 20 and 30 of them; the third is the lead score
    assert by_key == {1: (kinds.FOOD, 47, 59), 2: (kinds.STAY, 60, 61), 3: (kinds.OTHER, 68, 61)} and len(coords) == 24


def test_cards_keep_the_order_they_were_asked_in(client, places):
    places([make_place(1, telepon="021"), make_place(2)])
    cards = client.post("/api/places/cards", json={"keys": ["0x2:0x2", "0x9:0x9", KEY, KEY]}).json()
    assert [(c["name"], c["phone"], c["reviews"]) for c in cards] == [("Place 2", None, 20), ("Place 1", "021", 10)]
    assert client.post("/api/places/cards", json={"keys": ["x"] * 501}).status_code == 422


def test_kinds_can_be_hidden_everywhere(client, places):
    places([make_place(1), make_place(2, kategori_utama="Hotel", kategori=["Hotel"]),
            make_place(3, kategori_utama=None, kategori=[])])

    def left(*hidden):
        f = {"hide_kinds": list(hidden)}
        rows = client.post("/api/places/query", json={"filter": f, "order": "name", "desc": False}).json()["rows"]
        assert client.post("/api/places/count", json=f).json()["count"] == len(rows)
        return [r["name"] for r in rows]

    assert left() == ["Place 1", "Place 2", "Place 3"]
    assert left(kinds.STAY) == ["Place 1", "Place 3"]
    assert left(kinds.OTHER, kinds.FOOD) == ["Place 2"]
    assert client.post("/api/places/count", json={"min_score": 60}).json()["count"] == 2
    assert client.post("/api/places/count", json={"hide_kinds": [9]}).status_code == 422
