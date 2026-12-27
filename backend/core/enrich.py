"""Crawl website bisnis untuk email dan akun media sosial.

Situs bisnis bukan milik Google, jadi tidak lewat throttle Google; tiap
thread punya sesi sendiri dengan timeout pendek (situs UMKM sering lambat).
"""

import html as html_mod
import re
import threading
from urllib.parse import urljoin, urlparse

from scrapling.fetchers import FetcherSession

from .client import Stopped
from .parser import SOCIAL_DOMAINS, social_kind

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
JUNK_EMAIL_RE = re.compile(r"^(no-?reply|noreply|example|email|user|nama|name)@", re.I)
HEX_LOCAL_RE = re.compile(r"^[0-9a-f]{16,}@", re.I)
BAD_EMAIL_DOMAIN = ("sentry", "wixpress", "example.", "godaddy", "cloudflare", "domain.com",
                    "email.com", "yourdomain", "test.com", "sentry.io", "mysite.com")
BAD_EMAIL_TLD = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".webm", ".css", ".js")
HREF_RE = re.compile(r'href\s*=\s*["\']([^"\'#]{1,300})["\']', re.I)
CONTACT_PATH_RE = re.compile(r"(contact|kontak|hubungi|about|tentang)", re.I)
SHARE_RE = re.compile(r"(sharer|/share|intent/|/dialog/|/plugins/|/tr\?|/reel/|/explore/)", re.I)
# Situs yang bukan website bisnis sendiri - tidak di-crawl.
SKIP_HOSTS = ("instagram.", "facebook.", "fb.com", "tiktok.", "youtube.", "twitter.", "x.com",
              "wa.me", "whatsapp.", "gofood", "grab.", "shopee.", "tokopedia", "bukalapak",
              "maps.app.goo.gl", "goo.gl", "play.google", "apps.apple", "linkedin.", "t.me",
              "blibli", "lazada", "traveloka", "tiket.com", "agoda", "booking.com", "reddoorz",
              "mbizmarket", "halodoc", "alodokter", "k24klik", "pegipegi", "olx.", "rumah123",
              "99.co", "mamikos", "oyorooms", "airbnb", "zomato", "tripadvisor", "google.com")
# Halaman profil di platform (linktree dsb.) tetap di-crawl untuk tautan sosmed,
# tapi email berdomain platform itu sendiri dibuang - itu email platformnya.
PLATFORM_DOMAINS = ("linktr.ee", "linktree", "lynk.id", "beacons.ai", "taplink", "carrd.co",
                    "bio.link", "msha.ke", "heylink", "s.id", "wixsite", "business.site")


def extract_emails(text: str) -> list[str]:
    found = []
    for m in EMAIL_RE.finditer(html_mod.unescape(text)):
        e = m.group(0).strip(".").lower()
        if len(e) > 64 or JUNK_EMAIL_RE.match(e) or HEX_LOCAL_RE.match(e):
            continue
        domain = e.split("@", 1)[1]
        if domain.endswith(BAD_EMAIL_TLD) or any(b in domain for b in BAD_EMAIL_DOMAIN):
            continue
        if e not in found:
            found.append(e)
    return found


def extract_socials(text: str) -> dict:
    out = {}
    for m in HREF_RE.finditer(text):
        url = html_mod.unescape(m.group(1)).strip()
        if not url.lower().startswith("http") or SHARE_RE.search(url):
            continue
        kind = social_kind(url)
        if kind and kind not in out:
            out[kind] = url.split("?")[0] if kind != "whatsapp" else url
    return out


class SiteCrawler:
    def __init__(self, proxy: str | None = None):
        self.proxy = proxy
        self._local = threading.local()

    def _client(self):
        if not hasattr(self._local, "client"):
            mgr = FetcherSession(impersonate="chrome", stealthy_headers=True, timeout=15,
                                 retries=0, proxy=self.proxy)
            self._local.mgr = mgr
            self._local.client = mgr.__enter__()
        return self._local.client

    def _fetch(self, url: str) -> str | None:
        try:
            resp = self._client().get(url, timeout=15)
        except Exception:  # noqa: BLE001
            return None
        if getattr(resp, "status", 0) != 200:
            return None
        body = getattr(resp, "body", b"")
        text = body.decode("utf-8", errors="replace") if isinstance(body, bytes) else str(resp)
        return text[:2_000_000]

    def crawl(self, url: str, stop: threading.Event | None = None) -> dict:
        """Beranda + maks 2 halaman kontak/tentang di domain yang sama."""
        if stop is not None and stop.is_set():
            raise Stopped()
        if not url or not url.startswith("http") or any(h in url.lower() for h in SKIP_HOSTS):
            return {}
        page = self._fetch(url)
        if not page:
            return {}
        emails = extract_emails(page)
        socials = extract_socials(page)
        if not emails:
            host = urlparse(url).netloc.lower().removeprefix("www.")
            seen = []
            for m in HREF_RE.finditer(page):
                link = urljoin(url, html_mod.unescape(m.group(1)))
                if CONTACT_PATH_RE.search(link) and host in urlparse(link).netloc.lower() \
                        and link not in seen and link.rstrip("/") != url.rstrip("/"):
                    seen.append(link)
                if len(seen) >= 2:
                    break
            for link in seen:
                if stop is not None and stop.is_set():
                    break
                sub = self._fetch(link)
                if sub:
                    emails += [e for e in extract_emails(sub) if e not in emails]
                    for k, v in extract_socials(sub).items():
                        socials.setdefault(k, v)
        host = urlparse(url).netloc.lower()
        if any(p in host for p in PLATFORM_DOMAINS):
            emails = [e for e in emails if not any(p in e.split("@", 1)[1] for p in PLATFORM_DOMAINS)]
        out = {k: socials.get(k) for k in SOCIAL_DOMAINS}
        out["email"] = "; ".join(emails[:5]) or None
        return {k: v for k, v in out.items() if v}
