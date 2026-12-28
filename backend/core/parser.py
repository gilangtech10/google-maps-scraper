"""Payload tempat Google Maps -> dict kolom database.

Peta indeks diverifikasi langsung ke respons Google (hl=id, September 2026) dan
dicocokkan dengan gosom/google-maps-scraper. Semua akses lewat `at()` karena
Google memangkas payload sesuka hati - jangan pernah mengindeks langsung.
"""

import json
import re
import zlib

DATA_ID_RE = re.compile(r"^0x[0-9a-fA-F]+:0x[0-9a-fA-F]+$")
POSTCODE_RE = re.compile(r"\b(\d{5})\s*$")
URL_RE = re.compile(r"^https?://")

SOCIAL_DOMAINS = {
    "instagram": ("instagram.com",),
    "facebook": ("facebook.com", "fb.com", "fb.me"),
    "tiktok": ("tiktok.com",),
    "whatsapp": ("wa.me", "api.whatsapp.com", "wa.link", "whatsapp.com"),
}


def at(node, *path):
    """Baca node bersarang dengan aman; None kalau jalurnya tidak ada."""
    for idx in path:
        if isinstance(node, list) and -len(node) <= idx < len(node):
            node = node[idx]
        else:
            return None
    return node


def first_url(node, contains: tuple[str, ...] | None = None) -> str | None:
    """URL http pertama di dalam subtree (opsional: harus memuat salah satu teks)."""
    stack = [node]
    while stack:
        cur = stack.pop(0)
        if isinstance(cur, str) and URL_RE.match(cur):
            if contains is None or any(c in cur.lower() for c in contains):
                return cur
        elif isinstance(cur, list):
            stack[0:0] = cur
    return None


def social_kind(url: str | None) -> str | None:
    if not url:
        return None
    low = url.lower()
    for kind, domains in SOCIAL_DOMAINS.items():
        if any(d in low for d in domains):
            return kind
    return None


def compress(payload) -> bytes:
    return zlib.compress(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode(), 6)


def decompress(blob: bytes | None):
    return json.loads(zlib.decompress(blob)) if blob else None


def is_trimmed(p: list) -> bool:
    """Google kadang mengirim payload terpangkas ke sesi yang masih 'dingin':
    rating ada tapi jumlah ulasan hilang (ikut hilang: jam, harga)."""
    return at(p, 4, 7) is not None and at(p, 4, 8) is None


def _hours(p: list) -> dict | None:
    """Jam buka per hari. Hasil pencarian hanya membawa hari ini, jadi hanya
    disimpan kalau ketujuh hari lengkap (biasanya dari endpoint detail)."""
    days = at(p, 203, 0)
    if not isinstance(days, list) or len(days) < 7:
        return None
    out = {}
    for d in days:
        name = at(d, 0)
        ranges = at(d, 3)
        if not isinstance(name, str):
            continue
        texts = [at(r, 0) for r in ranges] if isinstance(ranges, list) else []
        out[name] = ", ".join(t for t in texts if isinstance(t, str)) or "Tutup"
    return out or None


def _attributes(p: list) -> dict | None:
    """Atribut per grup: {"Pembayaran": {"Kartu debit": true, ...}}."""
    groups = at(p, 100, 1)
    if not isinstance(groups, list):
        return None
    out = {}
    for g in groups:
        label = at(g, 1)
        items = at(g, 2)
        if not isinstance(label, str) or not isinstance(items, list):
            continue
        vals = {}
        for it in items:
            name = at(it, 1)
            flag = at(it, 2, 0)
            if isinstance(name, str):
                vals[name] = bool(flag)
        if vals:
            out[label] = vals
    return out or None


def _popular_times(p: list) -> dict | None:
    """Jam ramai: {hari(1=Senin..7=Minggu): {jam: persen}}."""
    days = at(p, 84, 0)
    if not isinstance(days, list):
        return None
    out = {}
    for d in days:
        day = at(d, 0)
        hours = at(d, 1)
        if isinstance(day, int) and isinstance(hours, list):
            out[str(day)] = {str(at(h, 0)): at(h, 1) for h in hours
                             if isinstance(at(h, 0), int) and isinstance(at(h, 1), int)}
    return out or None


