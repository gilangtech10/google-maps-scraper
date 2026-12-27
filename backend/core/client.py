"""Lapisan HTTP ke Google Maps: tanpa browser, TLS Chrome via Scrapling.

- Satu sesi cookie per thread, "dipanaskan" dulu (tanpa itu Google memangkas
  jumlah ulasan/jam/harga dari respons).
- Throttle global (token bucket) + rem otomatis: begitu ada tanda limit
  (HTTP 429, halaman /sorry/, captcha), laju dipotong setengah dan semua worker
  jeda bertahap; laju naik lagi pelan-pelan setelah beruntun sukses.
"""

import json
import logging
import random
import re
import threading
import time
from urllib.parse import quote

from scrapling.fetchers import FetcherSession

from . import parser
from .config import GL, HL, PER_PAGE

# Kegagalan request ditangani sendiri (retry/rem otomatis); log bawaan Scrapling
# hanya membanjiri konsol, terutama saat crawl website UMKM yang sering mati.
logging.getLogger("scrapling").setLevel(logging.CRITICAL)

MAPS = "https://www.google.com"
CONSENT_COOKIES = {"SOCS": "CAISEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg", "CONSENT": "PENDING+987"}
PREVIEW_LINK_RE = re.compile(r'<link href="(/maps/preview/place[^"]+)"')

# pb pencarian: viewport, paging (!7i per halaman, !8i offset), lalu selektor
# detail supaya tiap hasil membawa payload tempat lengkap.
SEARCH_PB = (
    "!4m12!1m3!1d{diameter}!2d{lng}!3d{lat}"
    "!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1"
    "!7i{per_page}!8i{offset}!10b1"
    "!12m6!1m1!18b1!2m1!20e3!6m1!114b1"
    "!17m1!3e1"
    "!20m57!2m2!1i203!2i100!3m2!2i4!5b1"
    "!6m6!1m2!1i86!2i86!1m2!1i408!2i240"
    "!7m33!1m3!1e1!2b0!3e3!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3"
    "!1m3!1e8!2b0!3e3!1m3!1e10!2b0!3e3!1m3!1e10!2b1!3e2"
    "!1m3!1e10!2b0!3e4!1m3!1e9!2b1!3e2!2b1!9b0"
    "!15m8!1m7!1m2!1m1!1e2!2m2!1i195!2i195!3i20"
)
# pb detail, diambil dari link preview milik Maps web. Memanggilnya langsung
# menghemat 1 request per tempat dibanding membuka halaman HTML dulu.
# Token sesi (!14m3...) dipertahankan: 20/20 lengkap vs 19/20 tanpa token.
DETAIL_PB = (
    "!1m14!1s{data_id}!3m12!1m3!1d63461.37183175498!2d106.81712639999999!3d-6.2193664"
    "!2m3!1f0.0!2f0.0!3f0.0!3m2!1i1024!2i768!4f13.1!12m4!2m3!1i360!2i120!4i8"
    "!13m57!2m2!1i203!2i100!3m2!2i4!5b1!6m6!1m2!1i86!2i86!1m2!1i408!2i240"
    "!7m33!1m3!1e1!2b0!3e3!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e8!2b0!3e3"
    "!1m3!1e10!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e4!1m3!1e9!2b1!3e2!2b1!9b0"
    "!15m8!1m7!1m2!1m1!1e2!2m2!1i195!2i195!3i20!14m3!1sS7G3aoblI_WI4-EPkMewoAs!7e81!15i10112"
    "!15m108!1m26!13m9!2b1!3b1!4b1!6i1!8b1!9b1!14b1!20b1!25b1!18m15!3b1!4b1!5b1!6b1!13b1"
    "!14b1!17b1!21b1!22b1!30b1!32b1!33m1!1b1!34b1!36e2!10m1!8e3!11m1!3e1!17b1!20m2!1e3!1e6"
    "!24b1!25b1!26b1!27b1!29b1!30m1!2b1!36b1!37b1!39m3!2m2!2i1!3i1!43b1!52b1!54m1!1b1!55b1"
    "!56m1!1b1!61m2!1m1!1e1!65m5!3m4!1m3!1m2!1i224!2i298!72m22!1m8!2b1!5b1!7b1!12m4!1b1"
    "!2b1!4m1!1e1!4b1!8m10!1m6!4m1!1e1!4m1!1e3!4m1!1e4"
    "!3sother_user_google_review_posts__and__hotel_and_vr_partner_review_posts!6m1!1e1!9b1"
    "!89b1!90m2!1m1!1e2!98m3!1b1!2b1!3b1!103b1!113b1!114m3!1b1!2m1!1b1!117b1!122m1!1b1"
    "!126b1!127b1!128m1!1b1!21m0!22m1!1e81!30m8!3b1!6m2!1b1!2b1!7m2!1e3!2b1!9b1!34m5!7b1"
    "!10b1!14b1!15m1!1b0!37i796"
)
EARTH = {"diameter": 25_000_000.0, "lat": 0.0, "lng": 0.0}


