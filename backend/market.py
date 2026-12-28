"""Where a kind of business is missing, and what a region is missing.

Both views compare how many places there are with how many would be usual: as many as if the category had
the same share of all businesses as in the wider area. Reviews per place stand in for demand.
"""

from .core import wilayah
from .vocab import region_label

FEW = 0.75          # an opening has at most this share of the usual number
MIN_USUAL = 3       # below that, one place more or less changes everything
MIN_SCANNED = 0.5   # share of villages scanned; with less, places only look missing
MAX_CATEGORIES = 400
# length of a region code -> length of the codes one level down (cities for the whole country)
STEP = {0: 5, 2: 5, 5: 8, 8: 13, 13: 13}

NUMBERS = """count(*) {f}, count(p.rating) {f}, coalesce(sum(p.rating) {f}, 0)::float, coalesce(sum(p.jumlah_ulasan) {f}, 0),
             count(*) FILTER (WHERE {w}p.rating < 4), count(*) FILTER (WHERE {w}p.website IS NULL)"""
OPEN = "p.status = 'aktif' AND p.kode_kelurahan LIKE %s"


def _row(numbers, usual: float | None, demand: float, scanned: float) -> dict:
    """`demand`: reviews per place in the wider area."""
    n, rated, rating_sum, reviews, weak, no_site = numbers
    each = float(reviews) / n if n else None
    opening = (usual is not None and usual >= MIN_USUAL and n <= FEW * usual and scanned >= MIN_SCANNED
               and (each is None or each >= demand))
    return {"places": n, "usual": None if usual is None else round(usual, 1),
            "rating": round(rating_sum / rated, 2) if rated else None,
            "reviews_each": None if each is None else round(each, 1), "weak": weak / rated if rated else None,
            "no_website": no_site / n if n else None, "opening": opening}


def by_area(conn, category: str, parent: str, rollup: dict) -> list[dict]:
    """The areas one level below `parent`, for one category."""
    W, size = wilayah.get(), STEP[len(parent)]
    rows = conn.execute(f"""
        SELECT left(p.kode_kelurahan, %s), count(*), {NUMBERS.format(f="FILTER (WHERE p.c)", w="p.c AND ")}
        FROM (SELECT p.*, place_key IN (SELECT place_key FROM place_categories WHERE kategori = %s) AS c FROM places p) p
        WHERE {OPEN} GROUP BY 1""", (size, category, f"{parent}%")).fetchall()
    everything, found, reviews = (sum(r[i] for r in rows) for i in (1, 2, 5))
    if not found:
        return []
    out = []
    for code, total, *numbers in rows:
        area = W.by_kode.get(code)
        if area is None:
            continue
        villages, done, _ = rollup.get(code, (0, 0, 0))
        scanned = done / villages if villages else 0
        out.append({"key": code, "name": region_label(area.nama), "scanned": scanned, "filter": place_filter(code),
                    **_row(numbers, total * found / everything, float(reviews) / found, scanned)})
    return sorted(out, key=lambda r: (-r["places"], r["name"]))


def categories(conn, parent: str) -> tuple[int, dict[str, tuple]]:
    pattern = f"{parent}%"
    total = conn.execute(f"SELECT count(*) FROM places p WHERE {OPEN}", (pattern,)).fetchone()[0]
    rows = conn.execute(f"""SELECT k.kategori, {NUMBERS.format(f="", w="")}
                            FROM place_categories k JOIN places p USING (place_key)
                            WHERE {OPEN} GROUP BY 1""", (pattern,)).fetchall()
    return total, {name: tuple(numbers) for name, *numbers in rows}


def by_category(conn, parent: str, rollup: dict, country: tuple) -> list[dict]:
    """Every category in `parent` against the whole country. `country` is categories(conn, "")."""
    everywhere, usual = country
    total, here = categories(conn, parent) if parent else (everywhere, usual)
    villages, done, _ = rollup.get(parent, (0, 0, 0))
    scanned = done / villages if villages else 0
    out = []
    for name, numbers in usual.items():
        expected = total * numbers[0] / everywhere
        mine = here.get(name, (0, 0, 0, 0, 0, 0))
        if mine[0] or expected >= MIN_USUAL:
            demand = float(numbers[3]) / numbers[0]
            out.append({"key": name, "name": name, **_row(mine, expected if parent else None, demand, scanned)})
    # keep the openings even when a long list has to be cut
    out.sort(key=lambda r: (not r["opening"], -r["places"], r["name"]))
    return sorted(out[:MAX_CATEGORIES], key=lambda r: (-r["places"], r["name"]))


def place_filter(code: str) -> dict:
    """The filter on Places that shows a region."""
    W, parts = wilayah.get(), code.split(".") if code else []
    areas = [W.by_kode[".".join(parts[:i + 1])] for i in range(len(parts))]
    return {level: a.nama for level, a in zip(("province", "city", "district", "village"), areas)}


def scope(parent: str, rollup: dict) -> dict:
    W, parts = wilayah.get(), parent.split(".") if parent else []
    codes = [".".join(parts[:i + 1]) for i in range(len(parts))]
    villages, done, _ = rollup.get(parent, (0, 0, 0)) if parent else (0, 0, 0)
    return {"code": parent, "path": [{"code": c, "name": region_label(W.by_kode[c].nama)} for c in codes],
            "scanned": done / villages if villages else None, "filter": place_filter(parent)}
