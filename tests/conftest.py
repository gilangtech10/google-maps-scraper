"""Tests run against their own throw-away PostgreSQL database and never touch Google."""

import os
import tempfile

TEST_DB = f"google_maps_scraper_test_{os.getpid()}"   # one per process: files can run in parallel
os.environ["PGDATABASE"] = TEST_DB          # wins over .env (load_env never overrides)
os.environ["GMS_CONFIG_DIR"] = tempfile.mkdtemp(prefix="gms-test-")

import psycopg  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend.core import db  # noqa: E402
from backend.core.config import db_params  # noqa: E402
from backend.server import create_app  # noqa: E402
from backend.services import Services  # noqa: E402

TOKEN = "test-token"
CIDENG, GAMBIR = "31.71.01.1002", "31.71.01.1001"


def admin(sql: str) -> None:
    with psycopg.connect(**{**db_params(), "dbname": "postgres"}, autocommit=True) as c:
        c.execute(sql)


@pytest.fixture(scope="session")
def services():
    assert db_params()["dbname"] == TEST_DB
    admin(f'DROP DATABASE IF EXISTS "{TEST_DB}" WITH (FORCE)')
    s = Services()
    assert s.connect(), s.db_error          # also proves the database is created on first launch
    yield s
    s.close()
    for name in (TEST_DB, f"{TEST_DB}_demo"):
        admin(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


@pytest.fixture
def client(services):
    services.runner.stop()
    assert services.runner.wait_idle(10)
    with services.pool.connection() as conn:
        # not TRUNCATE: its exclusive lock can deadlock with the start-up cache warm-up
        conn.execute("DELETE FROM jadwal")
        conn.execute("DELETE FROM places")
        conn.execute("DELETE FROM jobs")
    services.cache.clear()
    app = create_app(services, token=TOKEN, autoconnect=False)
    # no `with`: the lifespan would close the shared services after the first test
    return TestClient(app, base_url="http://127.0.0.1", headers={"X-App-Token": TOKEN})


def make_place(i: int, **over) -> dict:
    return {"place_key": f"0x{i:x}:0x{i:x}", "nama": f"Place {i}", "kategori_utama": "Kafe", "kategori": ["Kafe"],
            "alamat": f"Jl. Contoh No.{i}", "kode_kelurahan": CIDENG, "kelurahan": "Cideng", "kecamatan": "Gambir",
            "kota": "Kota Administrasi Jakarta Pusat", "provinsi": "Daerah Khusus Ibukota Jakarta", "latitude": -6.17,
            "longitude": 106.81, "rating": 4.5, "jumlah_ulasan": 10 * i, "status": "aktif", "belum_diklaim": False, **over}


@pytest.fixture
def places(services):
    def save(rows):
        with services.pool.connection() as conn:
            db.upsert_places(conn, rows)
        services.cache.clear()
    return save
