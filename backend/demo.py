"""Demo mode: a separate database filled with invented businesses, and a stand-in for Google.

Every village has a fixed set of made-up places that depends only on its code, so a demo scan
behaves like a real one (new places dry up, the village fills in) without any network traffic.
Phone numbers are 0800-0000-xxxx and websites are under example.com.
"""

import random
import time
from bisect import bisect
from datetime import UTC, datetime, timedelta
from functools import cache, lru_cache
from itertools import accumulate
from zlib import crc32

import psycopg
from psycopg.types.json import Jsonb

from . import shapes
from .core import db, wilayah
from .core.client import Stopped

KEY = "0xde"        # every demo place key starts with this
STALE_DAYS = 14     # older demo data is rebuilt, so "this week" never looks empty
PAGE = 50
# stage, follow up in so many days, note
LEADS = [("baru", None, ""), ("baru", None, ""), ("baru", 1, "Busy at lunch, call after 14:00"), ("baru", None, ""),
         ("dihubungi", -1, "No answer, try again"), ("dihubungi", 2, "Asked for a price list"),
         ("dihubungi", 5, "Owner is back next week"), ("berminat", 0, "Wants a simple site with a menu"),
         ("berminat", 3, "Sent two examples"), ("berhasil", None, "Site goes live this month"),
         ("gagal", None, "Already working with someone")]

# category: (weight, words that start a name)
KINDS = {
    "Warung Makan": (9, ["Warung Makan", "Warung Nasi", "Dapur"]), "Toko Kelontong": (9, ["Toko", "Warung"]),
    "Restoran": (6, ["Resto", "Rumah Makan"]), "Kedai Kopi": (6, ["Kopi", "Kedai Kopi"]), "Kafe": (4, ["Kafe"]),
    "Toko Pakaian": (5, ["Butik", "Toko Baju"]), "Laundry": (4, ["Laundry"]), "Salon Kecantikan": (4, ["Salon"]),
    "Pangkas Rambut": (3, ["Pangkas Rambut", "Barbershop"]), "Bengkel Motor": (4, ["Bengkel Motor", "Motor"]),
    "Bengkel Mobil": (2, ["Bengkel", "Auto Servis"]), "Cuci Mobil": (2, ["Cuci Mobil"]), "Apotek": (3, ["Apotek"]),
    "Klinik": (2, ["Klinik"]), "Dokter Gigi": (1, ["Klinik Gigi"]), "Toko Handphone": (4, ["Ponsel", "Cell"]),
    "Toko Bangunan": (3, ["Toko Bangunan", "TB"]), "Toko Elektronik": (2, ["Elektronik"]), "Minimarket": (3, ["Mart"]),
    "Toko Roti": (2, ["Roti", "Bakeri"]), "Toko Kue": (2, ["Kue", "Cake"]), "Katering": (2, ["Katering"]),
    "Bakso": (3, ["Bakso"]), "Mie Ayam": (2, ["Mie Ayam"]), "Seafood": (1, ["Seafood"]), "Sate": (2, ["Sate"]),
    "Percetakan": (2, ["Percetakan", "Digital Print"]), "Fotokopi": (2, ["Fotokopi"]), "Toko Buku": (1, ["Pustaka"]),
    "Toko Bunga": (1, ["Florist"]), "Penjahit": (2, ["Penjahit", "Modiste"]), "Optik": (1, ["Optik"]),
    "Hotel": (1, ["Hotel"]), "Guest House": (2, ["Guest House"]), "Kos": (3, ["Kos"]),
    "Pusat Kebugaran": (1, ["Gym"]), "Spa": (1, ["Spa"]), "Toko Mainan": (1, ["Toko Mainan"]),
    "Toko Hewan": (1, ["Pet Shop"]), "Servis Komputer": (2, ["Servis Laptop", "Komputer"]), "Kantor": (3, ["CV"]),
    "Agen Perjalanan": (1, ["Tour"]), "Tempat Kursus": (2, ["Kursus", "Bimbel"]), "Studio Foto": (1, ["Studio Foto"]),
}
NAMES = ["Senja", "Pelangi", "Bintang Timur", "Cahaya", "Lestari", "Nusantara", "Mentari", "Arunika", "Sentosa", "Delima",
         "Kencana", "Anggrek", "Samudra", "Mandiri", "Harmoni", "Cendana", "Merpati", "Teratai", "Bahagia", "Rimba",
         "Kejora", "Melati", "Purnama", "Rajawali", "Sekawan", "Tirta", "Utama", "Wijaya", "Zamrud", "Baruna",
         "Embun", "Fajar", "Gemilang", "Intan", "Jingga", "Kirana", "Lentera", "Mustika", "Permata", "Seruni"]
