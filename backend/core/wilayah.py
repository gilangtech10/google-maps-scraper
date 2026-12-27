"""Data wilayah resmi (Kepmendagri 2025, 91.162 baris) dan penentu kelurahan.

Sumber utama wilayah sebuah tempat adalah payload Google sendiri:
  [82][0] = "Cideng, Kecamatan Gambir"            (kelurahan + kecamatan)
  [39]    = "..., Cideng, Kecamatan Gambir, Kota Jakarta Pusat, ... 10150"
  [166]   = "Kota Jakarta Pusat, Daerah Khusus Ibukota Jakarta"
Nama hasil selalu dicocokkan ke daftar resmi; nama kembar lintas kota tidak
pernah diterima tanpa kota yang cocok - lebih baik kosong daripada salah.
"""

import csv
import re
import threading
from dataclasses import dataclass

from .config import WILAYAH_CSV

ABBREV = {"kb": "kebon", "lb": "lebak", "kp": "kampung", "tj": "tanjung", "klp": "kelapa",
          "ps": "pasar", "pd": "pondok", "jkt": "jakarta", "kby": "kebayoran",
          "bar": "barat", "sel": "selatan", "tim": "timur", "ut": "utara", "sgt": "sungai",
          "cemp": "cempaka", "gn": "gunung", "rw": "rawa", "krg": "karang", "bj": "bojong"}
PREFIX_RE = re.compile(r"^(kelurahan|kel\.?|desa|ds\.?|kecamatan|kec\.?|distrik)\s+", re.I)
CITY_PREFIX_RE = re.compile(r"^(kota administrasi|kabupaten administrasi|kota adm\.?|kabupaten|kab\.?|kota)\s+", re.I)
RTRW_RE = re.compile(r"^(rt|rw)[\s.:/0-9]", re.I)


def norm(text: str | None) -> str:
    """'Kel. Ps. Baru' -> 'pasarbaru'. Dipakai sebagai kunci pencocokan."""
    if not text:
        return ""
    t = PREFIX_RE.sub("", text.strip())
    t = " ".join(ABBREV.get(w.rstrip(".").lower(), w) for w in t.replace(".", ". ").split())
    return re.sub(r"[^a-z0-9]", "", t.lower())


def city_type_core(name: str) -> tuple[str, str]:
    """'Kota Administrasi Jakarta Pusat' -> ('kota', 'jakartapusat')."""
    m = CITY_PREFIX_RE.match(name.strip())
    kind = "kab" if m and m.group(1).lower().startswith("kab") else "kota"
    core = CITY_PREFIX_RE.sub("", name.strip())
    return kind, norm(core)


def short_city(name: str) -> str:
    """Nama kota untuk teks query: 'Kota Administrasi Jakarta Pusat' -> 'Jakarta Pusat'."""
    for pref in ("Kota Administrasi ", "Kabupaten Administrasi "):
        if name.startswith(pref):
            return name[len(pref):]
    return name


@dataclass(frozen=True)
class Area:
    kode: str
    nama: str
    level: int      # 0 provinsi, 1 kota/kab, 2 kecamatan, 3 kelurahan/desa
    parent: str
    kota: str
    provinsi: str


