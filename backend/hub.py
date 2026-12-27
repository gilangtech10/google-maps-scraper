"""Thread-safe event bus between the scraping engine and connected windows."""

import asyncio
import threading
from collections import deque

QUEUE_SIZE = 2000


class Hub:
    def __init__(self):
        self._lock = threading.Lock()
        self._subs: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = []
        self.logs: deque[str] = deque(maxlen=500)
        self.queries: deque[dict] = deque(maxlen=160)
        self.progress: dict | None = None

    def subscribe(self) -> asyncio.Queue:
        """Call from a coroutine; pair with unsubscribe()."""
        q: asyncio.Queue = asyncio.Queue(QUEUE_SIZE)
        with self._lock:
            self._subs.append((asyncio.get_running_loop(), q))
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        with self._lock:
            self._subs = [s for s in self._subs if s[1] is not q]

    def publish(self, kind: str, data) -> None:
        with self._lock:
            if kind == "log":
                self.logs.append(data)
            elif kind == "query":
                self.queries.append(data)
            elif kind == "progress":
                self.progress = data
            subs = list(self._subs)
        for loop, q in subs:
            try:
                loop.call_soon_threadsafe(self._offer, q, {"type": kind, "data": data})
            except RuntimeError:
                pass  # the loop closed while the app was shutting down

    @staticmethod
    def _offer(q: asyncio.Queue, msg: dict) -> None:
        if q.full():
            q.get_nowait()  # a stalled window loses its oldest event, never blocks the engine
        q.put_nowait(msg)

    def reset_run(self) -> None:
        with self._lock:
            self.logs.clear()
            self.queries.clear()
            self.progress = None

    def snapshot(self) -> dict:
        with self._lock:
            return {"logs": list(self.logs), "queries": list(self.queries), "progress": self.progress}
