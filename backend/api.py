"""HTTP routes used by the interface. Everything here speaks English field names."""

import json
import struct
import subprocess
from array import array
from datetime import date, datetime
from datetime import time as clock
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import backup, market, shapes, storage
from .core import db, parser, wilayah
from .core.config import SPEED_PROFILES
from .core.engine import KETELITIAN
from .core.kinds import kind_of
from .exporter import FORMATS, XLSX_MAX_ROWS
from .lookup import LookupFailed
from .scans import clean_keywords, create_scan, scan_name
from .scheduler import first_run, next_run
from .services import Busy, Services
from .vocab import BY_KEY, COLUMNS, DB_TO_KEY, LEAD_STAGES, MODES, job_status, public_value, region_label

router = APIRouter(prefix="/api")
PAGE_MAX = 500
MAX_VILLAGES = 20_000


def services(request: Request) -> Services:
    return request.app.state.services


def ready(request: Request) -> Services:
    s = services(request)
    if s.phase != "ready":
        raise HTTPException(503, "The database is not connected yet.")
    return s


def ready_for_job(request: Request) -> Services:
    s = ready(request)
    if s.exporter.locked:
        raise HTTPException(409, "Wait until the backup is restored or the clean-up is done.")
    return s


# ---- filters ------------------------------------------------------------------
class PlaceFilter(BaseModel):
    search: str | None = None
    job_id: int | None = None
    province: str | None = None
    city: str | None = None
    district: str | None = None
    village: str | None = None
    category: str | None = None
    min_rating: float | None = Field(None, ge=0, le=5)
    min_reviews: int | None = Field(None, ge=0)
    min_score: int | None = Field(None, ge=0, le=100)
    has_phone: bool = False
    has_email: bool = False
    website: Literal["yes", "no"] | None = None
    unclaimed: bool = False
    reachable: bool = False
    lead: Literal["yes", "no"] | None = None
    hide_closed: bool = True
    box: tuple[float, float, float, float] | None = None     # west, south, east, north
    hide_kinds: list[Annotated[int, Field(ge=0, le=7)]] = Field([], max_length=8)     # see core/kinds.py
    only_closed: bool = False
    shared_phone: bool = False
    stale_days: int | None = Field(None, ge=1, le=3650)
    # places picked by hand; an empty list would mean "no filter", so it is refused
    keys: list[str] | None = Field(None, min_length=1, max_length=10_000)

    def to_db(self) -> dict:
        f = {"cari": (self.search or "").strip(), "job_id": self.job_id, "provinsi": self.province,
             "kota": self.city, "kecamatan": self.district, "kelurahan": self.village, "kategori": self.category,
             "rating_min": self.min_rating, "ulasan_min": self.min_reviews, "skor_min": self.min_score,
             "ada_telepon": self.has_phone, "ada_email": self.has_email, "ada_website": self.website == "yes",
             "tanpa_website": self.website == "no", "belum_diklaim": self.unclaimed,
             "bisa_dihubungi": self.reachable, "lead": self.lead and {"yes": "ya", "no": "tidak"}[self.lead],
             "sembunyikan_jenis": self.hide_kinds, "kotak": self.box, "telepon_ganda": self.shared_phone,
             "lama_hari": self.stale_days, "kunci": self.keys}
        return {**{k: v for k, v in f.items() if v}, "tutup": self.only_closed,
                "sembunyikan_tutup": self.hide_closed and not self.only_closed}


# ---- app ----------------------------------------------------------------------
@router.get("/status")
def status(request: Request):
    s = services(request)
    return {"phase": s.phase, "error": s.db_error, "database": s.database_info(), "runner": s.runner.state(),
            "settings": s.settings.all(), "version": request.app.version, "demo": s.demo}


@router.get("/stats")
def stats(request: Request):
    return {"places": ready(request).total_places()}