class Wilayah:
    def __init__(self):
        self.by_kode: dict[str, Area] = {}
        self.children: dict[str, list[str]] = {}
        self.city_idx: dict[tuple[str, str], list[str]] = {}
        self.city_core_idx: dict[str, list[str]] = {}
        self.kec_idx: dict[tuple[str, str], str] = {}      # (kode_kota, norm) -> kode
        self.kec_name_idx: dict[str, list[str]] = {}       # norm -> [kode]
        self.kel_idx: dict[tuple[str, str], str] = {}      # (kode_kec, norm) -> kode
        self.kel_city_idx: dict[tuple[str, str], list[str]] = {}  # (kode_kota, norm) -> [kode]
        with WILAYAH_CSV.open(encoding="utf-8-sig") as fh:
            for row in csv.DictReader(fh):
                a = Area(row["kode"], row["nama"], int(row["level"]), row["parent"],
                         row["kota_kabupaten"], row["provinsi"])
                self.by_kode[a.kode] = a
                self.children.setdefault(a.parent, []).append(a.kode)
                key = norm(a.nama)
                if a.level == 1:
                    kind, core = city_type_core(a.nama)
                    self.city_idx.setdefault((kind, core), []).append(a.kode)
                    self.city_core_idx.setdefault(core, []).append(a.kode)
                elif a.level == 2:
                    self.kec_idx[(a.parent, key)] = a.kode
                    self.kec_name_idx.setdefault(key, []).append(a.kode)
                elif a.level == 3:
                    self.kel_idx[(a.parent, key)] = a.kode
                    kota = a.kode.rsplit(".", 2)[0]
                    self.kel_city_idx.setdefault((kota, key), []).append(a.kode)
        for kids in self.children.values():
            kids.sort(key=lambda k: self.by_kode[k].nama)

    # ---- navigasi untuk UI -------------------------------------------------
    def provinsi(self) -> list[Area]:
        return [self.by_kode[k] for k in self.children.get("", [])]

    def anak(self, kode: str) -> list[Area]:
        return [self.by_kode[k] for k in self.children.get(kode, [])]

    def kelurahan_di(self, kode: str) -> list[Area]:
        """Semua kelurahan/desa di bawah kode wilayah mana pun."""
        a = self.by_kode.get(kode)
        if a is None:
            return []
        if a.level == 3:
            return [a]
        out = []
        for child in self.anak(kode):
            out.extend(self.kelurahan_di(child.kode))
        return out

    def induk(self, kode: str) -> Area | None:
        a = self.by_kode.get(kode)
        return self.by_kode.get(a.parent) if a else None

    def query_suffix(self, kode_kel: str) -> str:
        """Teks lokasi untuk query: 'Cideng, Gambir, Jakarta Pusat'."""
        kel = self.by_kode[kode_kel]
        kec = self.by_kode[kel.parent]
        return f"{kel.nama}, {kec.nama}, {short_city(kel.kota)}"

    # ---- penentuan wilayah sebuah tempat ------------------------------------
    def _cities_in(self, text: str | None) -> list[str]:
        if not text:
            return []
        for seg in (s.strip() for s in text.split(",")):
            if CITY_PREFIX_RE.match(seg):
                kind, core = city_type_core(seg)
                hit = self.city_idx.get((kind, core)) or self.city_core_idx.get(core)
                if hit:
                    return hit
        return []

    def resolve(self, seg82: str | None, alamat: str | None, kota166: str | None,
                hint_kec: str | None = None) -> dict:
        """Kembalikan kode & nama kelurahan/kecamatan/kota/provinsi yang dikenali."""
        kel_name = kec_name = None
        if seg82:
            parts = [s.strip() for s in seg82.split(",") if s.strip()]
            for i, s in enumerate(parts):
                if re.match(r"^(kecamatan|kec\.?)\s", s, re.I):
                    kec_name = s
                    if i > 0:
                        kel_name = parts[i - 1]
            if kec_name is None and len(parts) == 2:
                kel_name, kec_name = parts
        segs = [s.strip() for s in (alamat or "").split(",") if s.strip()]
        if kec_name is None:
            for i, s in enumerate(segs):
                if re.match(r"^(kecamatan|kec\.?)\s", s, re.I):
                    kec_name = s
                    if i > 0 and not RTRW_RE.match(segs[i - 1]):
                        kel_name = kel_name or segs[i - 1]
                    break

        cities = self._cities_in(kota166) or self._cities_in(alamat)
        kec_kode = None
        if kec_name:
            key = norm(kec_name)
            for c in cities:
                kec_kode = self.kec_idx.get((c, key))
                if kec_kode:
                    break
            if kec_kode is None:
                cands = self.kec_name_idx.get(key, [])
                if hint_kec in cands:
                    kec_kode = hint_kec
                elif len(cands) == 1 and not cities:
                    kec_kode = cands[0]

        kel_kode = None
        if kec_kode:
            names = [kel_name] if kel_name else []
            names += segs  # cadangan: nama kelurahan kadang ada di segmen lain
            for n in names:
                if n and not RTRW_RE.match(n):
                    kel_kode = self.kel_idx.get((kec_kode, norm(n)))
                    if kel_kode:
                        break

        # Google kadang menulis kecamatan tidak resmi ("Bangka, Kemang"), hanya
        # "Jakarta", atau kecamatan yang keliru. Nama kelurahan yang UNIK di kota
        # itu tetap aman dipakai; kecamatannya diturunkan dari data resmi.
        if kel_kode is None and len(cities) == 1:
            for n in ([kel_name] if kel_name else []) + segs:
                if n and not RTRW_RE.match(n):
                    cands = self.kel_city_idx.get((cities[0], norm(n)), [])
                    if len(cands) == 1:
                        kel_kode = cands[0]
                        kec_kode = self.by_kode[kel_kode].parent
                        break

        out = {"kode_kelurahan": kel_kode, "kode_kecamatan": kec_kode,
               "kelurahan": None, "kecamatan": None, "kota": None, "provinsi": None}
        base = self.by_kode.get(kel_kode or kec_kode or "")
        if base:
            out["kota"], out["provinsi"] = base.kota, base.provinsi
            out["kecamatan"] = self.by_kode[kec_kode].nama
            if kel_kode:
                out["kelurahan"] = base.nama
        elif cities and len(cities) == 1:
            c = self.by_kode[cities[0]]
            out["kota"], out["provinsi"] = c.nama, c.provinsi
        return out


_instance: Wilayah | None = None
_lock = threading.Lock()


def get() -> Wilayah:
    global _instance
    with _lock:
        if _instance is None:
            _instance = Wilayah()
        return _instance