def _status(p: list) -> str:
    # [23] == 1 terverifikasi pada 49/49 gerai 7-Eleven yang tutup (0/600 tempat buka).
    label = at(p, 88, 0)
    if isinstance(label, str) and label.isupper() and "TUTUP" in label:
        return "tutup_sementara" if "SEMENTARA" in label else "tutup_permanen"
    if at(p, 23) == 1:
        return "tutup_permanen"
    return "aktif"


def _description(p: list) -> str | None:
    for path in ((32, 1, 1), (32, 0, 1), (161, 1)):
        val = at(p, *path)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return None


def _phone(p: list) -> str | None:
    val = at(p, 178, 0, 0)
    return val.strip() if isinstance(val, str) and val.strip() else None


def parse_place(p: list) -> dict | None:
    """Field yang tersedia gratis dari hasil pencarian (juga ada di detail)."""
    if not isinstance(p, list):
        return None
    title = at(p, 11)
    raw_id = at(p, 10)
    if not isinstance(title, str) or not (isinstance(raw_id, str) and DATA_ID_RE.match(raw_id)):
        return None

    cats = at(p, 13)
    categories = [c for c in cats if isinstance(c, str)] if isinstance(cats, list) else []

    address = at(p, 39) if isinstance(at(p, 39), str) else at(p, 18)
    address = address.strip() if isinstance(address, str) else None
    postcode = None
    if address:
        m = POSTCODE_RE.search(address)
        postcode = m.group(1) if m else None

    website = at(p, 7, 0)
    website = website if isinstance(website, str) and URL_RE.match(website) else None

    rating = at(p, 4, 7)
    rating = float(rating) if isinstance(rating, (int, float)) and not isinstance(rating, bool) \
        and 0 < rating <= 5 else None
    reviews = at(p, 4, 8)
    reviews = reviews if isinstance(reviews, int) and not isinstance(reviews, bool) else None

    place_id = at(p, 78)
    cid = at(p, 181, 5) or at(p, 227, 0, 5)

    socials = {k: None for k in SOCIAL_DOMAINS}
    kind = social_kind(website)
    if kind:
        socials[kind] = website
    wa = first_url([at(p, 46), at(p, 75)], SOCIAL_DOMAINS["whatsapp"])
    if wa and not socials["whatsapp"]:
        socials["whatsapp"] = wa

    return {
        "place_key": raw_id,
        "place_id": place_id if isinstance(place_id, str) and place_id.startswith("ChIJ") else None,
        "cid": cid if isinstance(cid, str) and cid.isdigit() else None,
        "nama": title.strip(),
        "kategori_utama": categories[0] if categories else None,
        "kategori": categories,
        "alamat": address,
        "kode_pos": postcode,
        "latitude": at(p, 9, 2) if isinstance(at(p, 9, 2), float) else None,
        "longitude": at(p, 9, 3) if isinstance(at(p, 9, 3), float) else None,
        "telepon": _phone(p),
        "website": website,
        "rating": rating,
        "jumlah_ulasan": reviews,
        "status": _status(p),
        "belum_diklaim": bool(at(p, 49)),
        "deskripsi": _description(p),
        "atribut": _attributes(p),
        "jam_ramai": _popular_times(p),
        "jam_buka": _hours(p),
        "link_reservasi": first_url(at(p, 46)),
        "link_pesan": first_url(at(p, 75)),
        "instagram": socials["instagram"],
        "facebook": socials["facebook"],
        "tiktok": socials["tiktok"],
        "whatsapp": socials["whatsapp"],
        # bahan penentuan wilayah (lihat wilayah.resolve), bukan kolom
        "_wil_seg": at(p, 82, 0) if isinstance(at(p, 82, 0), str) else None,
        "_wil_kota": at(p, 166) if isinstance(at(p, 166), str) else None,
        "trimmed": is_trimmed(p),
    }