ENDINGS = ["", "", "", " Jaya", " Baru", " Dua", " Abadi", " Makmur", " Indah", " Sejati"]
STREETS = ["Contoh", "Melati Fiktif", "Kenanga Fiktif", "Mawar Fiktif", "Dahlia Fiktif", "Flamboyan Fiktif"]
TOPICS = ["harga", "pelayanan", "tempat", "parkir", "suasana", "rasa", "antrean", "kebersihan"]
DAYS = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
_KINDS = list(KINDS)
_WEIGHTS = list(accumulate(w for w, _ in KINDS.values()))

# what the demo database starts with: (city, weeks ago, share of the villages scanned, status)
CITIES = [("31.71", 9, 1, "selesai"), ("12.71", 8, 0.3, "selesai"), ("34.71", 7, 1, "selesai"), ("51.71", 6, 1, "selesai"),
          ("73.71", 5, 0.3, "selesai"), ("35.78", 4, 0.3, "selesai"), ("64.71", 3, 1, "selesai"),
          ("32.73", 2, 0.35, "selesai"), ("91.71", 1, 0.6, "selesai"), ("31.74", 0, 0.6, "dijeda")]


# ---- the invented places --------------------------------------------------------
def _inside(x: float, y: float, ring: list[tuple[float, float]]) -> bool:
    hit, (px, py) = False, ring[-1]
    for qx, qy in ring:
        if (qy > y) != (py > y) and x < (px - qx) * (y - qy) / (py - qy) + qx:
            hit = not hit
        px, py = qx, qy
    return hit


def _positions(rnd: random.Random, ring: list[tuple[float, float]], count: int) -> list[tuple[float, float]]:
    """Points inside the village, gathered around a few busy spots like real shops are."""
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    w, e, s, n = min(xs), max(xs), min(ys), max(ys)

    def anywhere() -> tuple[float, float]:
        for _ in range(60):
            x, y = rnd.uniform(w, e), rnd.uniform(s, n)
            if _inside(x, y, ring):
                return x, y
        return ring[0]

    spots, out = [anywhere() for _ in range(4)], []
    while len(out) < count:
        x, y = anywhere()
        if rnd.random() < 0.7:
            cx, cy = rnd.choice(spots)
            nx, ny = rnd.gauss(cx, (e - w) * 0.07), rnd.gauss(cy, (n - s) * 0.07)
            if _inside(nx, ny, ring):
                x, y = nx, ny
        out.append((round(x, 6), round(y, 6)))
    return out


@lru_cache(maxsize=512)
def places_in(code: str) -> list[dict]:
    """The village's places, in the form the parser returns for real results."""
    W = wilayah.get()
    village = W.by_kode[code]
    district = W.by_kode[village.parent].nama
    rnd = random.Random(crc32(code.encode()))
    urban = code.rsplit(".", 1)[1].startswith("1")
    count = rnd.randint(70, 190) if urban else rnd.randint(20, 70)
    outline = shapes.of([code])
    spots = _positions(rnd, shapes.outer_ring(outline[0][1]), count) if outline else [(None, None)] * count
    number, out = int(code.replace(".", "")), []
    for i, (lng, lat) in enumerate(spots):
        kind = _KINDS[bisect(_WEIGHTS, rnd.random() * _WEIGHTS[-1])]
        name = f"{rnd.choice(KINDS[kind][1])} {rnd.choice(NAMES)}{rnd.choice(ENDINGS)}"
        slug = f"{''.join(c for c in name.lower() if c.isalnum())}-{number % 10_000}{i}"
        site, rated = rnd.random() < 0.3, rnd.random() < 0.85
        reviews = int(rnd.lognormvariate(3.2, 1.4)) + 1 if rated else None
        hours = f"{rnd.randint(7, 10):02d}.00–{rnd.randint(17, 22)}.00"
        out.append({
            "place_key": f"{KEY}{number:x}:0x{i + 1:x}", "nama": name, "kategori_utama": kind, "kategori": [kind],
            "alamat": f"Jl. {rnd.choice(STREETS)} No.{rnd.randint(1, 200)}, {village.nama}, Kec. {district}, {village.kota}",
            "latitude": lat, "longitude": lng, "telepon": f"0800-0000-{rnd.randint(0, 9999):04d}" if rnd.random() < 0.7 else None,
            "website": f"https://{slug}.example.com" if site else None,
            "instagram": f"https://example.com/instagram/{slug}" if rnd.random() < 0.12 else None,
            "rating": round(min(5, max(1.5, rnd.gauss(4.4, 0.45))), 1) if rated else None, "jumlah_ulasan": reviews,
            "status": "aktif" if rnd.random() < 0.97 else "tutup_permanen", "belum_diklaim": rnd.random() < 0.3,
            "jam_buka": dict.fromkeys(DAYS[:6], hours) | {"Minggu": "Tutup" if rnd.random() < 0.4 else hours},
            "_wil_seg": f"{village.nama}, Kecamatan {district}", "_wil_kota": village.kota,
        })
    return out


