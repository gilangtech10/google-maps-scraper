"""Lokasi file, pembacaan .env, dan konstanta yang dipakai lintas modul."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data"
# aplikasi terpasang (ada PostgreSQL bawaan) diganti total saat pembaruan, jadi .env-nya di profil pengguna
INSTALLED = (ROOT / "pgsql").exists()
ENV_FILE = (Path(os.environ.get("APPDATA", Path.home())) / "GoogleMapsScraper" if INSTALLED else ROOT) / ".env"
WILAYAH_CSV = DATA_DIR / "wilayah.csv"
KATEGORI_SAPU_FILE = DATA_DIR / "kategori_sapu.txt"

HL = "id"   # bahasa hasil
GL = "ID"   # negara

# Google menerima sampai 50 hasil per request; 50 pertama identik dengan 20 pertama.
PER_PAGE = 50
# Di level kelurahan Google berhenti sendiri di sekitar halaman 4 (terukur).
MAX_PAGES = 4

# Profil kecepatan (request Google per detik). Terukur: 9,3 req/s stabil
# selama 880 request dari satu IP tanpa limit.
SPEED_PROFILES = {
    "Safe": 3.0,
    "Normal": 6.0,
    "Fast": 9.0,
}
DEFAULT_SPEED = "Normal"
WORKERS = 8


def load_env(path: Path = ENV_FILE) -> None:
    """Isi os.environ dari .env tanpa menimpa variabel yang sudah ada."""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        if key and key not in os.environ:
            os.environ[key] = value.strip().strip('"').strip("'")


_demo = False


def use_demo(on: bool) -> None:
    """Mode demo memakai database tersendiri, jadi data asli tidak pernah tersentuh."""
    global _demo
    _demo = on


def db_params() -> dict:
    load_env()
    return {
        "host": os.environ.get("PGHOST", "localhost"),
        "port": os.environ.get("PGPORT", "5432"),
        "dbname": os.environ.get("PGDATABASE", "google_maps_scraper") + ("_demo" if _demo else ""),
        "user": os.environ.get("PGUSER", "postgres"),
        "password": os.environ.get("PGPASSWORD", ""),
    }
