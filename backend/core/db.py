"""Lapisan PostgreSQL: skema, upsert anti-duplikat, job/task untuk resume, query UI."""

import csv
from datetime import datetime

import psycopg
from psycopg.types.json import Jsonb

from .config import KATEGORI_SAPU_FILE, WILAYAH_CSV, db_params
from .kinds import OTHER, kind_of

SCHEMA = """
CREATE TABLE IF NOT EXISTS places (
    place_key         text PRIMARY KEY,
    place_id          text,
    cid               text,
    nama              text NOT NULL,
    kategori_utama    text,
    kategori          text,
    alamat            text,
    kode_pos          text,
    kode_kelurahan    text,
    kelurahan         text,
    kecamatan         text,
    kota              text,
    provinsi          text,
    latitude          double precision,
    longitude         double precision,
    telepon           text,
    website           text,
    email             text,
    instagram         text,
    facebook          text,
    tiktok            text,
    whatsapp          text,
    rating            numeric(2,1),
    jumlah_ulasan     integer,
    status            text NOT NULL DEFAULT 'aktif',
    belum_diklaim     boolean,
    deskripsi         text,
    atribut           jsonb,
    jam_ramai         jsonb,
    jam_buka          jsonb,
    link_reservasi    text,
    link_pesan        text,
    harga             text,
    sebaran_rating    integer[],
    pemilik           text,
    topik_ulasan      jsonb,
    deskripsi_pemilik text,
    payload_mentah    bytea,
    payload_detail    bytea,
    detail_at         timestamptz,
    email_dicek_at    timestamptz,
    first_seen        timestamptz NOT NULL DEFAULT now(),
    last_seen         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS places_kel_idx      ON places (kode_kelurahan);
CREATE INDEX IF NOT EXISTS places_katutama_idx ON places (kategori_utama);
CREATE INDEX IF NOT EXISTS places_rating_idx   ON places (rating DESC NULLS LAST);
-- kecil (±8 MB/juta baris berkat deduplikasi) tapi membuat hitungan default "Hide closed"
-- index-only: 1,16 juta baris 81 ms vs 540 ms lewat places_wil_idx
CREATE INDEX IF NOT EXISTS places_status_idx   ON places (status);
CREATE INDEX IF NOT EXISTS places_nama_sort_idx ON places (nama);
CREATE INDEX IF NOT EXISTS places_telepon_idx ON places (telepon) WHERE telepon IS NOT NULL;
-- Satu indeks untuk semua filter wilayah (PG18 skip scan: "kota = X" saja pun
-- memakainya) sekaligus sumber dropdown tab Data tanpa membaca tabel (index-only).
-- Terukur di 1,16 juta baris: dropdown 4x650 ms -> 1x490 ms, hitung per kota 11 ms.
CREATE INDEX IF NOT EXISTS places_wil_idx ON places (provinsi, kota, kecamatan, kelurahan)
    INCLUDE (status, place_key);
DROP INDEX IF EXISTS places_kec_idx;
DROP INDEX IF EXISTS places_kota_idx;
DROP INDEX IF EXISTS places_nama_idx;
DROP INDEX IF EXISTS places_first_seen_idx;
CREATE INDEX IF NOT EXISTS places_terbaru_idx   ON places (first_seen DESC NULLS LAST, place_key);

CREATE TABLE IF NOT EXISTS place_categories (
    place_key text NOT NULL REFERENCES places(place_key) ON DELETE CASCADE,
    kategori  text NOT NULL,
    urutan    smallint NOT NULL,
    PRIMARY KEY (place_key, kategori)
);
CREATE INDEX IF NOT EXISTS place_categories_kat_idx ON place_categories (kategori);

CREATE TABLE IF NOT EXISTS jobs (
    id              serial PRIMARY KEY,
    nama            text NOT NULL,
    mode            text NOT NULL,          -- sapu | keyword | detail | email
    params          jsonb NOT NULL DEFAULT '{}',
    status          text NOT NULL DEFAULT 'menunggu',
    total_ditemukan integer NOT NULL DEFAULT 0,
    total_baru      integer NOT NULL DEFAULT 0,
    requests        integer NOT NULL DEFAULT 0,
    dibuat_at       timestamptz NOT NULL DEFAULT now(),
    diperbarui_at   timestamptz NOT NULL DEFAULT now(),
    selesai_at      timestamptz
);

CREATE TABLE IF NOT EXISTS job_areas (
    job_id            integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    kode_kelurahan    text NOT NULL,
    urutan            integer NOT NULL,
    status            text NOT NULL DEFAULT 'menunggu',   -- menunggu | berjalan | jenuh | selesai
    queries           integer NOT NULL DEFAULT 0,
    ditemukan_di_area integer NOT NULL DEFAULT 0,
    PRIMARY KEY (job_id, kode_kelurahan)
);

CREATE TABLE IF NOT EXISTS tasks (
    id             bigserial PRIMARY KEY,
    job_id         integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    kode_kelurahan text NOT NULL,
    keyword        text NOT NULL,
    prioritas      real NOT NULL DEFAULT 0,
    status         text NOT NULL DEFAULT 'menunggu',      -- menunggu | selesai | gagal | dilewati
    halaman        integer NOT NULL DEFAULT 0,
    jumlah_hasil   integer NOT NULL DEFAULT 0,
    jumlah_baru    integer NOT NULL DEFAULT 0,
    di_area        integer NOT NULL DEFAULT 0,
    baru_di_area   integer NOT NULL DEFAULT 0,
    pesan_error    text,
    diperbarui_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (job_id, kode_kelurahan, keyword)
);
CREATE INDEX IF NOT EXISTS tasks_job_status_idx ON tasks (job_id, status);

-- Scan yang berulang sendiri. Waktunya waktu lokal komputer ini.
CREATE TABLE IF NOT EXISTS jadwal (
    id           serial PRIMARY KEY,
    nama         text NOT NULL,
    pemindaian   jsonb NOT NULL,            -- villages, keywords, depth, find_emails, fetch_details
    tiap_hari    integer NOT NULL CHECK (tiap_hari > 0),
    jam          time NOT NULL,
    berikutnya   timestamp NOT NULL,
    aktif        boolean NOT NULL DEFAULT true,
    job_terakhir integer REFERENCES jobs(id) ON DELETE SET NULL,
    dibuat_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS place_sources (
    place_key      text NOT NULL REFERENCES places(place_key) ON DELETE CASCADE,
    job_id         integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    keyword        text NOT NULL,
    kode_kelurahan text NOT NULL,
    ditemukan_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (place_key, job_id, keyword, kode_kelurahan)
);

-- Calon pelanggan yang dipilih pengguna (halaman Leads).
CREATE TABLE IF NOT EXISTS leads (
    place_key     text PRIMARY KEY REFERENCES places(place_key) ON DELETE CASCADE,
    tahap         text NOT NULL DEFAULT 'baru',   -- baru | dihubungi | berminat | berhasil | gagal
    catatan       text NOT NULL DEFAULT '',
    tindak_lanjut date,
    dibuat_at     timestamptz NOT NULL DEFAULT now(),
    diperbarui_at timestamptz NOT NULL DEFAULT now()
);

-- Nilai lama yang ditimpa scan berikutnya; "sampai" = hari terakhir nilai itu terlihat.
-- Lewat trigger agar scan, detail, dan restore semuanya tercatat. Perubahan di hari yang sama diabaikan.
CREATE TABLE IF NOT EXISTS place_history (
    place_key     text NOT NULL REFERENCES places(place_key) ON DELETE CASCADE,
    sampai        date NOT NULL,
    rating        numeric(2,1),
    jumlah_ulasan integer,
    status        text NOT NULL,
    dicatat_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (place_key, sampai)
);
ALTER TABLE place_history ADD COLUMN IF NOT EXISTS dicatat_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS place_history_waktu_idx ON place_history (dicatat_at);
CREATE OR REPLACE FUNCTION catat_riwayat() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.last_seen::date < NEW.last_seen::date THEN
        INSERT INTO place_history (place_key, sampai, rating, jumlah_ulasan, status)
        VALUES (OLD.place_key, OLD.last_seen::date, OLD.rating, OLD.jumlah_ulasan, OLD.status) ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER places_riwayat AFTER UPDATE OF rating, jumlah_ulasan, status ON places FOR EACH ROW
    WHEN ((OLD.rating, OLD.jumlah_ulasan, OLD.status) IS DISTINCT FROM (NEW.rating, NEW.jumlah_ulasan, NEW.status))
    EXECUTE FUNCTION catat_riwayat();

CREATE TABLE IF NOT EXISTS wilayah (
    kode           text PRIMARY KEY,
    nama           text NOT NULL,
    level          smallint NOT NULL,
    kode_induk     text,
    kota_kabupaten text,
    provinsi       text
);
CREATE INDEX IF NOT EXISTS wilayah_induk_idx ON wilayah (kode_induk);

CREATE TABLE IF NOT EXISTS kategori_sapu (
    kategori   text PRIMARY KEY,
    sumber     text NOT NULL,                  -- bawaan | ditemukan
    urutan     integer NOT NULL DEFAULT 1000,
    dipakai    integer NOT NULL DEFAULT 0,
    total_baru integer NOT NULL DEFAULT 0
);

-- Tempat dengan nomor telepon sama (10 digit terakhir). Hanya penanda: bisa jadi
-- cabang asli, bisa jadi pin ganda yang didaftarkan pemiliknya sendiri.
CREATE OR REPLACE VIEW kemungkinan_duplikat AS
WITH t AS (
    SELECT place_key, nama, alamat, telepon, kelurahan,
           right(regexp_replace(telepon, '[^0-9]', '', 'g'), 10) AS nomor
    FROM places WHERE telepon IS NOT NULL
)
SELECT t.* FROM t
WHERE t.nomor IN (SELECT nomor FROM t GROUP BY nomor HAVING count(*) > 1)
ORDER BY t.nomor, t.nama;
"""

