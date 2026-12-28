"""Scans that repeat by themselves while the app is open. A run missed while it was closed is made up for once."""

import logging
import threading
from datetime import datetime, time, timedelta

from .core import wilayah
from .scans import create_scan

CHECK_EVERY = 20    # seconds


def first_run(now: datetime, at: time) -> datetime:
    """The next time the clock shows `at`. All times here are this computer's local time."""
    run = datetime.combine(now.date(), at)
    return run if run > now else run + timedelta(days=1)


def next_run(planned: datetime, now: datetime, every: int, at: time) -> datetime:
    """Keeps the rhythm of the plan: runs that were missed are skipped, not piled up."""
    run = datetime.combine(planned.date(), at)
    while run <= now:
        run += timedelta(days=every)
    return run


class Scheduler:
    def __init__(self, services):
        self.services = services
        self._stop = threading.Event()
        self._lock = threading.Lock()

    def start(self) -> None:
        threading.Thread(target=self._loop, daemon=True, name="scheduler").start()

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        while not self._stop.wait(CHECK_EVERY if self.services.phase == "ready" else 1):
            try:
                self.run_due()
            except Exception:  # noqa: BLE001 - the database may be away for a moment; try again next time
                logging.exception("scheduled scans could not be checked")

    def run_due(self, now: datetime | None = None) -> list[int]:
        """Start every scan whose time has come. Returns the new job ids."""
        s = self.services
        pool = s.pool
        if s.phase != "ready" or pool is None or s.exporter.restoring:
            return []
        now = now or datetime.now()
        started = []
        with self._lock:
            with pool.connection() as conn:
                due = conn.execute("SELECT id FROM jadwal WHERE aktif AND berikutnya <= %s ORDER BY berikutnya, id",
                                   (now,)).fetchall()
            for (schedule,) in due:
                job = self._start(pool, schedule, now)
                if job is not None:
                    started.append(job)
        return started

    def run_now(self, schedule: int) -> int | None:
        """An extra run; the plan itself stays as it is."""
        with self._lock:
            return self._start(self.services.pool, schedule, None)

    def _start(self, pool, schedule: int, due_at: datetime | None) -> int | None:
        runner = self.services.runner
        with pool.connection() as conn, conn.transaction():
            row = conn.execute("SELECT nama, pemindaian, tiap_hari, jam, berikutnya, job_terakhir FROM jadwal "
                               "WHERE id = %s FOR UPDATE", (schedule,)).fetchone()
            if row is None:
                return None
            name, scan, every, at, planned, last = row
            if due_at is not None:
                conn.execute("UPDATE jadwal SET berikutnya = %s WHERE id = %s", (next_run(planned, due_at, every, at), schedule))
            state = runner.state()
            if last is not None and last in (state["job_id"], *state["queue"]):
                return None     # the previous run is still busy
            known = wilayah.get().by_kode       # official regions change now and then
            scan["villages"] = [c for c in scan["villages"] if c in known]
            if not scan["villages"]:
                conn.execute("UPDATE jadwal SET aktif = false WHERE id = %s", (schedule,))
                return None
            job = create_scan(conn, scan, schedule)
            conn.execute("UPDATE jadwal SET job_terakhir = %s WHERE id = %s", (job, schedule))
        outcome = runner.run(job)
        if due_at is not None:
            self.services.hub.publish("schedule", {"name": name, "outcome": outcome})
        return job
