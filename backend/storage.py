"""How much room the collected data takes on disk, and two ways to get some of it back."""

import shutil

import psycopg
from psycopg import sql

from .core import db
from .core.config import db_params

SCANS = ["place_sources", "tasks", "job_areas", "jobs", "jadwal"]
PLACES = ["places", "place_categories", "place_history", "leads"]
LOCAL = ("localhost", "127.0.0.1", "::1")
FEW = 1000      # below this the fixed size of an empty database hides what a place really takes
# leads keep their photos and reviews: those are the places somebody is working on
ORIGINALS = ("(payload_mentah IS NOT NULL OR payload_detail IS NOT NULL) "
             "AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.place_key = places.place_key)")


def database_size(conn: psycopg.Connection) -> int:
    return conn.execute("SELECT pg_database_size(current_database())").fetchone()[0]


def free_space(conn: psycopg.Connection) -> int | None:
    """Free bytes on the drive that holds the database; None when it is on another computer or not allowed to know."""
    if db_params()["host"] not in LOCAL:
        return None
    try:
        return shutil.disk_usage(conn.execute("SHOW data_directory").fetchone()[0]).free
    except (psycopg.Error, OSError):
        return None


def measure(conn: psycopg.Connection) -> dict:
    total = database_size(conn)
    # a table's own rows, its long values (stored aside by PostgreSQL) and its indexes
    sizes = {name: (rows, long, indexes) for name, rows, long, indexes in conn.execute("""
        SELECT c.relname, pg_table_size(c.oid) - coalesce(pg_total_relation_size(t.oid), 0),
               coalesce(pg_total_relation_size(t.oid), 0), pg_indexes_size(c.oid)
        FROM pg_class c LEFT JOIN pg_class t ON t.oid = c.reltoastrelid
        WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace""")}

    def rows(tables: list[str]) -> int:
        return sum(sizes[t][0] + (sizes[t][1] if t != "places" else 0) for t in tables if t in sizes)
    parts = {"places": rows(PLACES), "originals": sizes["places"][1],
             "indexes": sum(sizes[t][2] for t in PLACES + SCANS if t in sizes), "scans": rows(SCANS)}
    parts["system"] = total - sum(parts.values())
    count, removable = conn.execute(f"SELECT count(*), count(*) FILTER (WHERE {ORIGINALS}) FROM places").fetchone()
    return {"total": total, "free": free_space(conn), "places": count, "with_originals": removable, "parts": parts,
            "per_place": (total - parts["system"]) / count if count >= FEW else None}


def clean(originals: bool) -> dict:
    """Rewrites the tables without the gaps that deleted and changed rows leave behind. Returns the bytes gained.

    Every step is all or nothing, so closing the app halfway loses no data.
    """
    with db.connect() as conn:
        before = database_size(conn)
        if originals:
            conn.execute(f"UPDATE places SET payload_mentah = NULL, payload_detail = NULL WHERE {ORIGINALS}")
        names = sql.SQL(", ").join(map(sql.Identifier, PLACES + SCANS))
        conn.execute(sql.SQL("VACUUM (FULL) {}").format(names))
        # a full vacuum forgets which pages are all-visible; without that, counting is eight times slower
        conn.execute(sql.SQL("VACUUM (ANALYZE) {}").format(names))
        return {"freed": max(0, before - database_size(conn))}
