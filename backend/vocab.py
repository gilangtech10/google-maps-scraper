"""Public (English) names for the columns, statuses and modes stored in the database.

The schema keeps its original Indonesian names so existing databases keep working;
nothing outside this module and `core` needs to know them.
"""

from dataclasses import dataclass

from .core.wilayah import short_city


@dataclass(frozen=True)
class Column:
    key: str
    db: str
    label: str
    # text | number | rating | coord | date | day | bool | url | hours | attributes | ratings | topics | stage
    kind: str = "text"
    default: bool = False   # visible until the user picks columns
    width: int = 140


COLUMNS = [
    Column("name", "nama", "Name", default=True, width=250),
    Column("category", "kategori_utama", "Category", default=True, width=170),
    Column("phone", "telepon", "Phone", default=True, width=140),
    Column("website", "website", "Website", "url", default=True, width=190),
    Column("email", "email", "Email", default=True, width=200),
    Column("rating", "rating", "Rating", "rating", default=True, width=90),
    Column("reviews", "jumlah_ulasan", "Reviews", "number", default=True, width=95),
    Column("village", "kelurahan", "Village", default=True, width=150),
    Column("district", "kecamatan", "District", default=True, width=150),
    Column("city", "kota", "City/Regency", default=True, width=160),
    Column("address", "alamat", "Address", default=True, width=340),
    Column("status", "status", "Status", width=150),
    Column("unclaimed", "belum_diklaim", "Unclaimed", "bool", width=105),
    Column("instagram", "instagram", "Instagram", "url", width=180),
    Column("facebook", "facebook", "Facebook", "url", width=180),
    Column("tiktok", "tiktok", "TikTok", "url", width=180),
    Column("whatsapp", "whatsapp", "WhatsApp", "url", width=180),
    Column("price", "harga", "Price range", width=130),
    Column("owner", "pemilik", "Owner", width=170),
    Column("postal_code", "kode_pos", "Postal code", width=110),
    Column("lat", "latitude", "Latitude", "coord", width=110),
    Column("lng", "longitude", "Longitude", "coord", width=110),
    Column("first_seen", "first_seen", "First seen", "date", width=140),
    Column("maps_link", "link", "Maps link", "url", width=200),
    Column("categories", "kategori", "All categories", width=240),
    Column("province", "provinsi", "Province", width=170),
    Column("village_code", "kode_kelurahan", "Village code", width=125),
    Column("description", "deskripsi", "Description", width=300),
    Column("hours", "jam_buka", "Opening hours", "hours", width=300),
    Column("attributes", "atribut", "Attributes", "attributes", width=300),
    Column("rating_breakdown", "sebaran_rating", "Rating breakdown", "ratings", width=260),
    Column("review_topics", "topik_ulasan", "Review topics", "topics", width=260),
    Column("owner_description", "deskripsi_pemilik", "Owner description", width=300),
    Column("reservation_link", "link_reservasi", "Reservation link", "url", width=200),
    Column("order_link", "link_pesan", "Order online link", "url", width=200),
    Column("place_id", "place_id", "Place ID", width=230),
    Column("cid", "cid", "CID", width=180),
    Column("data_id", "data_id", "Data ID", width=300),
    Column("last_seen", "last_seen", "Last updated", "date", width=140),
    Column("details_at", "detail_at", "Details fetched", "date", width=140),
    Column("website_checked_at", "email_dicek_at", "Website checked", "date", width=150),
    Column("lead_score", "skor", "Lead score", "number", width=105),
    Column("lead_stage", "tahap", "Lead stage", "stage", width=120),
    Column("lead_follow_up", "tindak_lanjut", "Follow up", "day", width=120),
    Column("lead_notes", "catatan", "Lead notes", width=260),
]
BY_KEY = {c.key: c for c in COLUMNS}
DB_TO_KEY = {c.db: c.key for c in COLUMNS}

MODES = {"sapu": "full_scan", "keyword": "keyword", "detail": "details", "email": "emails"}
JOB_STATUS = {"menunggu": "pending", "berjalan": "running", "dijeda": "paused", "selesai": "completed",
              "gagal": "failed", "jenuh": "saturated"}
PLACE_STATUS = {"aktif": "open", "tutup_permanen": "permanently_closed", "tutup_sementara": "temporarily_closed"}
PLACE_STATUS_LABEL = {"open": "", "permanently_closed": "Permanently closed", "temporarily_closed": "Temporarily closed"}
LEAD_STAGES = {"baru": "new", "dihubungi": "contacted", "berminat": "interested", "berhasil": "won", "gagal": "lost"}
DAYS = {"Senin": "Monday", "Selasa": "Tuesday", "Rabu": "Wednesday", "Kamis": "Thursday", "Jumat": "Friday",
        "Sabtu": "Saturday", "Minggu": "Sunday"}


PROVINCE_SHORT = {"Daerah Khusus Ibukota Jakarta": "DKI Jakarta", "Daerah Istimewa Yogyakarta": "DI Yogyakarta"}


def region_label(name: str) -> str:
    """Everyday name of an official region: 'Kabupaten Bogor' -> 'Kab. Bogor'."""
    name = PROVINCE_SHORT.get(name) or short_city(name)
    return "Kab. " + name.removeprefix("Kabupaten ") if name.startswith("Kabupaten ") else name


def job_status(value: str) -> str:
    return JOB_STATUS.get(value, value)


def public_value(db_col: str, v):
    """One database value in the form the API exposes (JSON types, English keys)."""
    if v is None:
        return None
    if db_col == "status":
        return PLACE_STATUS.get(v, v)
    if db_col == "tahap":
        return LEAD_STAGES.get(v, v)
    if db_col == "rating":
        return float(v)
    if db_col == "jam_buka" and isinstance(v, dict):
        return {en: v[local] for local, en in DAYS.items() if local in v}
    if db_col == "atribut" and isinstance(v, dict):
        groups = {g: [k for k, ok in vals.items() if ok] for g, vals in v.items() if isinstance(vals, dict)}
        return {g: names for g, names in groups.items() if names}
    return v