# Kolom hasil pencarian. Nilai baru dipakai kalau ada; kalau kosong, nilai lama
# dipertahankan (Google sering mengirim data tidak lengkap).
SEARCH_COLS = ["place_id", "cid", "nama", "kategori_utama", "kategori",
               "alamat", "kode_pos", "kode_kelurahan", "kelurahan", "kecamatan", "kota",
               "provinsi", "latitude", "longitude", "telepon", "website", "instagram",
               "facebook", "tiktok", "whatsapp", "rating", "jumlah_ulasan", "status",
               "belum_diklaim", "deskripsi", "atribut", "jam_ramai", "jam_buka",
               "link_reservasi", "link_pesan", "payload_mentah"]
# Selalu ambil nilai terbaru (status bisa berubah jadi tutup, klaim bisa berubah).
ALWAYS_NEW = {"status", "belum_diklaim"}
DETAIL_COLS = ["harga", "sebaran_rating", "pemilik", "topik_ulasan", "deskripsi_pemilik",
               "payload_detail"]
JSON_COLS = {"atribut", "jam_ramai", "jam_buka", "topik_ulasan"}
# Skor 0-100: seberapa butuh (tanpa website 40, belum diklaim 15, tanpa medsos 5), bisa
# ditelepon (15), dan seberapa ramai (rating 4+ 10, jumlah ulasan sampai 15).
LEAD_SCORE = """(CASE WHEN status <> 'aktif' THEN 0 ELSE
    CASE WHEN website IS NULL THEN 40 ELSE 0 END + CASE WHEN belum_diklaim THEN 15 ELSE 0 END
    + CASE WHEN coalesce(instagram, facebook, tiktok) IS NULL THEN 5 ELSE 0 END
    + CASE WHEN coalesce(telepon, whatsapp) IS NOT NULL THEN 15 ELSE 0 END
    + CASE WHEN rating >= 4 THEN 10 ELSE 0 END
    + least(15, floor(2 * ln(1 + coalesce(jumlah_ulasan, 0))))::int END)"""


