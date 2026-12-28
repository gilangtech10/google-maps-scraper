"""Application state: database pool, cached aggregates, runner and exporter."""

import threading
import time

import psycopg
from psycopg import sql
from psycopg_pool import ConnectionPool

from . import demo, market, storage
from .core import db, embedded, wilayah
from .core.config import ENV_FILE, db_params, use_demo
from .exporter import Exporter
from .hub import Hub
from .lookup import Lookup
from .runner import Runner
from .settings import Settings

CACHE_SECONDS = 300


class TimedCache:
    """Expensive aggregates over the whole table; dropped whenever a job finishes."""

    def __init__(self):
        self._lock = threading.Lock()
        self._data: dict = {}
        self._building: dict = {}
        self._generation = 0

    def get(self, key, build):
        while True:
            with self._lock:
                hit = self._data.get(key)
                if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
                    return hit[1]
                event = self._building.get(key)
                if event is None:
                    self._building[key] = threading.Event()
                    generation = self._generation
                    break
            event.wait(30)  # someone else is already computing it: share their result
        try:
            value = build()
            with self._lock:
                if generation == self._generation:  # else the data changed while we were counting
                    self._data[key] = (time.monotonic(), value)
                if len(self._data) > 64:
                    self._data.pop(min(self._data, key=lambda k: self._data[k][0]))
            return value
        finally:
            with self._lock:
                self._building.pop(key).set()

    def clear(self) -> None:
        with self._lock:
            self._generation += 1
            self._data.clear()


def _configure(conn: psycopg.Connection) -> None:
    # the queries are analytic: JIT only adds compile time, and the default 4 MB
    # work_mem spills the category join to disk
    conn.execute("SET jit = off")
    conn.execute("SET work_mem = '64MB'")


class Busy(Exception):
    """Something is still running that must finish first."""