class Blocked(Exception):
    """Google menandai lalu lintas kita (429 / captcha). Task harus diulang."""


class Stopped(Exception):
    """Pekerjaan dihentikan pengguna saat menunggu giliran request."""


class Throttle:
    """Token bucket global dengan rem otomatis."""

    def __init__(self, rate: float):
        self.max_rate = rate
        self.rate = rate
        self._next = 0.0
        self._lock = threading.Lock()
        self.pause_until = 0.0
        self.strikes = 0
        self._streak = 0
        self.generation = 0     # naik setiap kena limit -> semua sesi dibuat ulang
        self.requests = 0
        self.on_event = None    # callback(str) untuk log

    def set_rate(self, rate: float) -> None:
        with self._lock:
            self.max_rate = rate
            self.rate = min(self.rate, rate) if self.strikes else rate

    def acquire(self, stop: threading.Event | None = None) -> None:
        while True:
            if stop is not None and stop.is_set():
                raise Stopped()
            now = time.monotonic()
            with self._lock:
                paused = now < self.pause_until
                if paused:
                    wait = min(1.0, self.pause_until - now)
                else:
                    slot = max(now, self._next)
                    self._next = slot + 1.0 / self.rate
                    wait = slot - now
                    self.requests += 1
            if not paused:
                if wait > 0:
                    time.sleep(wait)
                return
            time.sleep(wait)

    def success(self) -> None:
        with self._lock:
            self._streak += 1
            if self._streak >= 100 and self.rate < self.max_rate:
                self.rate = min(self.max_rate, self.rate * 1.25)
                self._streak = 0
                self._emit(f"[rate] increased to {self.rate:.1f} req/s".replace(".", ","))
            if self._streak >= 500:
                self.strikes = 0

    def blocked(self, reason: str) -> None:
        with self._lock:
            now = time.monotonic()
            if now < self.pause_until:
                return  # sudah dalam jeda karena worker lain
            self.strikes += 1
            self._streak = 0
            self.rate = max(0.5, self.rate / 2)
            pause = min(600, 30 * 2 ** (self.strikes - 1))
            self.pause_until = now + pause
            self.generation += 1
            self._emit(f"[limit] {reason} -> pausing {pause}s, rate lowered to "
                       f"{self.rate:.1f}".replace(".", ",") + " req/s")

    def _emit(self, msg: str) -> None:
        if self.on_event:
            try:
                self.on_event(msg)
            except Exception:  # noqa: BLE001
                pass


