"""Outlines of every region, read from data/boundaries.db (made by scripts/build_boundaries.py).

An outline is stored as JSON text, polygons > rings > [x, y, dx, dy, dx, dy, ...] in units of
0.00005 degrees (5 m). It is passed to the page as it is, so thousands of shapes cost almost nothing here.
"""

import json
import sqlite3
import zlib
from contextlib import closing

from .core.config import DATA_DIR

FILE = DATA_DIR / "boundaries.db"
UNIT = 2e4
Box = tuple[float, float, float, float]     # west, south, east, north


def _open() -> sqlite3.Connection:
    return sqlite3.connect(f"{FILE.as_uri()}?mode=ro&immutable=1", uri=True)


def _unpack(blobs: list[tuple[bytes]]) -> list[tuple[str, str]]:
    lines = "\n".join(zlib.decompress(b).decode() for b, in blobs).splitlines()
    return [tuple(line.split(" ", 1)) for line in lines]


def in_box(level: int, box: Box) -> list[tuple[str, str]]:
    """[(region code, outline text)] of the regions around the box: whole families of siblings at a time."""
    w, s, e, n = box
    with closing(_open()) as db:
        return _unpack(db.execute("SELECT outlines FROM shapes WHERE level = ? AND w <= ? AND e >= ? AND s <= ? AND n >= ?",
                                  (level, e, w, n, s)).fetchall())


def of(codes: list[str]) -> list[tuple[str, str]]:
    wanted, blobs = set(codes), []
    with closing(_open()) as db:
        for parent in {c.rpartition(".")[0] for c in wanted}:
            blobs += db.execute("SELECT outlines FROM shapes WHERE parent = ?", (parent,)).fetchall()
    return [(code, outline) for code, outline in _unpack(blobs) if code in wanted]


def outer_ring(text: str) -> list[tuple[float, float]]:
    """The largest outer ring as (lng, lat) points."""
    flat = max((polygon[0] for polygon in json.loads(text)), key=len)
    points, x, y = [], 0, 0
    for dx, dy in zip(flat[::2], flat[1::2]):
        x, y = x + dx, y + dy
        points.append((x / UNIT, y / UNIT))
    return points
