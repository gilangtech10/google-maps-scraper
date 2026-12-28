"""Mesin job: membagi pekerjaan jadi task, menjalankannya paralel, menyimpan ke DB.

Mode:
  keyword - tiap keyword x tiap kelurahan terpilih.
  sapu    - "sapu bersih" satu kelurahan: kategori awal diurutkan menurut hasil
            belajar, kategori baru dari hasil ikut dicari (snowball), berhenti
            sendiri saat query-query terakhir tidak lagi menemukan tempat baru.
  detail  - lengkapi tempat terpilih lewat endpoint detail (1 request/tempat).
  email   - crawl website tempat terpilih untuk email & media sosial.

Semua state ada di DB (tasks/job_areas/places), jadi job yang dihentikan atau
terputus bisa dilanjutkan dari titik terakhir. Hanya thread koordinator yang
menulis ke DB; worker murni HTTP + parsing.
"""

import threading
import time
import traceback
from collections import deque
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from dataclasses import dataclass, field

from . import db, enrich, parser, wilayah
from .client import Blocked, MapsClient, Stopped, Throttle
from .config import MAX_PAGES, PER_PAGE, WORKERS

# Aturan jenuh mode sapu (per kelurahan). Sebuah kelurahan dianggap jenuh bila
# total tempat baru dalam `window` query terakhir <= max(min_new, frac x tempat
# yang sudah dikenal). Terukur di Cideng (Jakarta Pusat): query ke-350..397 masih
# memberi ~3 tempat baru/query, jadi "Normal" sengaja lebih longgar dari itu.
KETELITIAN = {
    "Quick":    {"min_queries": 30, "window": 25, "min_new": 5, "frac": 0.010, "max_queries": 300},
    "Normal":   {"min_queries": 50, "window": 40, "min_new": 8, "frac": 0.004, "max_queries": 700},
    "Thorough": {"min_queries": 80, "window": 60, "min_new": 5, "frac": 0.002, "max_queries": 1500},
}
DEFAULT_KETELITIAN = "Normal"
# nama lama (UI berbahasa Indonesia) yang mungkin tersimpan di params job lama
KETELITIAN_ALIAS = {"Cepat": "Quick", "Maksimal": "Thorough"}
PAGE_MIN_IN_AREA = 0.3     # halaman berikut hanya diambil bila >=30% hasil di area target
PRIOR_NEW = 20.0           # dugaan awal "tempat baru per query" untuk kategori belum teruji
PRIOR_WEIGHT = 3


STATUS_EN = {"selesai": "completed", "dijeda": "paused", "gagal": "failed"}


@dataclass
class AreaState:
    kode: str
    urutan: int
    hint_kec: str
    status: str = "menunggu"
    pending: list = field(default_factory=list)     # [(prioritas, keyword)]
    queried: set = field(default_factory=set)       # semua keyword yang pernah dijadwalkan
    known: set = field(default_factory=set)         # place_key di kelurahan ini
    recent: deque = field(default_factory=deque)
    done: int = 0
    running: int = 0
    cat_seen: dict = field(default_factory=dict)    # kategori ditemukan -> frekuensi