@router.get("/options")
def options():
    return {
        "columns": [{"key": c.key, "label": c.label, "kind": c.kind, "default": c.default, "width": c.width}
                    for c in COLUMNS],
        "speeds": [{"name": k, "rate": v} for k, v in SPEED_PROFILES.items()],
        "depths": [{"name": k, "max_queries": v["max_queries"]} for k, v in KETELITIAN.items()],
    }


@router.post("/connect")
def connect(request: Request):
    s = services(request)
    s.connect()
    return {"phase": s.phase, "error": s.db_error}


class DemoSwitch(BaseModel):
    on: bool


@router.post("/demo")
def switch_demo(body: DemoSwitch, request: Request):
    s = services(request)
    try:
        s.set_demo(body.on)
    except Busy:
        raise HTTPException(409, "Stop the running job or export first.") from None
    return {"phase": s.phase, "demo": s.demo}


class SavedView(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    filter: PlaceFilter
    order: str
    desc: bool


class SettingsPatch(BaseModel):
    theme: Literal["light", "dark", "system"] | None = None
    palette: Literal["survey", "ocean", "plum", "sand", "graphite"] | None = None
    speed: str | None = None
    depth: str | None = None
    find_emails: bool | None = None
    fetch_details: bool | None = None
    street_map: bool | None = None
    table: dict | None = None
    message: str | None = Field(None, max_length=1000)
    views: list[SavedView] | None = Field(None, max_length=50)


@router.patch("/settings")
def patch_settings(body: SettingsPatch, request: Request):
    s = services(request)
    if body.speed is not None and body.speed not in SPEED_PROFILES:
        raise HTTPException(422, "Unknown speed")
    if body.depth is not None and body.depth not in KETELITIAN:
        raise HTTPException(422, "Unknown scan depth")
    out = s.settings.update(body.model_dump(exclude_unset=True))
    if body.speed is not None:
        s.runner.set_speed(body.speed)
    return out


@router.post("/quit")
def quit_app(request: Request):
    handler = request.app.state.desktop.get("quit")
    if handler is None:
        raise HTTPException(409, "Not running as a desktop app")
    handler()
    return {"ok": True}


# ---- regions ------------------------------------------------------------------
def _region(code: str, rollup: dict) -> dict:
    a = wilayah.get().by_kode[code]
    villages, scanned, places = rollup.get(code, (0, 0, 0))
    return {"code": code, "name": region_label(a.nama), "level": a.level, "villages": villages, "scanned": scanned,
            "places": places}


@router.get("/regions")
def regions(request: Request, parent: str = ""):
    rollup = ready(request).region_rollup()
    return [_region(a.kode, rollup) for a in wilayah.get().anak(parent)]


@router.get("/regions/search")
def search_regions(request: Request, q: str, limit: int = 40):
    """Regions whose name contains the text; best matches (prefix, larger area) first."""
    s = ready(request)
    needle = " ".join(q.lower().split())
    if len(needle) < 2:
        return []
    W = wilayah.get()
    hits = []
    for a in W.by_kode.values():
        name = region_label(a.nama).removeprefix("Kab. ").lower()
        pos = name.find(needle)
        if pos >= 0:
            starts_word = pos == 0 or name[pos - 1] == " "
            hits.append((name != needle, not starts_word, a.level, name, a.kode))
    hits.sort()
    rollup = s.region_rollup()
    out = []
    for *_, code in hits[:min(limit, 100)]:
        path, parts = [], code.split(".")
        for i in range(1, len(parts)):
            path.append(region_label(W.by_kode[".".join(parts[:i])].nama))
        out.append({**_region(code, rollup), "path": path})
    return out


def _shapes(rows: list[tuple[str, str]], rollup: dict) -> Response:
    """Outlines are already JSON text, so they are pasted in rather than parsed and written again."""
    parts = [f'{{"rings":{text},{json.dumps(_region(code, rollup), ensure_ascii=False)[1:]}' for code, text in rows]
    return Response(f"[{','.join(parts)}]", media_type="application/json")


@router.get("/regions/shapes")
def region_shapes(request: Request, level: int = 1, box: str = "-180,-90,180,90", code: str | None = None):
    """Outlines of the regions of one level around the box (west,south,east,north), or of a single region."""
    if code is not None:
        return _shapes(shapes.of([code]), ready(request).region_rollup())
    try:
        w, s, e, n = (float(v) for v in box.split(","))
    except ValueError:
        raise HTTPException(422, "box needs four numbers") from None
    if level not in range(4) or (level == 3 and (e - w) * (n - s) > 4):
        raise HTTPException(422, "Zoom in to load this level")
    return _shapes(shapes.in_box(level, (w, s, e, n)), ready(request).region_rollup())


@router.get("/regions/{code}/villages")
def villages(code: str, request: Request):
    """Codes of every village under a region (used when a whole region is ticked)."""
    ready(request)
    return [a.kode for a in wilayah.get().kelurahan_di(code)]


# ---- dashboard ----------------------------------------------------------------
TOP = 8


@router.get("/overview")
def overview(request: Request):
    s = ready(request)
    rollup, W = s.region_rollup(), wilayah.get()
    provinces = [rollup[a.kode] for a in W.anak("")]
    cities: dict[tuple, int] = {}
    for province, city, _district, _village, n in s.area_groups(None, True):
        if city:
            cities[(province, city)] = cities.get((province, city), 0) + n
    best = sorted(cities.items(), key=lambda kv: -kv[1])[:TOP]
    return {**s.overview(),
            "villages": sum(p[0] for p in provinces), "scanned": sum(p[1] for p in provinces),
            "cities_total": len(cities),
            "categories": [{"name": k, "count": n} for k, n in s.category_counts({"sembunyikan_tutup": True})[:TOP]],
            "cities": [{"province": p, "city": c, "label": region_label(c), "count": n} for (p, c), n in best]}


# ---- storage ------------------------------------------------------------------
@router.get("/storage")
def storage_use(request: Request):
    return ready(request).storage()


class CleanUp(BaseModel):
    originals: bool = False     # also remove what Google sent, which holds the photos and reviews


@router.post("/storage/clean")
def clean_up(body: CleanUp, request: Request):
    s = ready(request)
    _nothing_running(s)
    with s.pool.connection() as conn:
        free, size = storage.free_space(conn), storage.database_size(conn)
    if free is not None and free < size:    # the tables are written anew before the old ones go
        raise HTTPException(409, f"This needs about {size / 2**30:.1f} GB of free disk space for a moment. "
                                 f"There is {free / 2**30:.1f} GB.")
    return {"id": s.exporter.clean(body.originals, s.cache.clear)}


# ---- market -------------------------------------------------------------------
def _market(request: Request, parent: str, rows) -> dict:
    s = ready(request)
    if parent and parent not in wilayah.get().by_kode:
        raise HTTPException(404, "There is no region with this code.")
    return {"scope": market.scope(parent, s.region_rollup()), "rows": rows(s)}


@router.get("/market/areas")
def market_areas(request: Request, category: str, parent: str = ""):
    return _market(request, parent, lambda s: s.market_areas(category, parent))


@router.get("/market/categories")
def market_categories(request: Request, parent: str = ""):
    return _market(request, parent, lambda s: s.market_categories(parent))


# ---- jobs ---------------------------------------------------------------------
def _job(j: dict) -> dict:
    p = j["params"] or {}
    return {"id": j["id"], "name": j["nama"], "mode": MODES.get(j["mode"], j["mode"]), "status": job_status(j["status"]),
            "found": j["total_ditemukan"], "new": j["total_baru"], "requests": j["requests"],
            "queries_done": j["task_selesai"], "queries_total": j["task_total"], "villages_done": j["area_selesai"],
            "villages_total": j["area_total"], "created_at": j["dibuat_at"], "updated_at": j["diperbarui_at"],
            "keywords": p.get("keywords", []), "depth": p.get("ketelitian"), "location": p.get("lokasi")}


@router.get("/jobs")
def jobs(request: Request):
    with ready(request).pool.connection() as conn:
        return [_job(j) for j in db.list_jobs(conn)]


class NewJob(BaseModel):
    villages: list[str] = Field(min_length=1, max_length=MAX_VILLAGES)
    keywords: list[str] = Field(default=[], max_length=200)
    depth: str = "Normal"
    find_emails: bool = False
    fetch_details: bool = False


def _checked(body: NewJob) -> dict:
    W = wilayah.get()
    codes = list(dict.fromkeys(body.villages))
    unknown = [c for c in codes if c not in W.by_kode or W.by_kode[c].level != 3]
    if unknown:
        raise HTTPException(422, f"Unknown village code: {unknown[0]}")
    if body.depth not in KETELITIAN:
        raise HTTPException(422, "Unknown scan depth")
    return {"villages": codes, "keywords": clean_keywords(body.keywords), "depth": body.depth, "find_emails": body.find_emails,
            "fetch_details": body.fetch_details}


class StartJob(NewJob):
    refresh: bool = False       # also update the places that are already known


@router.post("/jobs", status_code=201)
def create_job(body: StartJob, request: Request):
    s = ready_for_job(request)
    scan = _checked(body)
    with s.pool.connection() as conn:
        jid = create_scan(conn, scan, refresh=body.refresh)
    return {"id": jid, "outcome": s.runner.run(jid)}


def _existing_job(conn, job_id: int) -> dict:
    job = db.get_job(conn, job_id)
    if job is None:
        raise HTTPException(404, "This job no longer exists.")
    return job


@router.get("/jobs/{job_id}/areas")
def job_areas(job_id: int, request: Request):
    W = wilayah.get()
    with ready(request).pool.connection() as conn:
        _existing_job(conn, job_id)
        rows = conn.execute("SELECT kode_kelurahan, status, queries, ditemukan_di_area FROM job_areas "
                            "WHERE job_id = %s ORDER BY urutan", (job_id,)).fetchall()
    return [{"code": c, "name": W.by_kode[c].nama, "district": W.by_kode[W.by_kode[c].parent].nama,
             "status": job_status(st), "queries": q, "found": n} for c, st, q, n in rows if c in W.by_kode]


@router.get("/jobs/{job_id}/shapes")
def job_shapes(job_id: int, request: Request):
    s = ready(request)
    with s.pool.connection() as conn:
        _existing_job(conn, job_id)
        codes = [r[0] for r in conn.execute("SELECT kode_kelurahan FROM job_areas WHERE job_id = %s", (job_id,))]
    return _shapes(shapes.of(codes), s.region_rollup())


@router.post("/jobs/{job_id}/resume")
def resume_job(job_id: int, request: Request):
    s = ready_for_job(request)
    with s.pool.connection() as conn:
        if _existing_job(conn, job_id)["status"] == "selesai":
            raise HTTPException(409, "This job is already completed.")
    return {"outcome": s.runner.run(job_id)}


@router.post("/jobs/stop")
def stop_job(request: Request):
    services(request).runner.stop()
    return services(request).runner.state()


@router.post("/jobs/{job_id}/unqueue")
def unqueue_job(job_id: int, request: Request):
    services(request).runner.unqueue(job_id)
    return services(request).runner.state()


@router.delete("/jobs/{job_id}", status_code=204)
def delete_job(job_id: int, request: Request):
    s = ready(request)
    if s.runner.state()["job_id"] == job_id:
        raise HTTPException(409, "Stop this job before deleting it.")
    s.runner.unqueue(job_id)
    with s.pool.connection() as conn:
        db.delete_job(conn, job_id)
    s.cache.clear()


# ---- schedules ----------------------------------------------------------------
Every = Literal[1, 7, 30]   # days


class NewSchedule(NewJob):
    every: Every
    time: clock


@router.get("/schedules")
def schedules(request: Request):
    out = []
    with ready(request).pool.connection() as conn:
        for sid, name, every, at, next_at, active, last in conn.execute(
                "SELECT id, nama, tiap_hari, jam, berikutnya, aktif, job_terakhir FROM jadwal "
                "ORDER BY aktif DESC, berikutnya, id").fetchall():
            job = db.get_job(conn, last) if last is not None else None
            out.append({"id": sid, "name": name, "every": every, "time": f"{at:%H:%M}", "next_at": next_at, "active": active,
                        "last": job and {"id": last, "status": job_status(job["status"]), "started_at": job["dibuat_at"],
                                         "new": job["total_baru"], **db.job_changes(conn, last)}})
    return out


@router.post("/schedules", status_code=201)
def create_schedule(body: NewSchedule, request: Request):
    scan = _checked(body)
    next_at = first_run(datetime.now(), body.time)
    with ready(request).pool.connection() as conn:
        sid = conn.execute("INSERT INTO jadwal (nama, pemindaian, tiap_hari, jam, berikutnya) "
                           "VALUES (%s, %s, %s, %s, %s) RETURNING id",
                           (scan_name(scan), Jsonb(scan), body.every, body.time, next_at)).fetchone()[0]
    return {"id": sid, "next_at": next_at}


class SchedulePatch(BaseModel):
    every: Every | None = None
    time: clock | None = None
    active: bool | None = None


@router.patch("/schedules/{schedule_id}", status_code=204)
def update_schedule(schedule_id: int, body: SchedulePatch, request: Request):
    with ready(request).pool.connection() as conn, conn.transaction():
        row = conn.execute("SELECT tiap_hari, jam, berikutnya, aktif FROM jadwal WHERE id = %s FOR UPDATE",
                           (schedule_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "This schedule no longer exists.")
        every, at, planned, active = row
        now, new_every, new_at = datetime.now(), body.every or every, at if body.time is None else body.time
        # another rhythm starts afresh; otherwise the plan keeps its day
        next_at = first_run(now, new_at) if new_every != every else next_run(planned, now, every, new_at)
        conn.execute("UPDATE jadwal SET tiap_hari = %s, jam = %s, berikutnya = %s, aktif = %s WHERE id = %s",
                     (new_every, new_at, next_at, active if body.active is None else body.active, schedule_id))


@router.post("/schedules/{schedule_id}/run")
def run_schedule(schedule_id: int, request: Request):
    s = ready_for_job(request)
    with s.pool.connection() as conn:
        if conn.execute("SELECT 1 FROM jadwal WHERE id = %s", (schedule_id,)).fetchone() is None:
            raise HTTPException(404, "This schedule no longer exists.")
    job = request.app.state.scheduler.run_now(schedule_id)
    if job is None:
        raise HTTPException(409, "Its previous scan has not finished yet, or its villages no longer exist.")
    return {"id": job, "outcome": "running" if s.runner.state()["job_id"] == job else "queued"}


@router.delete("/schedules/{schedule_id}", status_code=204)
def delete_schedule(schedule_id: int, request: Request):
    with ready(request).pool.connection() as conn:
        conn.execute("DELETE FROM jadwal WHERE id = %s", (schedule_id,))


# ---- places -------------------------------------------------------------------
class PlaceQuery(BaseModel):
    filter: PlaceFilter = PlaceFilter()
    columns: list[str] = []
    order: str = "first_seen"
    desc: bool = True
    offset: int = Field(0, ge=0)
    limit: int = Field(200, ge=1, le=PAGE_MAX)


def _column_keys(keys: list[str]) -> list[str]:
    known = [k for k in dict.fromkeys(keys) if k in BY_KEY]
    return known or [c.key for c in COLUMNS if c.default]


def _order(key: str) -> str:
    return BY_KEY[key].db if key in BY_KEY else "first_seen"


@router.post("/places/query")
def query_places(body: PlaceQuery, request: Request):
    keys = _column_keys(body.columns)
    with ready(request).pool.connection() as conn:
        rows = db.fetch_places(conn, body.filter.to_db(), _order(body.order), body.desc, body.limit, body.offset,
                               [BY_KEY[k].db for k in keys])
    return {"rows": [{"key": r[0], **{k: public_value(BY_KEY[k].db, v) for k, v in zip(keys, r[1:])}} for r in rows],
            "more": len(rows) == body.limit}


@router.post("/places/count")
def count_places(body: PlaceFilter, request: Request):
    with ready(request).pool.connection() as conn:
        return {"count": db.count_places(conn, body.to_db())}


@router.post("/places/points")
def place_points(body: PlaceFilter, request: Request):
    """Every matching place as compact binary: count (uint32), padding, int32 lng/lat pairs, 16-byte keys, 3-byte traits."""
    with ready(request).pool.connection() as conn:
        coords, keys, traits = db.map_points(conn, body.to_db())
    swapped = array("i", coords)
    swapped.byteswap()      # PostgreSQL writes big-endian, browsers read little-endian
    return Response(struct.pack("<II", len(swapped) // 2, 0) + swapped.tobytes() + keys + traits,
                    media_type="application/octet-stream")


class DeletePlaces(BaseModel):
    filter: PlaceFilter
    expect: int     # how many the user agreed to


@router.post("/places/delete")
def delete_places(body: DeletePlaces, request: Request):
    """Removes the places with their leads, notes and history. A later scan can find them again."""
    s = ready(request)
    _nothing_running(s)     # a scan would go on linking its finds to places that are gone
    with s.pool.connection() as conn, conn.transaction():
        deleted = db.delete_places(conn, body.filter.to_db())
        if deleted != body.expect:
            raise HTTPException(409, "The places changed in the meantime. Nothing was deleted; check your selection.")
    s.cache.clear()
    return {"deleted": deleted}


CARD_COLUMNS = ["name", "category", "rating", "reviews", "phone", "website", "status", "lead_score", "lead_stage"]


class Keys(BaseModel):
    keys: list[str] = Field(max_length=PAGE_MAX)


@router.post("/places/cards")
def place_cards(body: Keys, request: Request):
    """The essentials of the places somebody sees on the map, in the order they were asked for."""
    cols = ", ".join(db.col_sql(BY_KEY[k].db) for k in CARD_COLUMNS)
    with ready(request).pool.connection() as conn:
        rows = {r[0]: r for r in conn.execute(f"SELECT place_key, {cols} FROM places WHERE place_key = ANY(%s)", (body.keys,))}
    return [{"key": k, **{c: public_value(BY_KEY[c].db, v) for c, v in zip(CARD_COLUMNS, rows[k][1:])}}
            for k in dict.fromkeys(body.keys) if k in rows]


class FacetQuery(BaseModel):
    filter: PlaceFilter = PlaceFilter()
    level: Literal["province", "city", "district", "village", "category"]


@router.post("/places/facets")
def facets(body: FacetQuery, request: Request):
    """Choices for one filter with their counts, given the wider filters above it."""
    s, f = ready(request), body.filter
    if body.level == "category":
        g = PlaceFilter(job_id=f.job_id, province=f.province, city=f.city, district=f.district, village=f.village,
                        hide_closed=f.hide_closed)
        return [{"value": k, "label": k, "count": n} for k, n in s.category_counts(g.to_db())]
    levels = ["province", "city", "district", "village"]
    i = levels.index(body.level)
    above = [(j, getattr(f, levels[j])) for j in range(i) if getattr(f, levels[j])]
    counts: dict[str, int] = {}
    for g in s.area_groups(f.job_id, f.hide_closed):
        if g[i] is not None and all(g[j] == want for j, want in above):
            counts[g[i]] = counts.get(g[i], 0) + g[4]
    items = [{"value": v, "label": region_label(v), "count": n} for v, n in counts.items()]
    return sorted(items, key=lambda x: x["label"].casefold())


def _place(conn, key: str) -> dict:
    cols = ", ".join(db.col_sql(c.db) for c in COLUMNS)
    row = conn.execute(f"SELECT coalesce(payload_detail, payload_mentah), {cols} FROM places WHERE place_key = %s",
                       (key,)).fetchone()
    if row is None:
        raise HTTPException(404, "This place is no longer in the database.")
    payload, *values = row
    payload = parser.decompress(payload)
    history = conn.execute("SELECT sampai, rating, jumlah_ulasan, status FROM place_history WHERE place_key = %s "
                           "ORDER BY sampai", (key,)).fetchall()
    out = {DB_TO_KEY[c.db]: public_value(c.db, v) for c, v in zip(COLUMNS, values)}
    out["city"] = out["city"] and region_label(out["city"])
    return {"key": key, **out, "kind": kind_of(out["category"]),
            "photos": parser.parse_photos(payload), "top_reviews": parser.parse_reviews(payload),
            "history": [{"date": d, "rating": public_value("rating", r), "reviews": n,
                         "status": public_value("status", st)} for d, r, n, st in history],
            "same_phone": [{"key": k, "name": n, "lead_stage": public_value("tahap", t)} for k, n, t in db.same_phone(conn, key)]}


@router.get("/places/{key}")
def place(key: str, request: Request):
    with ready(request).pool.connection() as conn:
        return _place(conn, key)


@router.post("/places/{key}/details")
def fetch_details(key: str, request: Request):
    """Everything Google shows about one place, as it is right now."""
    s = ready_for_job(request)
    with s.pool.connection() as conn:
        _place(conn, key)       # 404 before asking Google
    try:
        found = s.lookup.detail(key)
    except LookupFailed as exc:
        raise HTTPException(503, str(exc)) from None
    with s.pool.connection() as conn:
        db.update_detail(conn, found)
        return _place(conn, key)


@router.post("/places/{key}/contacts")
def fetch_contacts(key: str, request: Request):
    """Looks for an email and social accounts on the place's own website."""
    s = ready_for_job(request)
    with s.pool.connection() as conn:
        website = _place(conn, key)["website"]
    if website:
        found = s.lookup.contacts(website)
        with s.pool.connection() as conn:
            db.update_contacts(conn, key, found)
    with s.pool.connection() as conn:
        return _place(conn, key)


# ---- leads --------------------------------------------------------------------
LEAD_COLUMNS = ["name", "category", "city", "phone", "whatsapp", "email", "rating", "reviews", "status",
                "lead_score", "lead_stage", "lead_follow_up", "lead_notes"]
MAX_LEADS = 5000


@router.get("/leads")
def leads(request: Request):
    """The whole pipeline, the earliest follow-up first."""
    with ready(request).pool.connection() as conn:
        rows = db.fetch_places(conn, {"lead": "ya", "sembunyikan_tutup": False}, "tindak_lanjut", False, MAX_LEADS, 0,
                               [BY_KEY[k].db for k in LEAD_COLUMNS])
    return [{"key": r[0], **{k: public_value(BY_KEY[k].db, v) for k, v in zip(LEAD_COLUMNS, r[1:])}} for r in rows]


class NewLeads(BaseModel):
    keys: list[str] = Field(min_length=1, max_length=PAGE_MAX)


@router.post("/leads", status_code=201)
def add_leads(body: NewLeads, request: Request):
    with ready(request).pool.connection() as conn:
        total = conn.execute("SELECT count(*) FROM leads").fetchone()[0]
        if total + len(body.keys) > MAX_LEADS:
            raise HTTPException(409, f"The pipeline holds at most {MAX_LEADS} leads. Remove some first.")
        return {"added": db.add_leads(conn, body.keys)}


@router.post("/leads/matching", status_code=201)
def add_matching_leads(body: PlaceFilter, request: Request):
    f = body.to_db()
    with ready(request).pool.connection() as conn:
        room = MAX_LEADS - conn.execute("SELECT count(*) FROM leads").fetchone()[0]
        if body.lead != "yes" and db.count_places(conn, {**f, "lead": "tidak"}) > room:
            raise HTTPException(409, f"The pipeline holds at most {MAX_LEADS} leads and has room for {room} more.")
        return {"added": db.add_matching_leads(conn, f)}


class LeadPatch(BaseModel):
    stage: Literal["new", "contacted", "interested", "won", "lost"] = "new"
    notes: str = Field("", max_length=5000)
    follow_up: date | None = None


@router.patch("/leads/{key}", status_code=204)
def update_lead(key: str, body: LeadPatch, request: Request):
    given = body.model_dump(exclude_unset=True)
    changes = {}
    if "stage" in given:
        changes["tahap"] = next(k for k, v in LEAD_STAGES.items() if v == given["stage"])
    if "notes" in given:
        changes["catatan"] = given["notes"].replace("\x00", "")
    if "follow_up" in given:
        changes["tindak_lanjut"] = given["follow_up"]
    with ready(request).pool.connection() as conn:
        if not db.update_lead(conn, key, changes):
            raise HTTPException(404, "This place is no longer a lead.")


@router.delete("/leads/{key}", status_code=204)
def delete_lead(key: str, request: Request):
    with ready(request).pool.connection() as conn:
        db.delete_lead(conn, key)


# ---- export -------------------------------------------------------------------
class ExportRequest(BaseModel):
    format: Literal["csv", "xlsx", "geojson"]
    filter: PlaceFilter = PlaceFilter()
    columns: list[str] = []
    order: str = "name"
    desc: bool = False


@router.post("/export")
def export(body: ExportRequest, request: Request):
    s = ready(request)
    f = body.filter.to_db()
    with s.pool.connection() as conn:
        total = db.count_places(conn, f)
    if total == 0:
        raise HTTPException(409, "No places match this filter.")
    if body.format == "xlsx" and total > XLSX_MAX_ROWS:
        raise HTTPException(409, "Excel files hold at most 1,048,575 places. Narrow the filter or export to CSV.")
    # the destination always comes from the system's own Save dialog, never from the page
    path = request.app.state.desktop["save_dialog"](f"places_{datetime.now():%Y%m%d_%H%M}.{body.format}",
                                                    FORMATS[body.format])
    if path is None:
        return {"id": None}
    path = Path(path)
    if path.suffix.lower() != f".{body.format}":
        path = path.with_name(f"{path.name}.{body.format}")
    return {"id": s.exporter.start(path, body.format, f, _column_keys(body.columns), _order(body.order), body.desc,
                                   total)}


def _own_data(request: Request) -> Services:
    s = ready(request)
    if s.demo:
        raise HTTPException(409, "Switch off demo mode first.")
    return s


@router.post("/backup")
def make_backup(request: Request):
    s = _own_data(request)
    path = request.app.state.desktop["save_dialog"](f"maps_backup_{datetime.now():%Y%m%d_%H%M}.zip", backup.FILE_TYPE)
    if path is None:
        return {"id": None}
    path = Path(path)
    if path.suffix.lower() != ".zip":
        path = path.with_name(f"{path.name}.zip")
    with s.pool.connection() as conn:
        total = backup.total_rows(conn)
    return {"id": s.exporter.backup(path, total)}


def _nothing_running(s: Services) -> None:
    if s.runner.busy or s.exporter.busy:
        raise HTTPException(409, "Stop the running job or export first.")


@router.post("/restore")
def restore_backup(request: Request):
    s = _own_data(request)
    _nothing_running(s)
    path = request.app.state.desktop["open_dialog"](backup.FILE_TYPE)
    if path is None:
        return {"id": None}
    _nothing_running(s)     # the dialog may have been open for a while
    try:
        manifest = backup.read_manifest(Path(path))
    except backup.NotABackup as exc:
        raise HTTPException(422, str(exc)) from None
    return {"id": s.exporter.restore(Path(path), manifest["rows"], s.cache.clear)}


@router.post("/export/{export_id}/cancel")
def cancel_export(export_id: int, request: Request):
    services(request).exporter.cancel(export_id)
    return {"ok": True}


@router.post("/export/{export_id}/reveal")
def reveal_export(export_id: int, request: Request):
    path = services(request).exporter.finished.get(export_id)
    if path is None or not path.exists():
        raise HTTPException(404, "The file was moved or deleted.")
    subprocess.Popen(f'explorer /select,"{path}"')  # noqa: S603 - path chosen by the user in the Save dialog
    return {"ok": True}