# Halaman Leads mengurutkan menurut skor: tanpa indeks ini seluruh tabel dibaca & diurutkan tiap kali.
# Bila rumus skor berubah, ganti juga nama indeksnya.
LEAD_INDEX = f"""
CREATE INDEX IF NOT EXISTS places_skor1_idx ON places (({LEAD_SCORE}) DESC NULLS LAST, place_key) WHERE status = 'aktif';
"""


def _lead_col(col: str) -> str:
    return f"(SELECT l.{col} FROM leads l WHERE l.place_key = places.place_key)"


# Kolom turunan: tidak disimpan (hemat ruang), dihitung saat dibaca.
COMPUTED = {
    "skor": LEAD_SCORE,
    "tahap": _lead_col("tahap"),
    "tindak_lanjut": _lead_col("tindak_lanjut"),
    "catatan": _lead_col("catatan"),
    "data_id": "place_key",
    "link": "('https://www.google.com/maps/place/data=!4m2!3m1!1s' || place_key)",
}
# Dulu disimpan, kini dibuang: foto_url (183 B/baris, kolom terbesar di tabel utama),
# link & data_id (turunan place_key), zona_waktu & mid (tak terpakai). Semua masih
# bisa dibangun ulang dari payload_mentah.
DROPPED_COLS = ["foto_url", "link", "data_id", "zona_waktu", "mid"]


def col_sql(col: str) -> str:
    """Ekspresi SELECT untuk sebuah kolom tab Data (kolom turunan diberi alias)."""
    return f"{COMPUTED[col]} AS {col}" if col in COMPUTED else col


def order_sql(col: str) -> str:
    return COMPUTED.get(col, col)


def connect() -> psycopg.Connection:
    return psycopg.connect(**db_params(), autocommit=True)


def _place_columns(conn) -> dict[str, bool]:
    """{kolom: boleh NULL} tabel places."""
    return {r[0]: r[1] == "YES" for r in conn.execute(
        "SELECT column_name, is_nullable FROM information_schema.columns "
        "WHERE table_schema = current_schema() AND table_name = 'places'")}


def migrate(conn: psycopg.Connection) -> None:
    """Ubah DB lama agar sesuai SCHEMA; aman diulang dan murah bila sudah pernah jalan."""
    cols = _place_columns(conn)
    if cols.get("status"):
        # status wajib terisi: filter "coalesce(status,...)" membuat perkiraan baris planner
        # meleset (187 vs 36.997) sehingga ia memilih nested loop 37 ribu kali.
        conn.execute("UPDATE places SET status = 'aktif' WHERE status IS NULL")
        conn.execute("ALTER TABLE places ALTER COLUMN status SET DEFAULT 'aktif'")
        conn.execute("ALTER TABLE places ALTER COLUMN status SET NOT NULL")
    drop = [c for c in DROPPED_COLS if c in cols]
    if drop:
        conn.execute("ALTER TABLE places " + ", ".join(f"DROP COLUMN {c}" for c in drop))
        # DROP COLUMN hanya menyembunyikan kolom; tulis ulang tabel agar ruangnya kembali
        conn.execute("VACUUM FULL places")
        # VACUUM FULL mengosongkan visibility map -> index-only scan kembali membaca tabel
        # (hitungan 81 ms -> 670 ms) sampai VACUUM biasa berjalan. Jalankan sekarang.
        conn.execute("VACUUM (ANALYZE) places")