class Engine:
    """Satu engine menjalankan satu job pada satu waktu, di thread latar."""

    def __init__(self, rate: float, workers: int = WORKERS, on_log=None, on_progress=None,
                 on_finished=None, throttle: Throttle | None = None, on_query=None, on_area=None,
                 client_factory=None):
        # throttle boleh dipakai bersama antar job supaya "ingatan" limit tidak hilang
        self.throttle = throttle or Throttle(rate)
        self.throttle.set_rate(rate)
        self.throttle.on_event = self._log
        # mode demo mengganti klien Google; klien itu membawa parser & crawler-nya sendiri
        self.client = (client_factory or MapsClient)(self.throttle)
        self._parse_place = getattr(self.client, "parse_place", None) or (lambda p: parser.parse_place(p))
        self._parse_detail = getattr(self.client, "parse_detail", None) or (lambda p: parser.parse_detail(p))
        self.workers = workers
        self.on_log = on_log or (lambda m: None)
        self.on_progress = on_progress or (lambda d: None)
        self.on_finished = on_finished or (lambda job_id, status: None)
        self.on_query = on_query or (lambda d: None)   # satu query selesai (untuk grafik langsung)
        self.on_area = on_area or (lambda d: None)     # status kelurahan berubah
        self.stop_event = threading.Event()
        self.thread: threading.Thread | None = None
        self.job_id: int | None = None
        self._last_progress = 0.0
        self.stats = {}

    # ---- kontrol ------------------------------------------------------------
    @property
    def running(self) -> bool:
        return self.thread is not None and self.thread.is_alive()

    def start(self, job_id: int) -> None:
        if self.running:
            raise RuntimeError("Masih ada job yang berjalan")
        self.stop_event.clear()
        self.job_id = job_id
        self.thread = threading.Thread(target=self._run, args=(job_id,), daemon=True, name=f"job-{job_id}")
        self.thread.start()

    def stop(self) -> None:
        self.stop_event.set()

    def set_rate(self, rate: float) -> None:
        self.throttle.set_rate(rate)

    def _log(self, msg: str) -> None:
        self.on_log(f"{time.strftime('%H:%M:%S')} {msg}")

    def _progress(self, force: bool = False, **extra) -> None:
        now = time.monotonic()
        if not force and now - self._last_progress < 0.4:
            return
        self._last_progress = now
        s = dict(self.stats)
        s.update(extra)
        elapsed = max(1e-6, now - s.get("t0", now))
        s["rate"] = (self.throttle.requests - s.get("req0", 0)) / elapsed
        s["requests"] = self.throttle.requests - s.get("req0", 0)
        s["elapsed"] = elapsed
        self.on_progress(s)

    # ---- eksekusi -----------------------------------------------------------
    def _run(self, job_id: int) -> None:
        status = "gagal"
        conn = None
        try:
            conn = db.connect()
            job = db.get_job(conn, job_id)
            db.set_job_status(conn, job_id, "berjalan")
            self.stats = {"job_id": job_id, "mode": job["mode"], "t0": time.monotonic(),
                          "req0": self.throttle.requests, "found": 0, "new": 0}
            self._log(f"== Starting job #{job_id}: {job['nama']}")
            if job["mode"] in ("keyword", "sapu"):
                finished = self._run_search(conn, job)
            elif job["mode"] == "detail":
                finished = self._run_detail(conn, job)
            elif job["mode"] == "email":
                finished = self._run_email(conn, job)
            else:
                raise ValueError(f"mode tidak dikenal: {job['mode']}")
            status = "selesai" if finished else "dijeda"
        except Exception as exc:  # noqa: BLE001
            self._log(f"[error] {type(exc).__name__}: {exc}")
            self._log(traceback.format_exc(limit=3))
        finally:
            if conn is not None:
                try:
                    db.set_job_status(conn, job_id, status)
                    conn.close()
                except Exception:  # noqa: BLE001
                    pass
            self._progress(force=True, status=status)
            self._log(f"== Job #{job_id} {STATUS_EN.get(status, status)}")
            self.on_finished(job_id, status)

    # ---- mode keyword & sapu -----------------------------------------------
    def _search_task(self, kode_kel: str, keyword: str, hint_kec: str, max_pages: int):
        """Worker: jalankan satu keyword di satu kelurahan, halaman demi halaman."""
        W = wilayah.get()
        query = f"{keyword} in {W.query_suffix(kode_kel)}"
        places, pages = [], 0
        for page in range(max_pages):
            payloads = self.client.search(query, page * PER_PAGE, self.stop_event)
            pages += 1
            parsed = []
            for p in payloads:
                rec = self._parse_place(p)
                if rec is None:
                    continue
                rec.update(W.resolve(rec.pop("_wil_seg"), rec["alamat"], rec.pop("_wil_kota"), hint_kec))
                rec["payload_mentah"] = parser.compress(p)
                parsed.append(rec)
            places.extend(parsed)
            if len(payloads) < PER_PAGE * 0.8:
                break  # Google sudah kehabisan hasil
            in_area = sum(1 for r in parsed if r["kode_kelurahan"] == kode_kel)
            if not parsed or in_area / len(parsed) < PAGE_MIN_IN_AREA:
                break  # hasil mulai bocor ke luar kelurahan
        return places, pages

    def _load_areas(self, conn, job) -> list[AreaState]:
        W = wilayah.get()
        rows = conn.execute("SELECT kode_kelurahan, urutan, status FROM job_areas WHERE job_id = %s "
                            "ORDER BY urutan", (job["id"],)).fetchall()
        areas = []
        for kode, urutan, status in rows:
            # 'berjalan' = terputus di tengah jalan -> aktifkan ulang dari state di DB
            a = AreaState(kode, urutan, W.by_kode[kode].parent,
                          "menunggu" if status == "berjalan" else status)
            areas.append(a)
        return areas

    def _seed_priorities(self, conn) -> dict[str, float]:
        out = {}
        for kat, urutan, dipakai, total_baru in conn.execute(
                "SELECT kategori, urutan, dipakai, total_baru FROM kategori_sapu"):
            prior = PRIOR_NEW - min(urutan, 1000) * 0.02
            out[kat] = (total_baru + prior * PRIOR_WEIGHT) / (dipakai + PRIOR_WEIGHT)
        return out

    def _activate(self, conn, job, area: AreaState, seeds: dict[str, float]) -> None:
        """Siapkan antrean task sebuah kelurahan (termasuk saat melanjutkan job)."""
        if job["mode"] == "sapu":
            existing = {r[0] for r in conn.execute(
                "SELECT keyword FROM tasks WHERE job_id = %s AND kode_kelurahan = %s",
                (job["id"], area.kode))}
            # kategori_sapu terus bertambah dari snowball; ambil yang prioritasnya
            # tertinggi saja - sisanya tetap bisa masuk lewat snowball kelurahan ini
            top = sorted(seeds.items(), key=lambda kv: -kv[1])[:self.rules["max_queries"]]
            new_rows = [(area.kode, k, pr) for k, pr in top if k not in existing]
            db.add_tasks(conn, job["id"], new_rows)
        rows = conn.execute("SELECT keyword, prioritas, status, baru_di_area FROM tasks "
                            "WHERE job_id = %s AND kode_kelurahan = %s ORDER BY diperbarui_at, id",
                            (job["id"], area.kode)).fetchall()
        for kw, pr, st, baru in rows:
            area.queried.add(kw)
            if st in ("menunggu", "gagal"):
                area.pending.append((pr, kw))
            elif st == "selesai":
                area.done += 1
                area.recent.append(baru)
        if (job["params"] or {}).get("segarkan"):
            # scan terjadwal memperbarui semua tempat: jenuh dihitung dari yang sudah ditemui job ini,
            # sebab wilayah yang sudah lengkap di DB akan langsung dianggap jenuh
            area.known = db.seen_in_job(conn, job["id"], area.kode) if area.done else set()
        else:
            area.known = db.known_in_area(conn, area.kode)
        area.status = "berjalan"
        self.on_area({"code": area.kode, "status": area.status, "queries": area.done,
                      "found": len(area.known)})
        conn.execute("UPDATE job_areas SET status = 'berjalan' WHERE job_id = %s AND kode_kelurahan = %s",
                      (job["id"], area.kode))

    def _saturated(self, area: AreaState) -> bool:
        r = self.rules
        if area.done >= r["max_queries"]:
            return True
        window = list(area.recent)[-r["window"]:]
        if area.done < r["min_queries"] or len(window) < r["window"]:
            return False
        return sum(window) <= max(r["min_new"], r["frac"] * len(area.known))

    def _close_area(self, conn, job, area: AreaState, status: str) -> None:
        area.status = status
        if area.pending:
            conn.execute("UPDATE tasks SET status = 'dilewati', diperbarui_at = now() "
                         "WHERE job_id = %s AND kode_kelurahan = %s AND status IN ('menunggu','gagal')",
                         (job["id"], area.kode))
            area.pending.clear()
        conn.execute("UPDATE job_areas SET status = %s, queries = %s, ditemukan_di_area = %s "
                     "WHERE job_id = %s AND kode_kelurahan = %s",
                     (status, area.done, len(area.known), job["id"], area.kode))
        self.on_area({"code": area.kode, "status": status, "queries": area.done,
                      "found": len(area.known)})
        nama = wilayah.get().by_kode[area.kode].nama
        reason = ("saturated - recent queries found no new places" if status == "jenuh"
                  else "completed")
        self._log(f"[{nama}] {reason}: {area.done} queries, {len(area.known)} places in this village")

    def _run_search(self, conn, job) -> bool:
        W = wilayah.get()
        mode = job["mode"]
        params = job["params"] or {}
        max_pages = int(params.get("max_pages", MAX_PAGES))
        preset = KETELITIAN_ALIAS.get(params.get("ketelitian"), params.get("ketelitian"))
        self.rules = KETELITIAN.get(preset, KETELITIAN[DEFAULT_KETELITIAN])
        areas = self._load_areas(conn, job)
        seeds = self._seed_priorities(conn) if mode == "sapu" else {}
        max_active = 2 if mode == "sapu" else max(2, self.workers)
        running: dict = {}
        self.stats.update(areas_total=len(areas))

        def active():
            return [a for a in areas if a.status == "berjalan"]

        def next_task():
            for a in active():
                if a.pending:
                    i = max(range(len(a.pending)), key=lambda j: a.pending[j][0])
                    return a, a.pending.pop(i)[1]
            return None

        def refill_areas():
            while len(active()) < max_active:
                nxt = next((a for a in areas if a.status == "menunggu"), None)
                if nxt is None:
                    return
                if mode == "sapu":  # hasil belajar kelurahan sebelumnya langsung dipakai
                    seeds.update(self._seed_priorities(conn))
                self._activate(conn, job, nxt, seeds)
                self._log(f"[{W.by_kode[nxt.kode].nama}] started - {len(nxt.pending)} queries queued, "
                          f"{len(nxt.known)} places already in DB")
                if not nxt.pending and nxt.running == 0:
                    self._close_area(conn, job, nxt, "selesai")

        with ThreadPoolExecutor(self.workers, thread_name_prefix="w") as pool:
            while True:
                if not self.stop_event.is_set():
                    refill_areas()
                    while len(running) < self.workers:
                        t = next_task()
                        if t is None:
                            break
                        area, kw = t
                        area.running += 1
                        fut = pool.submit(self._search_task, area.kode, kw, area.hint_kec, max_pages)
                        running[fut] = (area, kw)
                if not running:
                    break
                done, _ = wait(running, timeout=0.5, return_when=FIRST_COMPLETED)
                for fut in done:
                    area, kw = running.pop(fut)
                    area.running -= 1
                    self._handle_search_result(conn, job, area, kw, fut)
                    if area.status == "berjalan":
                        if mode == "sapu" and self._saturated(area):
                            self._close_area(conn, job, area, "jenuh")
                        elif not area.pending and area.running == 0:
                            self._close_area(conn, job, area, "selesai")
                self.stats.update(
                    areas_done=sum(a.status in ("jenuh", "selesai") for a in areas),
                    current=", ".join(W.by_kode[a.kode].nama for a in active()),
                    pending=sum(len(a.pending) for a in active()))
                self._progress()
        # sisa task di area aktif tetap 'menunggu' di DB -> bisa dilanjutkan
        for a in areas:
            if a.status == "berjalan":
                conn.execute("UPDATE job_areas SET queries = %s, ditemukan_di_area = %s "
                             "WHERE job_id = %s AND kode_kelurahan = %s",
                             (a.done, len(a.known), job["id"], a.kode))
        return not self.stop_event.is_set() and all(a.status in ("jenuh", "selesai") for a in areas)

    def _handle_search_result(self, conn, job, area: AreaState, kw: str, fut) -> None:
        W = wilayah.get()
        nama = W.by_kode[area.kode].nama
        try:
            places, pages = fut.result()
        except Stopped:
            area.pending.append((1e9, kw))  # belum dikerjakan; tetap 'menunggu' di DB
            return
        except Blocked:
            area.pending.append((1e9, kw))  # ulangi setelah jeda
            return
        except Exception as exc:  # noqa: BLE001
            conn.execute("UPDATE tasks SET status = 'gagal', pesan_error = %s, diperbarui_at = now() "
                         "WHERE job_id = %s AND kode_kelurahan = %s AND keyword = %s",
                         (str(exc)[:500], job["id"], area.kode, kw))
            self._log(f"[{nama}] {kw}: FAILED {exc}")
            return

        new_keys = db.upsert_places(conn, places)
        keys = list({p["place_key"] for p in places})
        db.add_sources(conn, job["id"], kw, area.kode, keys)
        in_area = {p["place_key"] for p in places if p["kode_kelurahan"] == area.kode}
        new_in_area = in_area - area.known
        area.known |= in_area
        area.done += 1
        area.recent.append(len(new_in_area))
        conn.execute("UPDATE tasks SET status = 'selesai', halaman = %s, jumlah_hasil = %s, jumlah_baru = %s, "
                     "di_area = %s, baru_di_area = %s, pesan_error = NULL, diperbarui_at = now() "
                     "WHERE job_id = %s AND kode_kelurahan = %s AND keyword = %s",
                     (pages, len(keys), len(new_keys), len(in_area), len(new_in_area),
                      job["id"], area.kode, kw))
        conn.execute("UPDATE job_areas SET queries = %s, ditemukan_di_area = %s "
                     "WHERE job_id = %s AND kode_kelurahan = %s",
                     (area.done, len(area.known), job["id"], area.kode))
        db.bump_job(conn, job["id"], len(keys), len(new_keys), pages)
        self.stats["found"] += len(keys)
        self.stats["new"] += len(new_keys)
        self.on_query({"code": area.kode, "village": nama, "keyword": kw, "pages": pages,
                       "found": len(keys), "new": len(new_keys), "in_village": len(in_area),
                       "new_in_village": len(new_in_area), "queries": area.done,
                       "village_total": len(area.known),
                       "points": [[p["longitude"], p["latitude"]]
                                  for p in {p["place_key"]: p for p in places}.values()
                                  if p["place_key"] in new_in_area and p.get("latitude") is not None]})

        if job["mode"] == "sapu":
            conn.execute("INSERT INTO kategori_sapu (kategori, sumber, dipakai, total_baru) "
                         "VALUES (%s, 'ditemukan', 1, %s) ON CONFLICT (kategori) DO UPDATE SET "
                         "dipakai = kategori_sapu.dipakai + 1, "
                         "total_baru = kategori_sapu.total_baru + EXCLUDED.total_baru",
                         (kw, len(new_in_area)))
            if area.status == "berjalan":  # task yang masih terbang saat area ditutup: jangan snowball
                self._snowball(conn, job, area, [p for p in places if p["place_key"] in in_area])

        self._log(f"[{nama}] {kw}: {pages} page(s), {len(keys)} places, +{len(new_keys)} new "
                  f"({len(in_area)} in village, +{len(new_in_area)} new here)")

    def _snowball(self, conn, job, area: AreaState, places: list[dict]) -> None:
        """Kategori yang muncul di kelurahan ini tapi belum dicari -> jadwalkan."""
        fresh = []
        for p in places:
            for kat in p.get("kategori") or []:
                k = kat.lower().strip()
                if not k:
                    continue
                area.cat_seen[k] = area.cat_seen.get(k, 0) + 1
                if k not in area.queried and len(area.queried) < self.rules["max_queries"] * 1.5:
                    area.queried.add(k)
                    fresh.append(k)
        if not fresh:
            return
        rows = [(area.kode, k, 5.0 + area.cat_seen[k]) for k in fresh]
        db.add_tasks(conn, job["id"], rows)
        area.pending.extend((pr, k) for _, k, pr in rows)

    # ---- mode detail ----------------------------------------------------------
    def _detail_task(self, key: str):
        p = self.client.detail(key, self.stop_event)
        if p is None:
            return None
        rec = self._parse_detail(p)
        if rec is None:
            return None
        W = wilayah.get()
        rec.update(W.resolve(rec.pop("_wil_seg"), rec["alamat"], rec.pop("_wil_kota")))
        rec["payload_detail"] = parser.compress(p)
        return rec

    def _run_detail(self, conn, job) -> bool:
        targets = db.places_for_detail(conn, (job["params"] or {}).get("filter", {}))
        self._log(f"[details] {len(targets)} places to fetch")
        return self._run_items(conn, job, targets, self._detail_task, self._save_detail, self.workers)

    def _save_detail(self, conn, key, rec) -> None:
        if rec is None:
            db.mark_detail_failed(conn, key)
            return
        for k in ("kode_kelurahan", "kelurahan", "kecamatan", "kota", "provinsi", "kode_kecamatan"):
            rec.pop(k, None)  # wilayah dari pencarian (dengan petunjuk kecamatan) lebih akurat
        db.update_detail(conn, rec)

    # ---- mode email -----------------------------------------------------------
    def _run_email(self, conn, job) -> bool:
        rows = db.places_for_email(conn, (job["params"] or {}).get("filter", {}))
        self._log(f"[email] {len(rows)} websites to crawl")
        sites = dict(rows)
        crawler = getattr(self.client, "crawler", None) or enrich.SiteCrawler()
        return self._run_items(conn, job, list(sites),
                               lambda key: crawler.crawl(sites[key], self.stop_event),
                               lambda c, key, found: db.update_contacts(c, key, found or {}),
                               workers=12, counts_requests=False)

    # ---- kerangka umum per-item (detail & email) ------------------------------
    def _run_items(self, conn, job, keys, work, save, workers: int, counts_requests: bool = True) -> bool:
        total = len(keys)
        done = ok = since = 0
        self.stats.update(items_total=total, items_done=0)
        queue = deque(keys)
        running = {}
        with ThreadPoolExecutor(workers, thread_name_prefix="i") as pool:
            while True:
                while not self.stop_event.is_set() and queue and len(running) < workers:
                    k = queue.popleft()
                    running[pool.submit(work, k)] = k
                if not running:
                    break
                finished, _ = wait(running, timeout=0.5, return_when=FIRST_COMPLETED)
                for fut in finished:
                    k = running.pop(fut)
                    try:
                        res = fut.result()
                    except (Stopped, Blocked):
                        queue.appendleft(k)
                        continue
                    except Exception as exc:  # noqa: BLE001
                        self._log(f"  {k}: failed {type(exc).__name__}: {exc}")
                        res = None
                    save(conn, k, res)
                    done += 1
                    since += 1
                    ok += bool(res)
                    if since >= 25 or done == total:
                        db.bump_job(conn, job["id"], since, 0, since if counts_requests else 0)
                        since = 0
                        self._log(f"  {done}/{total} processed, {ok} succeeded")
                self.stats.update(items_done=done, items_ok=ok)
                self._progress()
        if since:
            db.bump_job(conn, job["id"], since, 0, since if counts_requests else 0)
        return not self.stop_event.is_set() and done >= total