def detail_of(place: dict) -> dict:
    rnd = random.Random(crc32(place["place_key"].encode()))
    n = place["jumlah_ulasan"]
    return {**place, "harga": f"Rp {rnd.choice([15, 25, 50])}–{rnd.choice([75, 100, 150])} rb",
            "sebaran_rating": [round(n * s) for s in (0.03, 0.03, 0.09, 0.25, 0.6)] if n else None,
            "topik_ulasan": [[t, rnd.randint(2, 40)] for t in rnd.sample(TOPICS, 4)] if n else None,
            "pemilik": None, "deskripsi_pemilik": None}


def email_of(website: str) -> str | None:
    host = website.removeprefix("https://")
    return f"halo@{host}" if crc32(host.encode()) % 10 < 6 else None


# ---- the stand-in for Google ----------------------------------------------------
@cache
def _villages_by_query() -> dict[str, str]:
    W = wilayah.get()
    return {W.query_suffix(a.kode): a.kode for a in W.by_kode.values()
            if a.level == 3 and a.parent in W.by_kode}


class DemoClient:
    """Same interface as MapsClient, plus the parser and website crawler the engine would use."""

    def __init__(self, throttle):
        self.throttle = throttle
        self.crawler = self

    def _wait(self, stop) -> None:
        if stop is not None and stop.is_set():
            raise Stopped
        self.throttle.acquire(stop)
        time.sleep(random.uniform(0.05, 0.25))
        self.throttle.success()

    def search(self, query: str, offset: int = 0, stop=None) -> list[dict]:
        self._wait(stop)
        keyword, _, location = query.partition(" in ")
        code = _villages_by_query().get(location)
        if code is None:
            return []
        words, here = keyword.lower(), places_in(code)
        hits = [p for p in here if words in p["kategori_utama"].lower() or p["kategori_utama"].lower() in words
                or words in p["nama"].lower()]
        # like the real thing, a search also returns a few places nobody asked for
        rnd = random.Random(crc32(query.encode()))
        extra = rnd.sample(here, min(len(here), 9))
        found = list({p["place_key"]: p for p in hits + extra}.values())
        return found[offset:offset + PAGE]

    def detail(self, key: str, stop=None) -> dict | None:
        self._wait(stop)
        number, index = (int(part, 16) for part in key.removeprefix(KEY).split(":"))
        digits = str(number)
        code = f"{digits[:2]}.{digits[2:4]}.{digits[4:6]}.{digits[6:]}"
        return detail_of(places_in(code)[index - 1]) if code in wilayah.get().by_kode else None

    @staticmethod
    def parse_place(payload: dict) -> dict:
        return dict(payload)

    parse_detail = parse_place

    def crawl(self, url: str, stop=None) -> dict:
        if stop is not None and stop.is_set():
            raise Stopped
        time.sleep(random.uniform(0.1, 0.4))
        email = email_of(url)
        return {"email": email} if email else {}


# ---- the starting data ------------------------------------------------------------
def prepare(conn: psycopg.Connection) -> None:
    """Fill the demo database, or rebuild it when its dates have grown old."""
    newest, foreign = conn.execute("SELECT max(first_seen), bool_or(place_key NOT LIKE %s) FROM places", (f"{KEY}%",)).fetchone()
    if foreign:
        return      # not ours: never touch it
    if newest is not None and datetime.now(UTC) - newest < timedelta(days=STALE_DAYS):
        return
    with conn.transaction():
        conn.execute("DELETE FROM jobs")
        conn.execute("DELETE FROM places")
        conn.execute("DROP INDEX IF EXISTS places_cari_trgm_idx")    # building it afterwards is several times faster
        for city, weeks, share, status in CITIES:
            _seed_city(conn, city, weeks, share, status)
        _seed_leads(conn)
    try:
        conn.execute(db.TRGM)
    except psycopg.Error:
        pass    # search works without it, only slower
    db.analyze(conn)