# Pencarian teks "%kopi%" tanpa indeks = memindai seluruh tabel.
SEARCH_EXPR = "(coalesce(nama,'') || ' ' || coalesce(alamat,'') || ' ' || coalesce(kategori,''))"
TRGM = f"""
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS places_cari_trgm_idx ON places USING gin ({SEARCH_EXPR} gin_trgm_ops);
"""


def ensure_schema(conn: psycopg.Connection) -> None:
    conn.execute(SCHEMA)
    migrate(conn)
    conn.execute(LEAD_INDEX)
    try:
        conn.execute(TRGM)
    except psycopg.Error:
        pass  # tanpa pg_trgm pencarian tetap jalan, hanya lebih lambat
    sync_wilayah(conn)
    sync_kategori_sapu(conn)


def sync_wilayah(conn: psycopg.Connection) -> int:
    with WILAYAH_CSV.open(encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh))
    if conn.execute("SELECT count(*) FROM wilayah").fetchone()[0] == len(rows):
        return 0
    conn.execute("TRUNCATE wilayah")
    with conn.cursor().copy("COPY wilayah (kode, nama, level, kode_induk, kota_kabupaten, provinsi) "
                            "FROM STDIN") as cp:
        for r in rows:
            cp.write_row((r["kode"], r["nama"], int(r["level"]), r["parent"] or None,
                          r["kota_kabupaten"] or None, r["provinsi"] or None))
    return len(rows)


def load_seed_categories() -> list[str]:
    out = []
    for line in KATEGORI_SAPU_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and line.lower() not in out:
            out.append(line.lower())
    return out


def sync_kategori_sapu(conn: psycopg.Connection) -> None:
    seeds = load_seed_categories()
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO kategori_sapu (kategori, sumber, urutan) VALUES (%s, 'bawaan', %s) "
            "ON CONFLICT (kategori) DO UPDATE SET urutan = LEAST(kategori_sapu.urutan, EXCLUDED.urutan)",
            [(k, i) for i, k in enumerate(seeds)])


def _adapt(col: str, val):
    if col in JSON_COLS and val is not None:
        return Jsonb(val)
    if col == "kategori" and isinstance(val, list):
        return "; ".join(val) or None
    return val


def upsert_places(conn: psycopg.Connection, places: list[dict]) -> set[str]:
    """Simpan/perbarui tempat. Kembalikan place_key yang BARU (belum ada sebelumnya)."""
    if not places:
        return set()
    uniq = {p["place_key"]: p for p in places}
    keys = list(uniq)
    existing = {r[0] for r in conn.execute(
        "SELECT place_key FROM places WHERE place_key = ANY(%s)", (keys,))}
    cols = ["place_key"] + SEARCH_COLS
    sets = ", ".join(
        f"{c} = EXCLUDED.{c}" if c in ALWAYS_NEW else f"{c} = COALESCE(EXCLUDED.{c}, places.{c})"
        for c in SEARCH_COLS)
    sql = (f"INSERT INTO places ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))}) "
           f"ON CONFLICT (place_key) DO UPDATE SET {sets}, last_seen = now()")
    rows = [[_adapt(c, p.get(c)) for c in cols] for p in uniq.values()]
    cats = [(p["place_key"], k, i) for p in uniq.values() for i, k in enumerate(p.get("kategori") or [])]
    with conn.transaction():
        with conn.cursor() as cur:
            cur.executemany(sql, rows)
            if cats:
                cur.executemany("INSERT INTO place_categories (place_key, kategori, urutan) "
                                "VALUES (%s, %s, %s) ON CONFLICT DO NOTHING", cats)
    return set(keys) - existing


def update_detail(conn: psycopg.Connection, place: dict) -> None:
    cols = [c for c in SEARCH_COLS if c != "payload_mentah"] + DETAIL_COLS
    sets = ", ".join(
        f"{c} = %s" if c in ALWAYS_NEW else f"{c} = COALESCE(%s, {c})" for c in cols)
    conn.execute(f"UPDATE places SET {sets}, detail_at = now(), last_seen = now() "
                 f"WHERE place_key = %s", [_adapt(c, place.get(c)) for c in cols] + [place["place_key"]])


def mark_detail_failed(conn: psycopg.Connection, key: str) -> None:
    conn.execute("UPDATE places SET detail_at = now() WHERE place_key = %s", (key,))


def update_contacts(conn: psycopg.Connection, key: str, found: dict) -> None:
    conn.execute(
        "UPDATE places SET email = COALESCE(%s, email), instagram = COALESCE(instagram, %s), "
        "facebook = COALESCE(facebook, %s), tiktok = COALESCE(tiktok, %s), "
        "whatsapp = COALESCE(whatsapp, %s), email_dicek_at = now() WHERE place_key = %s",
        (found.get("email"), found.get("instagram"), found.get("facebook"),
         found.get("tiktok"), found.get("whatsapp"), key))


def add_sources(conn: psycopg.Connection, job_id: int, keyword: str, kode_kel: str,
                keys: list[str]) -> None:
    if keys:
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO place_sources (place_key, job_id, keyword, kode_kelurahan) "
                            "VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
                            [(k, job_id, keyword, kode_kel) for k in keys])