PHOTO_RE = re.compile(r"^https://lh\d+\.googleusercontent\.com/")
STREET_VIEW = "https://streetviewpixels-pa.googleapis.com/"
MAX_PHOTOS = 12


def _sized(url: str, w: int, h: int) -> str | None:
    """Tautan foto dengan ukuran lain; None bila bukan foto milik Google."""
    if PHOTO_RE.match(url):
        return f"{url.rpartition('=')[0] or url}=w{w}-h{h}-k-no"
    if url.startswith(STREET_VIEW):
        return re.sub(r"([?&]h=)\d+", rf"\g<1>{h}", re.sub(r"([?&]w=)\d+", rf"\g<1>{w}", url))
    return None


def _photo(url) -> dict | None:
    small = _sized(url, 480, 320) if isinstance(url, str) else None
    return small and {"small": small, "large": _sized(url, 1200, 900), "street": url.startswith(STREET_VIEW)}


def parse_photos(p) -> list[dict]:
    """Foto tempat, Street View terakhir. Tautannya bertanda tangan dan mati setelah beberapa waktu,
    jadi tidak disimpan sebagai kolom; yang segar datang bersama payload detail."""
    found = {}
    entries = [e for path in ((72, 0), (51, 0), (37, 0)) for e in at(p, *path) or []]
    entries += [at(album, 3, 0) for album in at(p, 171, 0) or []]
    for e in entries:
        photo = _photo(at(e, 6, 0))
        if photo:
            found.setdefault(at(e, 0) or photo["small"], photo)
    photos = sorted(found.values(), key=lambda f: f["street"])
    # satu Street View cukup
    return [f for i, f in enumerate(photos) if not f["street"] or i == 0 or not photos[i - 1]["street"]][:MAX_PHOTOS]


def parse_reviews(p) -> list[dict]:
    """Ulasan teratas (5-8) yang ikut di payload detail."""
    out = []
    for r in at(p, 175, 9, 0, 0) or []:
        stars, text, reply = at(r, 0, 2, 0, 0), at(r, 0, 2, 15, 0, 0), at(r, 0, 3, 14, 0, 0)
        if not isinstance(stars, int):
            continue
        name, when = at(r, 0, 1, 4, 5, 0), at(r, 0, 1, 2)
        photos = [_photo(at(f, 1, 6, 0)) for f in at(r, 0, 2, 2) or []]
        out.append({"name": name if isinstance(name, str) else None, "stars": stars,
                    "at": when // 1000 if isinstance(when, int) else None,      # mikrodetik -> milidetik
                    "text": text if isinstance(text, str) else None, "reply": reply if isinstance(reply, str) else None,
                    "photos": [f for f in photos if f][:4]})
    return out


def parse_detail(p: list) -> dict | None:
    """Field tambahan yang HANYA ada di endpoint detail (/maps/preview/place)."""
    base = parse_place(p)
    if base is None:
        return None
    price = at(p, 4, 2)
    dist = at(p, 175, 3)
    owner = at(p, 57, 1)
    topics = []
    for t in at(p, 153, 0) or []:
        name, count = at(t, 1), at(t, 3, 4)
        if isinstance(name, str) and isinstance(count, int):
            topics.append([name, count])
    owner_desc = at(p, 154, 0, 0)
    base.update({
        "harga": price.replace("\xa0", " ") if isinstance(price, str) else None,
        "sebaran_rating": dist if isinstance(dist, list) and len(dist) == 5
                          and all(isinstance(x, int) for x in dist) else None,
        "pemilik": owner.replace(" (Pemilik)", "").strip() if isinstance(owner, str) else None,
        "topik_ulasan": topics or None,
        "deskripsi_pemilik": owner_desc if isinstance(owner_desc, str) else None,
    })
    return base
