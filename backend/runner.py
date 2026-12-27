"""Runs one job at a time on the engine and queues the rest."""

import threading

import psycopg

from .core import db
from .core.client import Throttle
from .core.config import SPEED_PROFILES
from .core.engine import Engine
from .hub import Hub
from .vocab import job_status

FOLLOWUP_NAMES = {"email": "Emails & socials", "detail": "Details"}


class Runner:
    def __init__(self, hub: Hub, speed: str, on_data_changed=lambda: None, engine_factory=Engine):
        self.hub = hub
        self.speed = speed
        self.throttle = Throttle(SPEED_PROFILES[speed])
        self.queue: list[int] = []
        self.on_data_changed = on_data_changed
        self._engine_factory = engine_factory
        self.client_factory = None      # demo mode puts its stand-in for Google here
        self._engine: Engine | None = None
        self._current: int | None = None
        self._stopping = False
        self._idle = threading.Event()
        self._idle.set()
        self._lock = threading.RLock()

    def state(self) -> dict:
        with self._lock:
            return {"job_id": self._current, "queue": list(self.queue), "stopping": self._stopping,
                    "speed": self.speed}

    @property
    def busy(self) -> bool:
        with self._lock:
            return self._current is not None

    def set_speed(self, name: str) -> None:
        with self._lock:
            self.speed = name
            self.throttle.set_rate(SPEED_PROFILES[name])
        self._announce()

    def run(self, job_id: int) -> str:
        with self._lock:
            if self._current == job_id or job_id in self.queue:
                return "queued" if job_id in self.queue else "running"
            if self._current is not None:
                self.queue.append(job_id)
                outcome = "queued"
            else:
                self._start(job_id)
                outcome = "running"
        self._announce()
        return outcome

    def _start(self, job_id: int) -> None:
        self.hub.reset_run()
        self.hub.publish("run_reset", {"job_id": job_id})
        # a new engine per job gives fresh HTTP sessions; the throttle is shared so
        # what it learned about rate limits carries over
        engine = self._engine_factory(
            SPEED_PROFILES[self.speed], throttle=self.throttle,
            on_log=lambda m: self.hub.publish("log", m),
            on_progress=self._on_progress,
            on_query=lambda d: self.hub.publish("query", d),
            on_area=lambda d: self.hub.publish("area", {**d, "job_id": job_id, "status": job_status(d["status"])}),
            on_finished=self._on_finished, client_factory=self.client_factory)
        self._engine, self._current, self._stopping = engine, job_id, False
        self._idle.clear()
        engine.start(job_id)

    def _on_progress(self, s: dict) -> None:
        self.hub.publish("progress", {k: v for k, v in s.items() if k not in ("t0", "req0", "status")})

    def stop(self) -> None:
        """Stop the running job. Queued jobs stay pending and can be resumed later."""
        with self._lock:
            self.queue.clear()
            if self._engine is not None and self._current is not None:
                self._stopping = True
                self._engine.stop()
        self._announce()

    def unqueue(self, job_id: int) -> None:
        with self._lock:
            if job_id in self.queue:
                self.queue.remove(job_id)
        self._announce()

    def wait_idle(self, timeout: float) -> bool:
        return self._idle.wait(timeout)

    def _on_finished(self, job_id: int, status: str) -> None:
        # called at the very end of the engine's own thread, so hand over to another one
        threading.Thread(target=self._advance, args=(job_id, status), daemon=True).start()

    def _advance(self, job_id: int, status: str) -> None:
        engine = self._engine
        if engine is not None and engine.thread is not None:
            engine.thread.join(10)
        followups: list[int] = []
        if status == "selesai":
            try:
                followups = self._create_followups(job_id)
            except Exception as exc:  # noqa: BLE001 - never leave the runner stuck
                self.hub.publish("log", f"[error] could not create follow-up jobs: {exc}")
        with self._lock:
            self._current, self._engine, self._stopping = None, None, False
            self.queue[:0] = followups
            next_job = self.queue.pop(0) if self.queue else None
            if next_job is not None:
                self._start(next_job)
            else:
                self._idle.set()
        self.on_data_changed()
        self.hub.publish("job_finished", {"job_id": job_id, "status": job_status(status)})
        self._announce()
        self._refresh_statistics()  # last: it takes seconds, and nobody should wait for it

    @staticmethod
    def _refresh_statistics() -> None:
        """Fresh planner statistics keep the Places queries fast after many inserts."""
        try:
            with db.connect() as conn:
                db.analyze(conn)
        except psycopg.Error:
            pass  # autovacuum gets to it eventually

    def _create_followups(self, job_id: int) -> list[int]:
        with db.connect() as conn:
            job = db.get_job(conn, job_id)
            if job is None:
                return []
            return [db.create_job(conn, f"{FOLLOWUP_NAMES[mode]}: {job['nama']}", mode,
                                  {"filter": {"job_id": job_id, "sembunyikan_tutup": False}})
                    for mode in (job["params"] or {}).get("lanjutan", [])]

    def _announce(self) -> None:
        self.hub.publish("runner", self.state())