def _seed_leads(conn: psycopg.Connection) -> None:
    """A small pipeline with something in every stage."""
    keys = [r[0] for r in conn.execute(f"SELECT place_key FROM places WHERE website IS NULL AND telepon IS NOT NULL "
                                       f"ORDER BY {db.LEAD_SCORE} DESC, place_key LIMIT %s", (len(LEADS),))]
    db.add_leads(conn, keys)
    today = datetime.now().date()
    for key, (stage, days, note) in zip(keys, LEADS):
        follow_up = None if days is None else today + timedelta(days=days)
        db.update_lead(conn, key, {"tahap": stage, "tindak_lanjut": follow_up, "catatan": note})


def _seed_city(conn: psycopg.Connection, city: str, weeks: int, share: float, status: str) -> None:
    W = wilayah.get()
    villages = W.kelurahan_di(city)
    rnd = random.Random(city)
    done = villages[:max(1, round(len(villages) * share))]
    start = datetime.now(UTC) - timedelta(weeks=weeks, hours=5)
    listed = villages if status == "dijeda" else done
    name = f"Full Scan @ {len(listed)} villages, {wilayah.short_city(villages[0].kota)}"
    params = {"ketelitian": "Normal", "lokasi": name.partition(" @ ")[2]}
    job = db.create_job(conn, name, "sapu", params, [a.kode for a in listed])
    found = {a.kode: [p for p in places_in(a.kode) if rnd.random() < 0.93] for a in done}
    total = sum(map(len, found.values()))

    cols = ["place_key", "nama", "kategori_utama", "alamat", "latitude", "longitude", "telepon", "website", "instagram", "rating",
            "jumlah_ulasan", "status", "belum_diklaim", "jam_buka"]
    more = ["kategori", "kode_kelurahan", "kelurahan", "kecamatan", "kota", "provinsi", "email", "email_dicek_at", "harga",
            "sebaran_rating", "topik_ulasan", "detail_at", "first_seen", "last_seen"]
    with conn.cursor() as cur:
        with cur.copy(f"COPY places ({', '.join(cols + more)}) FROM STDIN") as out:
            for i, area in enumerate(done):
                seen = start + timedelta(minutes=2 * i)
                region = [area.kode, area.nama, W.by_kode[area.parent].nama, area.kota, area.provinsi]
                for p in found[area.kode]:
                    extra = detail_of(p) if rnd.random() < 0.4 else {}
                    email = email_of(p["website"]) if p["website"] else None
                    topics = extra.get("topik_ulasan")
                    out.write_row([Jsonb(p[c]) if c == "jam_buka" else p[c] for c in cols]
                                  + [p["kategori_utama"], *region, email, seen if p["website"] else None, extra.get("harga"),
                                     extra.get("sebaran_rating"), Jsonb(topics) if topics else None,
                                     seen if extra else None, seen, seen])
        with cur.copy("COPY place_categories (place_key, kategori, urutan) FROM STDIN") as out:
            for places in found.values():
                for p in places:
                    out.write_row((p["place_key"], p["kategori_utama"], 0))
        with cur.copy("COPY place_sources (place_key, job_id, keyword, kode_kelurahan) FROM STDIN") as out:
            for code, places in found.items():
                for p in places:
                    out.write_row((p["place_key"], job, p["kategori_utama"].lower(), code))
        cur.executemany("UPDATE job_areas SET status = 'jenuh', queries = %s, ditemukan_di_area = %s "
                        "WHERE job_id = %s AND kode_kelurahan = %s",
                        [(rnd.randint(70, 160), len(places), job, code) for code, places in found.items()])
    end = start + timedelta(minutes=2 * len(done))
    conn.execute("UPDATE jobs SET status = %s, total_ditemukan = %s, total_baru = %s, requests = %s, dibuat_at = %s, "
                 "diperbarui_at = %s, selesai_at = %s WHERE id = %s",
                 (status, total * 5, total, len(done) * 150, start, end, end if status == "selesai" else None, job))
