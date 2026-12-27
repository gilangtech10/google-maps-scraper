"""Pack the region outlines from github.com/cahyadsn/wilayah_boundaries (MIT) into data/boundaries.db.

    pip install shapely
    git clone --depth 1 https://github.com/cahyadsn/wilayah_boundaries
    python scripts/build_boundaries.py wilayah_boundaries

Outlines are simplified to about one screen pixel at the zoom where each level appears. Neighbours
are simplified together, so no gaps open up between them. An outline is stored as text:
polygons > rings > [x, y, dx, dy, dx, dy, ...] in units of 0.00005 degrees.
"""

import csv
import json
import os
import re
import sqlite3
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import shapely

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "data" / "boundaries.db"
LEVELS = [("prov", 0.004), ("kab", 0.002), ("kec", 0.0005), ("kel", 0.0002)]   # folder, tolerance in degrees
ROW = re.compile(r"\('([\d.]+)','(?:[^'\\]|''|\\.)*',[^,]*,[^,]*,'(\[[^']*\])'")
UNIT = 2e4


def depth(node) -> int:
    n = 0
    while isinstance(node, list):
        node, n = (node[0] if node else None), n + 1
    return n


def to_shape(path: str):
    """The source stores [lat, lng] rings, as a polygon or a multipolygon."""
    data = json.loads(path)
    polygons = {2: lambda: [[data]], 3: lambda: [data], 4: lambda: data}[depth(data)]()
    parts = []
    for rings in polygons:
        rings = [[(p[1], p[0]) for p in ring] for ring in rings if len(ring) >= 4]
        if rings:
            parts.append(shapely.Polygon(rings[0], rings[1:]))
    return shapely.make_valid(shapely.MultiPolygon(parts))


def encode(shape) -> str | None:
    polygons = []
    for poly in shapely.get_parts(shape):
        if poly.geom_type != "Polygon" or poly.is_empty:
            continue
        rings = []
        for ring in [poly.exterior, *poly.interiors]:
            points = [(round(x * UNIT), round(y * UNIT)) for x, y in ring.coords]
            points = [p for i, p in enumerate(points) if i == 0 or p != points[i - 1]]
            if len(points) < 4:
                if not rings:
                    break
                continue
            flat, last = [], (0, 0)
            for x, y in points:
                flat += [x - last[0], y - last[1]]
                last = (x, y)
            rings.append(flat)
        if rings:
            polygons.append(rings)
    return json.dumps(polygons, separators=(",", ":")) if polygons else None


def convert(job: tuple[int, str, float]) -> list[tuple]:
    level, file, tolerance = job
    codes, shapes = [], []
    for code, path in ROW.findall(Path(file).read_text(encoding="utf-8")):
        try:
            shapes.append(to_shape(path))
            codes.append(code)
        except (ValueError, KeyError, IndexError, TypeError, shapely.errors.GEOSException) as exc:
            print(f"skipped {code}: {exc}")
    # collections left over from repairs may hold stray lines: keep the areas only
    shapes = [shapely.MultiPolygon([p for p in shapely.get_parts(shapely.get_parts(s)) if p.geom_type == "Polygon"])
              for s in shapes]
    simple = shapely.coverage_simplify(shapes, tolerance)
    rows = []
    for code, full, small in zip(codes, shapes, simple):
        text = encode(small) or encode(full)
        if text:
            rows.append((code, level, (small if not small.is_empty else full).bounds, text))
    return rows


def main() -> int:
    source = Path(sys.argv[1]) / "db"
    with (ROOT / "data" / "wilayah.csv").open(encoding="utf-8-sig") as fh:
        official = {r["kode"]: int(r["level"]) for r in csv.DictReader(fh)}
    jobs = [(level, str(f), tol) for level, (folder, tol) in enumerate(LEVELS) for f in sorted((source / folder).rglob("*.sql"))]
    jobs.sort(key=lambda j: -Path(j[1]).stat().st_size)
    regions: dict[str, tuple] = {}
    with ProcessPoolExecutor(max(2, (os.cpu_count() or 4) - 2)) as pool:
        for part in pool.map(convert, jobs, chunksize=2):
            regions.update((r[0], r) for r in part if official.get(r[0]) == r[1])
    # one row per parent region: far smaller than one row per village, and quick to look up
    groups: dict[str, list[tuple]] = {}
    for code in sorted(regions):
        groups.setdefault(code.rpartition(".")[0], []).append(regions[code])
    OUT.unlink(missing_ok=True)
    db = sqlite3.connect(OUT)
    db.execute("CREATE TABLE shapes (parent TEXT PRIMARY KEY, level INT, w REAL, s REAL, e REAL, n REAL, outlines BLOB)")
    for parent, group in groups.items():
        boxes = list(zip(*(g[2] for g in group)))
        text = "\n".join(f"{code} {outline}" for code, _, _, outline in group)
        box = (min(boxes[0]), min(boxes[1]), max(boxes[2]), max(boxes[3]))
        db.execute("INSERT INTO shapes VALUES (?,?,?,?,?,?,?)", (parent, group[0][1], *box, zlib.compress(text.encode(), 9)))
    db.commit()
    db.execute("VACUUM")
    db.close()
    for level, (folder, _) in enumerate(LEVELS):
        print(f"{folder}: {sum(r[1] == level for r in regions.values())} of {sum(v == level for v in official.values())} regions")
    print(f"{OUT.name}: {OUT.stat().st_size / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
