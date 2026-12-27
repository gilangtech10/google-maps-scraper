"""Create the database (if missing) and its schema. Used by the seed scripts."""

import sys

import psycopg

from . import db
from .config import db_params


def main() -> int:
    p = db_params()
    name = p["dbname"]
    try:
        with psycopg.connect(**{**p, "dbname": "postgres"}, autocommit=True) as c:
            if not c.execute("SELECT 1 FROM pg_database WHERE datname = %s", (name,)).fetchone():
                c.execute(f'CREATE DATABASE "{name}"')
                print(f"Database {name} created")
        with db.connect() as conn:
            db.ensure_schema(conn)
            n = conn.execute("SELECT count(*) FROM wilayah").fetchone()[0]
            print(f"Schema ready: {n} regions, {db.total_places(conn)} places")
    except psycopg.Error as exc:
        print(f"Failed: {exc}\nCheck .env and make sure PostgreSQL is running.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