class MapsClient:
    def __init__(self, throttle: Throttle, proxy: str | None = None):
        self.throttle = throttle
        self.proxy = proxy
        self._local = threading.local()

    # ---- sesi ---------------------------------------------------------------
    def _session(self):
        loc = self._local
        if getattr(loc, "gen", None) != self.throttle.generation or not hasattr(loc, "client"):
            self._close_local()
            mgr = FetcherSession(impersonate="chrome", stealthy_headers=True, timeout=30,
                                 retries=1, retry_delay=1, proxy=self.proxy)
            loc.mgr = mgr
            loc.client = mgr.__enter__()
            loc.gen = self.throttle.generation
            try:  # warm-up: mencetak cookie NID; tanpa ini data dipangkas
                loc.client.get(f"{MAPS}/maps?hl={HL}", cookies=CONSENT_COOKIES)
            except Exception:  # noqa: BLE001
                pass
        return loc.client

    def _close_local(self):
        mgr = getattr(self._local, "mgr", None)
        if mgr is not None:
            try:
                mgr.__exit__(None, None, None)
            except Exception:  # noqa: BLE001
                pass
        for attr in ("mgr", "client", "gen"):
            if hasattr(self._local, attr):
                delattr(self._local, attr)

    def _get(self, url: str, stop: threading.Event | None) -> str:
        self.throttle.acquire(stop)
        try:
            resp = self._session().get(url, cookies=CONSENT_COOKIES)
        except Exception as exc:  # noqa: BLE001
            raise OSError(f"{type(exc).__name__}: {exc}") from exc
        status = getattr(resp, "status", 0)
        body = getattr(resp, "body", b"")
        text = body.decode("utf-8", errors="replace") if isinstance(body, bytes) else str(resp)
        if status == 429 or "/sorry/" in text[:5000] or "unusual traffic" in text[:5000]:
            self.throttle.blocked(f"HTTP {status}")
            raise Blocked(f"HTTP {status}")
        if status != 200:
            raise OSError(f"HTTP {status}")
        self.throttle.success()
        return text

    # ---- endpoint -----------------------------------------------------------
    @staticmethod
    def _json(text: str):
        s = text.lstrip()
        if s.startswith(")]}'"):
            s = s.split("\n", 1)[1] if "\n" in s[:20] else s[4:]
        try:
            return json.loads(s)
        except json.JSONDecodeError:
            try:
                return json.JSONDecoder().raw_decode(s)[0]
            except json.JSONDecodeError:
                return None

    def _search_once(self, query: str, offset: int, stop) -> list:
        pb = SEARCH_PB.format(per_page=PER_PAGE, offset=offset, **EARTH)
        url = (f"{MAPS}/search?tbm=map&authuser=0&hl={HL}&gl={GL}"
               f"&q={quote(query)}&pb={quote(pb, safe='!')}")
        d = self._json(self._get(url, stop))
        if isinstance(d, dict) and isinstance(d.get("d"), str):
            d = self._json(d["d"])
        entries = parser.at(d, 0, 1)
        if not isinstance(entries, list):
            return []
        return [e[14] for e in entries if isinstance(e, list) and len(e) > 14 and isinstance(e[14], list)]

    def search(self, query: str, offset: int = 0, stop=None, tries: int = 3) -> list:
        """Satu halaman hasil pencarian -> list payload tempat.

        Payload terpangkas diambil ulang (maks 2x) dan versi terlengkap disimpan.
        """
        last = None
        for attempt in range(tries):
            try:
                payloads = self._search_once(query, offset, stop)
                break
            except (Blocked, Stopped):
                raise
            except OSError as exc:
                last = exc
                time.sleep(1.5 * (attempt + 1) + random.random())
        else:
            raise OSError(f"gagal setelah {tries} percobaan: {last}")

        for _ in range(2):
            if not any(parser.is_trimmed(p) for p in payloads):
                break
            time.sleep(0.4)
            try:
                again = {parser.at(p, 10): p for p in self._search_once(query, offset, stop)}
            except OSError:
                break
            payloads = [again.get(parser.at(p, 10), p) if parser.is_trimmed(p) else p
                        for p in payloads]
        return payloads

    def detail(self, data_id: str, stop=None, tries: int = 3) -> list | None:
        """Payload detail sebuah tempat (jam seminggu, harga, sebaran rating...)."""
        pb = DETAIL_PB.format(data_id=data_id)
        url = f"{MAPS}/maps/preview/place?authuser=0&hl={HL}&gl={GL.lower()}&pb={quote(pb, safe='!:')}"
        best = None
        for attempt in range(tries):
            try:
                d = self._json(self._get(url, stop))
            except (Blocked, Stopped):
                raise
            except OSError:
                time.sleep(1.5 * (attempt + 1))
                continue
            p = self._find_place(d, data_id)
            if p is not None:
                best = p
                if not parser.is_trimmed(p):
                    return p
            time.sleep(0.4)
        return best

    @staticmethod
    def _find_place(node, data_id: str, depth: int = 0):
        if not isinstance(node, list) or depth > 6:
            return None
        if len(node) > 150 and parser.at(node, 10) == data_id:
            return node
        for child in node:
            hit = MapsClient._find_place(child, data_id, depth + 1)
            if hit is not None:
                return hit
        return None
