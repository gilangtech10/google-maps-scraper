"""Everything the user collected in one .zip, and back again.

The file holds a manifest and one PostgreSQL COPY text per table, so no extra program is needed.
Restoring only adds: nothing is deleted, and where both sides know a place or lead the newer one wins.
"""

import json
import zipfile
from datetime import datetime
from pathlib import Path

import psycopg
from psycopg import sql

from .core import db

FILE_TYPE = "Backup (*.zip)"
FORMAT = 1
MANIFEST = "manifest.json"
DATA = ["places", "place_categories", "place_history", "leads", "kategori_sapu"]
# numbered per database, so they can only be restored where there are no jobs yet
JOBS = ["jobs", "job_areas", "tasks", "place_sources", "jadwal"]
CHUNK = 1 << 20


class NotABackup(Exception):
    """Shown to the user as it is."""


def _columns(conn: psycopg.Connection, table: str) -> list[str]:
    return [r[0] for r in conn.execute(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = %s "
        "ORDER BY ordinal_position", (table,))]


def _names(columns: list[str]) -> sql.Composed:
    return sql.SQL(", ").join(map(sql.Identifier, columns))


def _plain_text(conn: psycopg.Connection) -> None:
    """The same text on every computer, whatever its regional settings."""
    conn.execute("SET LOCAL datestyle = 'ISO'")
    conn.execute("SET LOCAL client_encoding = 'UTF8'")


def total_rows(conn: psycopg.Connection) -> int:
    return sum(conn.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(t))).fetchone()[0] for t in DATA + JOBS)


def write(path: Path, tick) -> None:
    with db.connect() as conn, zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as out:
        conn.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ     # one moment in time, even during a scan
        with conn.transaction():
            _plain_text(conn)
            tables = {t: _columns(conn, t) for t in DATA + JOBS}
            out.writestr(MANIFEST, json.dumps({"format": FORMAT, "app": "google-maps-scraper", "rows": total_rows(conn),
                                               "created": datetime.now().isoformat(timespec="seconds"), "tables": tables}))
            for table, columns in tables.items():
                query = sql.SQL("COPY {} ({}) TO STDOUT").format(sql.Identifier(table), _names(columns))
                with out.open(table, "w", force_zip64=True) as fh, conn.cursor().copy(query) as copy:
                    for data in copy:
                        fh.write(data)
                        tick(bytes(data).count(b"\n"))      # COPY escapes line breaks inside values


def read_manifest(path: Path) -> dict:
    try:
        with zipfile.ZipFile(path) as z:
            manifest = json.loads(z.read(MANIFEST))
            if manifest["app"] != "google-maps-scraper" or not {*DATA, *JOBS} >= set(manifest["tables"]) <= set(z.namelist()):
                raise ValueError
            newer, _ = manifest["format"] > FORMAT, int(manifest["rows"])
    except (OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile):
        raise NotABackup("This file is not a backup made by this app.") from None
    if newer:
        raise NotABackup("This backup was made by a newer version of the app. Update the app first.")
    return manifest


def _merge(table: str, columns: list[str]) -> sql.Composable:
    """What to do with rows that exist on both sides."""
    if table == "places":
        # like a new scan: a value the backup does not have never erases one that is here
        def value(c: str) -> str:
            if c in db.ALWAYS_NEW:
                return "{0} = EXCLUDED.{0}"
            return "{0} = least(EXCLUDED.{0}, places.{0})" if c == "first_seen" else "{0} = coalesce(EXCLUDED.{0}, places.{0})"
        sets = [sql.SQL(value(c)).format(sql.Identifier(c)) for c in columns if c != "place_key"]
        return sql.SQL("ON CONFLICT (place_key) DO UPDATE SET {} WHERE EXCLUDED.last_seen > places.last_seen").format(
            sql.SQL(", ").join(sets))
    if table == "leads":
        sets = [sql.SQL("{0} = EXCLUDED.{0}").format(sql.Identifier(c)) for c in columns if c != "place_key"]
        return sql.SQL("ON CONFLICT (place_key) DO UPDATE SET {} WHERE EXCLUDED.diperbarui_at > leads.diperbarui_at").format(
            sql.SQL(", ").join(sets))
    if table == "kategori_sapu":
        return sql.SQL("ON CONFLICT (kategori) DO UPDATE SET dipakai = greatest(EXCLUDED.dipakai, kategori_sapu.dipakai), "
                       "total_baru = greatest(EXCLUDED.total_baru, kategori_sapu.total_baru)")
    return sql.SQL("ON CONFLICT DO NOTHING")


def restore(path: Path, tick) -> None:
    """All or nothing: an error or a cancel leaves the database as it was."""
    tables = read_manifest(path)["tables"]
    with db.connect() as conn, zipfile.ZipFile(path) as z:
        with conn.transaction():
            _plain_text(conn)
            has_jobs = conn.execute("SELECT EXISTS (SELECT 1 FROM jobs)").fetchone()[0]
            for table in DATA + ([] if has_jobs else JOBS):
                columns = tables.get(table)
                if not columns:
                    continue
                if not set(columns) <= set(_columns(conn, table)):
                    raise NotABackup("This backup was made by a newer version of the app. Update the app first.")
                _restore_table(conn, z, table, columns, tick)
            if not has_jobs:
                for table in ("jobs", "tasks", "jadwal"):
                    conn.execute(sql.SQL("SELECT setval(pg_get_serial_sequence({}, 'id'), max(id)) FROM {} "
                                         "HAVING max(id) IS NOT NULL").format(sql.Literal(table), sql.Identifier(table)))
                db.recover_running(conn)
        db.analyze(conn)


def _restore_table(conn: psycopg.Connection, z: zipfile.ZipFile, table: str, columns: list[str], tick) -> None:
    names, target, incoming = _names(columns), sql.Identifier(table), sql.Identifier(f"incoming_{table}")
    conn.execute(sql.SQL("CREATE TEMP TABLE {} ON COMMIT DROP AS SELECT {} FROM {} WITH NO DATA").format(incoming, names, target))
    try:
        with z.open(table) as fh, conn.cursor().copy(sql.SQL("COPY {} ({}) FROM STDIN").format(incoming, names)) as copy:
            while data := fh.read(CHUNK):
                copy.write(data)
                tick(data.count(b"\n"))
    except (zipfile.BadZipFile, EOFError, psycopg.DataError):
        raise NotABackup("The backup file is damaged. Nothing was changed.") from None
    conn.execute(sql.SQL("INSERT INTO {} ({}) SELECT {} FROM {} ").format(target, names, names, incoming)
                 + _merge(table, columns))
    conn.execute(sql.SQL("DROP TABLE {}").format(incoming))
