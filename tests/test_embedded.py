"""The PostgreSQL server that comes with the installer."""

import os
import shutil
from pathlib import Path

import psycopg
import pytest

from backend.core import embedded


def find_binaries() -> Path | None:
    on_path = shutil.which("initdb")
    known = sorted(Path("C:/Program Files/PostgreSQL").glob("*/bin/initdb.exe"), key=lambda p: int(p.parts[-3]))
    return Path(on_path).parent if on_path else known[-1].parent if known else None


BIN = find_binaries()


@pytest.mark.skipif(BIN is None or os.name != "nt", reason="needs the PostgreSQL programs on Windows")
def test_creates_starts_reuses_and_stops(tmp_path):
    home = tmp_path / "a folder with spaces"
    (home / "pgdata.new").mkdir(parents=True)               # left over from an interrupted first start
    first = embedded.start(BIN, home)
    try:
        assert embedded.start(BIN, home) == first           # still running, so nothing new is started
        login = {"host": first["PGHOST"], "port": first["PGPORT"], "user": first["PGUSER"], "dbname": "postgres"}
        with psycopg.connect(**login, password=first["PGPASSWORD"], autocommit=True) as c:
            assert c.execute("SHOW listen_addresses").fetchone()[0] == "127.0.0.1"
            assert c.execute("SHOW server_encoding").fetchone()[0] == "UTF8"
            c.execute("CREATE TABLE kept AS SELECT 1 AS n")
            assert c.execute("SELECT string_agg(x, '' ORDER BY x) FROM unnest('{b,A,a,B}'::text[]) x").fetchone()[0] == "aAbB"
        with pytest.raises(psycopg.OperationalError):
            psycopg.connect(**login, password="wrong")
    finally:
        embedded.stop(BIN, home)
    assert not (home / "pgdata" / "postmaster.pid").exists() and not (home / "pg.secret").exists()
    again = embedded.start(BIN, home)
    try:
        with psycopg.connect(host=again["PGHOST"], port=again["PGPORT"], user=again["PGUSER"], password=again["PGPASSWORD"],
                             dbname="postgres") as c:
            assert c.execute("SELECT n FROM kept").fetchone() == (1,)
    finally:
        embedded.stop(BIN, home)


def test_a_checkout_never_uses_it(monkeypatch, tmp_path):
    assert not embedded.in_use()
    monkeypatch.setattr(embedded, "BUNDLE", tmp_path)
    monkeypatch.setattr(embedded, "ENV_FILE", tmp_path / ".env")
    assert embedded.in_use()
    (tmp_path / ".env").write_text("PGHOST=my-own-server")
    assert not embedded.in_use()
