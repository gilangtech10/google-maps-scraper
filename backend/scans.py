"""Creates scan jobs, whether someone pressed Start or a schedule came due."""

from .core import db, wilayah
from .core.config import MAX_PAGES
from .vocab import region_label


def describe_location(codes: list[str]) -> str:
    """'Cideng, Gambir, Jakarta Pusat' or '24 villages, Jakarta Pusat'."""
    W = wilayah.get()
    first = W.by_kode[codes[0]]
    if len(codes) == 1:
        return f"{first.nama}, {W.by_kode[first.parent].nama}, {region_label(first.kota)}"
    parts = [f"{len(codes)} villages"]
    if len({W.by_kode[c].parent for c in codes}) == 1:
        parts.append(W.by_kode[first.parent].nama)
    cities = {W.by_kode[c].kota for c in codes}
    parts.append(region_label(first.kota) if len(cities) == 1 else f"{len(cities)} cities")
    return ", ".join(parts)


def clean_keywords(raw: list[str]) -> list[str]:
    out = []
    for k in raw:
        k = " ".join(k.split()).lower()[:120]
        if k and k not in out:
            out.append(k)
    return out


def scan_name(scan: dict) -> str:
    return f"{', '.join(scan['keywords']) or 'Full Scan'} @ {describe_location(scan['villages'])}"


def create_scan(conn, scan: dict, schedule: int | None = None, refresh: bool = False) -> int:
    """`scan` has villages, keywords, depth, find_emails and fetch_details, already checked."""
    codes, keywords = scan["villages"], scan["keywords"]
    params = {"lokasi": describe_location(codes),
              "lanjutan": ["email"] * scan["find_emails"] + ["detail"] * scan["fetch_details"]}
    if schedule is not None:
        params["jadwal"] = schedule
    if schedule is not None or refresh:
        params["segarkan"] = True       # look at every place again instead of stopping as soon as nothing is new
    if not keywords:
        return db.create_job(conn, scan_name(scan), "sapu", {**params, "ketelitian": scan["depth"]}, codes)
    job = db.create_job(conn, scan_name(scan), "keyword", {**params, "keywords": keywords, "max_pages": MAX_PAGES}, codes)
    db.add_tasks(conn, job, [(c, k, 0) for c in codes for k in keywords])
    return job