# ---- job & task ---------------------------------------------------------------
def create_job(conn, nama: str, mode: str, params: dict, kelurahan: list[str] | None = None) -> int:
    job_id = conn.execute("INSERT INTO jobs (nama, mode, params) VALUES (%s, %s, %s) RETURNING id",
                          (nama, mode, Jsonb(params))).fetchone()[0]
    if kelurahan:
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO job_areas (job_id, kode_kelurahan, urutan) VALUES (%s, %s, %s)",
                            [(job_id, k, i) for i, k in enumerate(kelurahan)])
    return job_id


def add_tasks(conn, job_id: int, rows: list[tuple[str, str, float]]) -> int:
    """rows = [(kode_kelurahan, keyword, prioritas)]; duplikat diabaikan."""
    if not rows:
        return 0
    with conn.cursor() as cur:
        cur.executemany("INSERT INTO tasks (job_id, kode_kelurahan, keyword, prioritas) "
                        "VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
                        [(job_id, k, kw, pr) for k, kw, pr in rows])
        return cur.rowcount


def set_job_status(conn, job_id: int, status: str) -> None:
    conn.execute("UPDATE jobs SET status = %s, diperbarui_at = now(), "
                 "selesai_at = CASE WHEN %s = 'selesai' THEN now() ELSE selesai_at END WHERE id = %s",
                 (status, status, job_id))


def bump_job(conn, job_id: int, found: int, new: int, requests: int) -> None:
    conn.execute("UPDATE jobs SET total_ditemukan = total_ditemukan + %s, total_baru = total_baru + %s, "
                 "requests = requests + %s, diperbarui_at = now() WHERE id = %s",
                 (found, new, requests, job_id))


def list_jobs(conn) -> list[dict]:
    cur = conn.execute("""
        SELECT j.id, j.nama, j.mode, j.status, j.total_ditemukan, j.total_baru, j.requests,
               j.dibuat_at, j.diperbarui_at, j.params,
               (SELECT count(*) FROM tasks t WHERE t.job_id = j.id AND t.status IN ('selesai','gagal')) AS task_selesai,
               (SELECT count(*) FROM tasks t WHERE t.job_id = j.id) AS task_total,
               (SELECT count(*) FROM job_areas a WHERE a.job_id = j.id AND a.status IN ('jenuh','selesai')) AS area_selesai,
               (SELECT count(*) FROM job_areas a WHERE a.job_id = j.id) AS area_total
        FROM jobs j ORDER BY j.id DESC""")
    names = [d.name for d in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]


def get_job(conn, job_id: int) -> dict | None:
    cur = conn.execute("SELECT * FROM jobs WHERE id = %s", (job_id,))
    r = cur.fetchone()
    return dict(zip([d.name for d in cur.description], r)) if r else None


def delete_job(conn, job_id: int) -> None:
    conn.execute("DELETE FROM jobs WHERE id = %s", (job_id,))


def job_changes(conn, job_id: int, top: int = 3) -> dict:
    """Yang berubah selama sebuah job: jumlah tempat yang tutup dan kenaikan ulasan terbesar."""
    found = ("FROM jobs j JOIN place_history h ON h.dicatat_at BETWEEN j.dibuat_at AND coalesce(j.selesai_at, now()) "
             "JOIN places p USING (place_key) WHERE j.id = %s "
             "AND EXISTS (SELECT 1 FROM place_sources s WHERE s.place_key = h.place_key AND s.job_id = j.id)")
    closed = conn.execute(f"SELECT count(*) {found} AND h.status = 'aktif' AND p.status <> 'aktif'", (job_id,)).fetchone()[0]
    risers = conn.execute(f"SELECT p.place_key, p.nama, p.jumlah_ulasan - h.jumlah_ulasan {found} "
                          "AND p.jumlah_ulasan > h.jumlah_ulasan ORDER BY 3 DESC, 1 LIMIT %s", (job_id, top)).fetchall()
    return {"closed": closed, "risers": [{"key": k, "name": n, "gained": g} for k, n, g in risers]}


def recover_running(conn) -> None:
    """Job yang tercatat 'berjalan' saat aplikasi mati mendadak -> 'dijeda'."""
    conn.execute("UPDATE jobs SET status = 'dijeda' WHERE status = 'berjalan'")