class Services:
    def __init__(self, settings: Settings | None = None, demo_mode: bool = False):
        self.settings = settings or Settings()
        self.hub = Hub()
        self.cache = TimedCache()
        self.runner = Runner(self.hub, self.settings.get("speed"), self.cache.clear)
        self.lookup = Lookup(self.runner)
        self.exporter = Exporter(self.hub)
        self.pool: ConnectionPool | None = None
        self.db_error: str | None = None
        self.phase = "starting"     # starting | ready | db_error
        self._connect_lock = threading.Lock()
        self._switch_lock = threading.Lock()
        self._set_mode(demo_mode)

    # ---- start-up -----------------------------------------------------------
    def connect(self) -> bool:
        """Create the database if needed, bring the schema up to date, open the pool."""
        with self._connect_lock:
            if self.phase == "ready":
                return True
            self._phase("starting")
            try:
                embedded.ensure()
                self._ensure_database()
                with db.connect() as conn:
                    db.ensure_schema(conn)
                    db.recover_running(conn)
                    if self.demo:
                        demo.prepare(conn)
                wilayah.get()
                self.pool = ConnectionPool(kwargs={**db_params(), "autocommit": True}, min_size=1, max_size=6,
                                           configure=_configure, open=True)
            except (psycopg.Error, OSError) as exc:
                self.db_error = str(exc).strip() or type(exc).__name__
                self._phase("db_error")
                return False
            self.db_error = None
            self._phase("ready")
            threading.Thread(target=self._warm_up, daemon=True).start()
            return True

    def _set_mode(self, demo_mode: bool) -> None:
        self.demo = demo_mode
        use_demo(demo_mode)
        self.runner.client_factory = demo.DemoClient if demo_mode else None

    def set_demo(self, on: bool) -> None:
        """Swap the whole app between the user's own database and the demo one."""
        with self._switch_lock:
            if on == self.demo:
                return
            if self.runner.busy or self.exporter.busy:
                raise Busy
            with self._connect_lock:
                self._phase("starting")
                pool, self.pool = self.pool, None
                if pool is not None:
                    pool.close()
                self._set_mode(on)
                self.runner.queue.clear()
                self.hub.reset_run()
                self.cache.clear()
            self.connect()

    def _warm_up(self) -> None:
        """Compute the slow aggregates (seconds on a million places) before a page asks for them."""
        try:
            self.region_rollup()
            self.total_places()
            self.area_groups(None, True)
            self.category_counts({"sembunyikan_tutup": True})
            self.overview()
            self.storage()
            top = self.category_counts({"sembunyikan_tutup": True})[:1]
            if top:
                self.market_areas(top[0][0], "")
                self.market_categories("")
        except Exception:  # noqa: BLE001 - only a head start; the real request reports its own errors
            pass

    def _phase(self, value: str) -> None:
        self.phase = value
        self.hub.publish("phase", {"phase": value})

    @staticmethod
    def _ensure_database() -> None:
        p = db_params()
        try:
            psycopg.connect(**p, connect_timeout=5).close()
        except psycopg.OperationalError:
            # missing database or a real problem? ask the server's own list
            with psycopg.connect(**{**p, "dbname": "postgres"}, autocommit=True, connect_timeout=5) as c:
                if c.execute("SELECT 1 FROM pg_database WHERE datname = %s", (p["dbname"],)).fetchone():
                    raise
                c.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(p["dbname"])))

    def database_info(self) -> dict:
        p = db_params()
        return {"host": p["host"], "port": p["port"], "name": p["dbname"], "user": p["user"],
                "env_file": None if embedded.in_use() else str(ENV_FILE)}

    def close(self) -> None:
        self.runner.stop()
        self.lookup.close()
        self.exporter.shutdown()
        self.runner.wait_idle(15)
        if self.pool is not None:
            self.pool.close()

    # ---- aggregates ---------------------------------------------------------
    def total_places(self) -> int:
        def build():
            with self.pool.connection() as conn:
                return db.total_places(conn)
        return self.cache.get("total", build)

    def storage(self) -> dict:
        def build():
            with self.pool.connection() as conn:
                return storage.measure(conn)
        return self.cache.get("storage", build)

    def village_stats(self) -> tuple[dict[str, int], set[str]]:
        """({village code: places stored}, {fully scanned village codes})."""
        def build():
            with self.pool.connection() as conn:
                counts = dict(conn.execute("SELECT kode_kelurahan, count(*) FROM places "
                                           "WHERE kode_kelurahan IS NOT NULL GROUP BY 1").fetchall())
                scanned = {r[0] for r in conn.execute(
                    "SELECT DISTINCT a.kode_kelurahan FROM job_areas a JOIN jobs j ON j.id = a.job_id "
                    "WHERE j.mode = 'sapu' AND a.status IN ('jenuh','selesai')")}
            return counts, scanned
        return self.cache.get("villages", build)

    def region_rollup(self) -> dict[str, tuple[int, int, int]]:
        """{region code: (villages, scanned villages, places)} for every level."""
        def build():
            counts, scanned = self.village_stats()
            out: dict[str, list[int]] = {}
            for code, area in wilayah.get().by_kode.items():
                if area.level != 3:
                    continue
                n, s = counts.get(code, 0), int(code in scanned)
                while code:
                    row = out.setdefault(code, [0, 0, 0])
                    row[0] += 1
                    row[1] += s
                    row[2] += n
                    code = code.rpartition(".")[0]
            return {k: tuple(v) for k, v in out.items()}
        return self.cache.get("rollup", build)

    def overview(self) -> dict:
        def build():
            with self.pool.connection() as conn:
                return db.overview(conn)
        return self.cache.get("overview", build)

    def market_areas(self, category: str, parent: str) -> list[dict]:
        def build():
            with self.pool.connection() as conn:
                return market.by_area(conn, category, parent, self.region_rollup())
        return self.cache.get(("market", category, parent), build)

    def market_categories(self, parent: str) -> list[dict]:
        def country():
            with self.pool.connection() as conn:
                return market.categories(conn, "")

        def build():
            with self.pool.connection() as conn:
                return market.by_category(conn, parent, self.region_rollup(), self.cache.get("market-country", country))
        return self.cache.get(("market", None, parent), build)

    def area_groups(self, job_id: int | None, hide_closed: bool) -> list[tuple]:
        def build():
            f = {"sembunyikan_tutup": hide_closed}
            if job_id:
                f["job_id"] = job_id
            with self.pool.connection() as conn:
                return db.area_groups(conn, f)
        return self.cache.get(("areas", job_id, hide_closed), build)

    def category_counts(self, f: dict) -> list[tuple[str, int]]:
        def build():
            with self.pool.connection() as conn:
                return db.category_counts(conn, f)
        return self.cache.get(("cats", tuple(sorted(f.items()))), build)
