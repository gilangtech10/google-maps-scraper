"""Fill the development database with a sample copied (read-only) from another database.

    python scripts/seed_dev_db.py <source_database>
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import psycopg  # noqa: E402

from backend.core import db, setup_db  # noqa: E402
from backend.core.config import db_params  # noqa: E402

SAMPLE = """CREATE TEMP TABLE pick AS
SELECT place_key FROM places WHERE kecamatan IN ('Gambir','Menteng','Tanah Abang')
UNION SELECT place_key FROM places TABLESAMPLE SYSTEM (4) REPEATABLE (7)"""


def copy(src, dst, select: str, table: str, cols: list[str]) -> None:
    t = time.monotonic()
    names = ", ".join(cols)
    query = select.format(cols=", ".join("t." + c for c in cols))
    with src.cursor().copy(f"COPY ({query}) TO STDOUT (FORMAT binary)") as r, \
            dst.cursor().copy(f"COPY {table} ({names}) FROM STDIN (FORMAT binary)") as w:
        for chunk in r:
            w.write(chunk)
    n = dst.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
    print(f"{table}: {n} rows, {time.monotonic() - t:.1f}s", flush=True)


def main() -> int:
    source = sys.argv[1]
    params = db_params()
    if source == params["dbname"] or "dev" not in params["dbname"]:
        raise SystemExit("Refusing to run: the target database in .env must be a separate *dev* database")
    if setup_db.main():
        return 1
    src = psycopg.connect(**{**params, "dbname": source})
    # only a private TEMP table is created; no source table is ever written
    src.execute(SAMPLE)
    dst = db.connect()
    if db.total_places(dst):
        raise SystemExit("Target already has places; nothing copied")

    def cols(table, skip=()):
        q = ("SELECT column_name FROM information_schema.columns "
             "WHERE table_schema = 'public' AND table_name = %s ORDER BY ordinal_position")
        have = {r[0] for r in dst.execute(q, (table,))}
        return [r[0] for r in src.execute(q, (table,)) if r[0] in have and r[0] not in skip]

    for table, picked in (("places", True), ("place_categories", True), ("jobs", False), ("job_areas", False),
                          ("place_sources", True)):
        copy(src, dst, f"SELECT {{cols}} FROM {table} t" + (" JOIN pick USING (place_key)" if picked else ""),
             table, cols(table))
    src.rollback()
    dst.execute("SELECT setval('jobs_id_seq', (SELECT max(id) FROM jobs))")
    dst.execute("VACUUM ANALYZE")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