# ---- query untuk tab Data -----------------------------------------------------
# (kolom DB, judul di UI & export). Nama kolom DB tetap; judulnya berbahasa Inggris.
DATA_COLUMNS = [
    ("nama", "Name"), ("kategori_utama", "Category"), ("telepon", "Phone"),
    ("website", "Website"), ("email", "Email"), ("rating", "Rating"),
    ("jumlah_ulasan", "Reviews"), ("kelurahan", "Village"), ("kecamatan", "District"),
    ("kota", "City/Regency"), ("alamat", "Address"), ("status", "Status"),
    ("belum_diklaim", "Unclaimed"), ("instagram", "Instagram"), ("facebook", "Facebook"),
    ("tiktok", "TikTok"), ("whatsapp", "WhatsApp"), ("harga", "Price range"), ("pemilik", "Owner"),
    ("kode_pos", "Postal code"), ("latitude", "Lat"), ("longitude", "Lng"),
    ("first_seen", "First seen"), ("link", "Maps link"),
    # kolom tambahan - tersembunyi secara default, bisa ditampilkan lewat menu "Columns"
    ("kategori", "All categories"), ("provinsi", "Province"), ("kode_kelurahan", "Village code"),
    ("deskripsi", "Description"), ("jam_buka", "Opening hours"), ("atribut", "Attributes"),
    ("sebaran_rating", "Rating breakdown"), ("topik_ulasan", "Review topics"),
    ("deskripsi_pemilik", "Owner description"), ("link_reservasi", "Reservation link"),
    ("link_pesan", "Order online link"), ("place_id", "Place ID"),
    ("cid", "CID"), ("data_id", "Data ID"), ("last_seen", "Last updated"),
    ("detail_at", "Details fetched"), ("email_dicek_at", "Website checked"),
    ("skor", "Lead score"), ("tahap", "Lead stage"), ("tindak_lanjut", "Follow up"), ("catatan", "Lead notes"),
]
DATA_LABELS = dict(DATA_COLUMNS)
DEFAULT_HIDDEN = {c for c, _ in DATA_COLUMNS[[c for c, _ in DATA_COLUMNS].index("kategori"):]}


def build_filter(f: dict) -> tuple[str, list]:
    where, params = [], []
    for col in ("provinsi", "kota", "kecamatan", "kelurahan"):
        if f.get(col):
            where.append(f"{col} = %s")
            params.append(f[col])
    if f.get("kategori"):
        where.append("place_key IN (SELECT place_key FROM place_categories WHERE kategori = %s)")
        params.append(f["kategori"])
    if f.get("bukan_kategori"):
        where.append("coalesce(kategori_utama, '') <> ALL(%s::text[])")
        params.append(f["bukan_kategori"])
    if f.get("cari"):
        where.append(f"{SEARCH_EXPR} ILIKE %s")
        params.append(f"%{f['cari']}%")
    if f.get("rating_min"):
        where.append("rating >= %s")
        params.append(f["rating_min"])
    if f.get("ulasan_min"):
        where.append("jumlah_ulasan >= %s")
        params.append(f["ulasan_min"])
    if f.get("kotak"):
        west, south, east, north = f["kotak"]
        where.append("longitude BETWEEN %s AND %s AND latitude BETWEEN %s AND %s")
        params += [west, east, south, north]
    if f.get("skor_min"):
        where.append(f"{LEAD_SCORE} >= %s")
        params.append(f["skor_min"])
    if f.get("tanpa_website"):
        where.append("website IS NULL")
    if f.get("ada_telepon"):
        where.append("telepon IS NOT NULL")
    if f.get("ada_website"):
        where.append("website IS NOT NULL")
    if f.get("ada_email"):
        where.append("email IS NOT NULL")
    if f.get("bisa_dihubungi"):
        where.append("(telepon IS NOT NULL OR whatsapp IS NOT NULL OR email IS NOT NULL)")
    if f.get("lead"):
        where.append(f"{'NOT ' if f['lead'] == 'tidak' else ''}EXISTS "
                     "(SELECT 1 FROM leads l WHERE l.place_key = places.place_key)")
    if f.get("belum_diklaim"):
        where.append("belum_diklaim")
    if f.get("tutup"):
        where.append("status <> 'aktif'")
    if f.get("sembunyikan_tutup", True):
        where.append("status = 'aktif'")
    if f.get("telepon_ganda"):
        where.append("telepon IN (SELECT telepon FROM places WHERE telepon IS NOT NULL GROUP BY telepon HAVING count(*) > 1)")
    if f.get("lama_hari"):
        where.append("last_seen < now() - make_interval(days => %s)")
        params.append(f["lama_hari"])
    if f.get("kunci"):
        where.append("place_key = ANY(%s)")
        params.append(f["kunci"])
    if f.get("job_id"):
        # hasil sebuah job = ditemukan job itu DAN berada di kelurahan targetnya
        where.append("place_key IN (SELECT place_key FROM place_sources WHERE job_id = %s) "
                     "AND kode_kelurahan IN (SELECT kode_kelurahan FROM job_areas WHERE job_id = %s)")
        params += [f["job_id"], f["job_id"]]
    return (" WHERE " + " AND ".join(where)) if where else "", params


def category_names(conn) -> list[str]:
    """Semua kategori utama. Melompat dari satu nilai ke nilai berikutnya lewat indeks: ±30 ms berapa pun jumlah barisnya."""
    return [r[0] for r in conn.execute("""
        WITH RECURSIVE k AS (
            (SELECT kategori_utama AS nama FROM places WHERE kategori_utama IS NOT NULL ORDER BY 1 LIMIT 1)
            UNION ALL
            SELECT (SELECT kategori_utama FROM places WHERE kategori_utama > k.nama ORDER BY 1 LIMIT 1)
            FROM k WHERE k.nama IS NOT NULL)
        SELECT nama FROM k WHERE nama IS NOT NULL""")]


def _where(conn, f: dict) -> tuple[str, list]:
    """build_filter, dengan jenis usaha yang disembunyikan diterjemahkan ke nama kategorinya."""
    hidden = f.get("sembunyikan_jenis")
    if hidden:
        f = {**f, "bukan_kategori": [n for n in category_names(conn) if kind_of(n) in hidden] + [""] * (OTHER in hidden)}
    return build_filter(f)


