"""Fill a separate database with invented places, for screenshots and for trying the app without scanning.

    set PGDATABASE=google_maps_scraper_demo
    python scripts/seed_demo_db.py

Every name, phone number, email and website is made up (0800-0000-xxxx, example.com).
"""
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.core import db, setup_db, wilayah  # noqa: E402
from backend.core.config import db_params  # noqa: E402

KINDS = {
    "Kedai Kopi": ["Kopi", "Kedai Kopi"], "Restoran": ["Dapur", "Rumah Makan"], "Toko Roti": ["Roti", "Bakeri"],
    "Bengkel Mobil": ["Bengkel", "Servis Mobil"], "Salon Kecantikan": ["Salon", "Studio Rambut"],
    "Apotek": ["Apotek"], "Toko Buku": ["Toko Buku", "Pustaka"], "Hotel": ["Hotel", "Penginapan"],
    "Toko Bunga": ["Toko Bunga", "Florist"], "Servis Komputer": ["Servis Komputer", "Klinik Laptop"],
    "Pusat Kebugaran": ["Gym", "Studio Kebugaran"], "Laundry": ["Laundry", "Binatu"],
}
NAMES = ["Senja", "Pelangi", "Bintang Timur", "Cahaya", "Lestari", "Nusantara", "Mentari", "Arunika", "Sentosa", "Delima",
         "Kencana", "Anggrek", "Samudra", "Mandiri", "Harmoni", "Cendana", "Merpati", "Teratai", "Bahagia", "Rimba"]
STREETS = ["Contoh", "Melati Fiktif", "Kenanga Fiktif", "Mawar Fiktif", "Dahlia Fiktif"]
TOPICS = ["harga", "pelayanan", "tempat", "parkir", "suasana", "rasa", "antrean"]
CENTERS = {"31.71": (-6.18, 106.83), "31.74": (-6.27, 106.81)}   # Central and South Jakarta


def make(rnd: random.Random, i: int, area: wilayah.Area, center: tuple[float, float]) -> dict:
    kind = rnd.choice(list(KINDS))
    name = f"{rnd.choice(KINDS[kind])} {rnd.choice(NAMES)} {rnd.choice(['', '', 'Jaya', 'Baru', 'Dua'])}".strip()
    slug = "".join(c for c in name.lower() if c.isalnum()) + str(i)
    district = wilayah.get().by_kode[area.parent].nama
    site, rated = rnd.random() < 0.4, rnd.random() < 0.9
    rating = round(min(5, max(2.5, rnd.gauss(4.4, 0.4))), 1) if rated else None
    return {
        "place_key": f"0xde{i:x}:0x{i:x}", "nama": name, "kategori_utama": kind, "kategori": [kind],
        "alamat": f"Jl. {rnd.choice(STREETS)} No.{rnd.randint(1, 200)}, {area.nama}, Kec. {district}, {area.kota}",
        "kode_kelurahan": area.kode, "kelurahan": area.nama, "kecamatan": district, "kota": area.kota,
        "provinsi": area.provinsi, "latitude": center[0] + rnd.gauss(0, 0.02), "longitude": center[1] + rnd.gauss(0, 0.02),
        "telepon": f"0800-0000-{i:04d}" if rnd.random() < 0.75 else None,
        "website": f"https://{slug}.example.com" if site else None, "rating": rating,
        "jumlah_ulasan": int(rnd.lognormvariate(3.6, 1.3)) + 1 if rated else None,
        "status": "aktif" if rnd.random() < 0.97 else "tutup_permanen", "belum_diklaim": rnd.random() < 0.3,
        "_email": f"halo@{slug}.example.com" if site and rnd.random() < 0.6 else None,
    }


def main() -> int:
    if "demo" not in db_params()["dbname"]:
        raise SystemExit("Set PGDATABASE to a separate *demo* database first")
    if setup_db.main():
        return 1
    rnd = random.Random(7)
    with db.connect() as conn:
        if db.total_places(conn):
            raise SystemExit("This database already has places; nothing added")
        i = 0
        for city, center in CENTERS.items():
            villages = wilayah.get().kelurahan_di(city)
            places = []
            for area in villages:
                for _ in range(rnd.randint(40, 90)):
                    i += 1
                    places.append(make(rnd, i, area, center))
            db.upsert_places(conn, places)
            for p in places:
                if p["_email"]:
                    db.update_contacts(conn, p["place_key"], {"email": p["_email"]})
                if p["rating"] and rnd.random() < 0.5:
                    n = p["jumlah_ulasan"]
                    share = [0.03, 0.03, 0.09, 0.25, 0.6]
                    db.update_detail(conn, {
                        **p, "harga": f"Rp {rnd.choice([15, 25, 50])}–{rnd.choice([75, 100, 150])} rb",
                        "sebaran_rating": [round(n * s) for s in share],
                        "topik_ulasan": [[t, rnd.randint(2, 40)] for t in rnd.sample(TOPICS, 4)],
                        "jam_buka": {d: "08.00–21.00" for d in ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu")}
                        | {"Minggu": "09.00–17.00"}})
            name = f"Full Scan @ {len(villages)} villages, {wilayah.short_city(villages[0].kota)}"
            codes = [a.kode for a in villages]
            job = db.create_job(conn, name, "sapu", {"ketelitian": "Normal"}, codes)
            db.add_sources(conn, job, "demo", codes[0], [p["place_key"] for p in places])
            conn.execute("UPDATE job_areas a SET status = 'jenuh', queries = 120, ditemukan_di_area = "
                         "(SELECT count(*) FROM places p WHERE p.kode_kelurahan = a.kode_kelurahan) WHERE job_id = %s", (job,))
            db.bump_job(conn, job, len(places) * 3, len(places), len(villages) * 160)
            db.set_job_status(conn, job, "selesai")
        db.analyze(conn)
        print(f"{i} invented places added")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
