"""Fetches one place at a time, for someone who is looking at it right now."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor

from .core import engine
from .core.client import Blocked, Stopped

PATIENCE = 20       # seconds before giving up on Google


class LookupFailed(Exception):
    """The reason, ready to be shown."""


class Lookup:
    """Shares the scan's throttle, so looking around never adds up to more requests than the chosen speed."""

    def __init__(self, runner):
        self._runner = runner
        # sessions belong to a thread and need a warm-up request, so always use the same few threads
        self._google = ThreadPoolExecutor(2, thread_name_prefix="lookup")
        self._sites = ThreadPoolExecutor(2, thread_name_prefix="lookup-site")
        self._lock = threading.Lock()
        self._made_by = self._client = self._crawler = None

    def _current(self):
        """The client for the current mode: Google, or its stand-in in demo mode."""
        with self._lock:
            factory = self._runner.client_factory or engine.MapsClient
            if self._made_by is not factory:
                self._made_by, self._client = factory, factory(self._runner.throttle)
                self._crawler = engine.site_crawler(self._client)
            return self._client, self._crawler

    def detail(self, key: str) -> dict:
        pause = self._runner.throttle.pause_until - time.monotonic()
        if pause > 0:
            raise LookupFailed(f"Google asked for a break. Try again in {max(1, round(pause / 60))} min.")
        client, _ = self._current()
        stop = threading.Event()
        timer = threading.Timer(PATIENCE, stop.set)
        timer.start()
        try:
            found = self._google.submit(engine.fetch_detail, client, key, stop).result()
        except Blocked:
            raise LookupFailed("Google asked for a break. Try again in a minute.") from None
        except (Stopped, OSError):
            raise LookupFailed("Google did not answer in time. Check the internet connection and try again.") from None
        finally:
            timer.cancel()
        if found is None:
            raise LookupFailed("Google returned nothing for this place. Try again later.")
        return found

    def contacts(self, website: str) -> dict:
        _, crawler = self._current()
        return self._sites.submit(crawler.crawl, website).result() or {}

    def close(self) -> None:
        for pool in (self._google, self._sites):
            pool.shutdown(wait=False, cancel_futures=True)