def count_places(conn, f: dict) -> int:
    w, p = _where(conn, f)
    return conn.execute(f"SELECT count(*) FROM places{w}", p).fetchone()[0]


def fetch_places(conn, f: dict, order: str, desc: bool, limit: int, offset: int,
                 columns: list[str] | None = None) -> list[tuple]:
    order = order if order in DATA_LABELS else "first_seen"
    w, p = _where(conn, f)
    cols = ", ".join(col_sql(c) for c in columns or [c for c, _ in DATA_COLUMNS])
    sql = (f"SELECT place_key, {cols} FROM places{w} ORDER BY {order_sql(order)} "
           f"{'DESC' if desc else 'ASC'} NULLS LAST, place_key LIMIT %s OFFSET %s")
    return conn.execute(sql, p + [limit, offset]).fetchall()


def delete_places(conn, f: dict) -> int:
    """Kategori, sumber, riwayat dan lead-nya ikut terhapus (ON DELETE CASCADE)."""
    w, p = _where(conn, f)
    return conn.execute(f"DELETE FROM places{w}", p).rowcount


AREA_LEVELS = ["provinsi", "kota", "kecamatan", "kelurahan"]


def area_groups(conn, f: dict) -> list[tuple]:
    """[(provinsi, kota, kecamatan, kelurahan, jumlah)] - satu kali baca indeks places_wil_idx.

    Isi keempat dropdown wilayah (bertingkat) dihitung dari sini di sisi aplikasi, jadi
    memilih provinsi/kota/kecamatan tidak perlu query lagi.
    """
    w, p = build_filter({k: v for k, v in f.items() if k not in AREA_LEVELS})
    return conn.execute(f"SELECT provinsi, kota, kecamatan, kelurahan, count(*) FROM places{w} "
                        f"GROUP BY 1, 2, 3, 4", p).fetchall()


def category_counts(conn, f: dict, limit: int = 3000) -> list[tuple[str, int]]:
    g = dict(f)
    g.pop("kategori", None)
    w, p = build_filter(g)
    return conn.execute(f"SELECT kategori, count(*) FROM place_categories WHERE place_key IN "
                        f"(SELECT place_key FROM places{w}) GROUP BY kategori "
                        f"ORDER BY count(*) DESC, kategori LIMIT %s", p + [limit]).fetchall()


def iter_export(conn, f: dict, cols: list[str], order: str = "kategori_utama", desc: bool = False):
    """Baris pertama = judul kolom; urutan & isi kolom sesuai yang dipilih pengguna."""
    cols = [c for c in cols if c in DATA_LABELS] or [c for c, _ in DATA_COLUMNS]
    order = order if order in DATA_LABELS else "kategori_utama"
    w, p = _where(conn, f)
    yield [DATA_LABELS[c] for c in cols]
    with conn.transaction(), conn.cursor(name=f"export_{datetime.now():%H%M%S%f}") as cur:
        cur.itersize = 2000
        cur.execute(f"SELECT {', '.join(col_sql(c) for c in cols)} FROM places{w} ORDER BY {order_sql(order)} "
                    f"{'DESC' if desc else 'ASC'} NULLS LAST, nama", p)
        yield from cur


def places_for_detail(conn, f: dict, limit: int = 100000) -> list[str]:
    w, p = build_filter(f)
    extra = f"{' AND' if w else ' WHERE'} detail_at IS NULL"
    return [r[0] for r in conn.execute(f"SELECT place_key FROM places{w}{extra} LIMIT %s", p + [limit])]


def places_for_email(conn, f: dict, limit: int = 100000) -> list[tuple[str, str]]:
    w, p = build_filter(f)
    extra = f"{' AND' if w else ' WHERE'} website IS NOT NULL AND email_dicek_at IS NULL"
    return conn.execute(f"SELECT place_key, website FROM places{w}{extra} LIMIT %s", p + [limit]).fetchall()


def same_phone(conn, key: str, limit: int = 5) -> list[tuple]:
    """Tempat lain dengan nomor telepon yang sama: cabang, atau usaha yang terdaftar dua kali."""
    return conn.execute("SELECT o.place_key, o.nama, l.tahap FROM places p JOIN places o ON o.telepon = p.telepon "
                        "AND o.place_key <> p.place_key LEFT JOIN leads l ON l.place_key = o.place_key "
                        "WHERE p.place_key = %s ORDER BY l.tahap IS NULL, o.nama, o.place_key LIMIT %s", (key, limit)).fetchall()


# ---- leads ----------------------------------------------------------------------
def add_leads(conn, keys: list[str]) -> int:
    """Tambahkan tempat sebagai lead; yang sudah ada tidak diubah."""
    return conn.execute("INSERT INTO leads (place_key) SELECT place_key FROM places WHERE place_key = ANY(%s) "
                        "ON CONFLICT DO NOTHING", (keys,)).rowcount


def add_matching_leads(conn, f: dict) -> int:
    w, p = _where(conn, f)
    return conn.execute(f"INSERT INTO leads (place_key) SELECT place_key FROM places{w} ON CONFLICT DO NOTHING", p).rowcount


def update_lead(conn, key: str, changes: dict) -> bool:
    """changes: tahap, catatan dan/atau tindak_lanjut."""
    sets = "".join(f"{c} = %s, " for c in changes)
    return conn.execute(f"UPDATE leads SET {sets}diperbarui_at = now() WHERE place_key = %s",
                        [*changes.values(), key]).rowcount > 0


def delete_lead(conn, key: str) -> None:
    conn.execute("DELETE FROM leads WHERE place_key = %s", (key,))


def overview(conn, weeks: int = 12) -> dict:
    """Angka ringkas untuk dashboard. Satu kali baca tabel: ±1,6 detik di 1,1 juta baris."""
    names = ["places", "closed", "open", "phone", "website", "email", "social", "whatsapp", "unclaimed", "leads"]
    rows = conn.execute("""
        SELECT floor(rating * 2)::int, count(*), count(*) FILTER (WHERE status <> 'aktif'),
               count(*) FILTER (WHERE a), count(telepon) FILTER (WHERE a), count(website) FILTER (WHERE a),
               count(email) FILTER (WHERE a),
               count(*) FILTER (WHERE a AND (instagram IS NOT NULL OR facebook IS NOT NULL OR tiktok IS NOT NULL)),
               count(whatsapp) FILTER (WHERE a), count(*) FILTER (WHERE a AND belum_diklaim),
               count(*) FILTER (WHERE a AND telepon IS NOT NULL AND website IS NULL AND rating >= 4 AND jumlah_ulasan >= 20)
        FROM (SELECT *, status = 'aktif' AS a FROM places) p GROUP BY 1""").fetchall()
    out = {name: sum(r[i + 1] for r in rows) for i, name in enumerate(names)}
    per_star = {r[0]: r[3] for r in rows if r[0] is not None}
    out["ratings"] = [{"from": i / 2, "count": per_star.get(i, 0)} for i in range(2, 11)]
    out["weeks"] = [{"start": d, "count": n} for d, n in conn.execute("""
        SELECT w::date, (SELECT count(*) FROM places WHERE first_seen >= w AND first_seen < w + interval '7 days')
        FROM generate_series(date_trunc('week', now()) - make_interval(weeks => %s), now(), interval '7 days') w
        ORDER BY w""", (weeks - 1,))]
    return out


def map_points(conn, f: dict) -> tuple[bytes, bytes, bytes]:
    """(koordinat, kunci, ciri) semua tempat yang cocok, dirangkai di PostgreSQL: 1,1 juta titik ±3 detik.

    Koordinat = int4 big-endian (bujur, lintang) x 1.000.000; kunci = dua bilangan 64-bit
    dari place_key "0x...:0x..."; ciri = tiga byte per tempat:
    jenis (lihat kinds.py), keramaian (0-255, skala logaritmik dari jumlah ulasan), dan skor lead.
    """
    w, p = _where(conn, f)
    names = category_names(conn)
    key = "decode(" + " || ".join(f"lpad(substr(split_part(place_key, ':', {i}), 3), 16, '0')" for i in (1, 2)) + ", 'hex')"
    with conn.transaction():
        # tanpa ini planner menyortir seluruh tabel demi mencocokkan kategori: 2x lebih lambat
        conn.execute("SET LOCAL enable_mergejoin = off")
        row = conn.execute(f"""
            SELECT string_agg(int4send((longitude * 1e6)::int) || int4send((latitude * 1e6)::int), ''::bytea),
                   string_agg({key}, ''::bytea), string_agg(coalesce(k.jenis, '\\x00'::bytea)
                       || set_byte('\\x00'::bytea, 0, least(255, floor(20 * ln(1 + coalesce(jumlah_ulasan, 0))))::int)
                       || set_byte('\\x00'::bytea, 0, {LEAD_SCORE}), ''::bytea)
            FROM places LEFT JOIN unnest(%s::text[], %s::bytea[]) AS k(nama_jenis, jenis) ON k.nama_jenis = kategori_utama
            {w}{' AND' if w else ' WHERE'} latitude IS NOT NULL AND longitude IS NOT NULL""",
                           [names, [bytes([kind_of(n)]) for n in names], *p]).fetchone()
    return tuple(bytes(v or b"") for v in row)


def analyze(conn) -> None:
    """Perbarui statistik planner setelah banyak baris masuk (cepat, detik-an)."""
    conn.execute("ANALYZE places")
    conn.execute("ANALYZE place_categories")


def total_places(conn) -> int:
    return conn.execute("SELECT count(*) FROM places").fetchone()[0]


def seen_in_job(conn, job_id: int, kode_kel: str) -> set[str]:
    return {r[0] for r in conn.execute("SELECT place_key FROM places WHERE kode_kelurahan = %s AND place_key IN "
                                       "(SELECT place_key FROM place_sources WHERE job_id = %s)", (kode_kel, job_id))}


def known_in_area(conn, kode_kel: str) -> set[str]:
    return {r[0] for r in conn.execute("SELECT place_key FROM places WHERE kode_kelurahan = %s", (kode_kel,))}
