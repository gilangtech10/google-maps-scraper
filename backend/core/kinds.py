"""Mengelompokkan ±2.700 kategori Google ke beberapa jenis, untuk warna dan ikon di peta.

Nomornya dipakai juga di frontend/src/lib/kinds.ts - ubah keduanya bersamaan.
"""

import re
from functools import lru_cache

OTHER, FOOD, SHOP, SERVICE, HEALTH, STAY, PUBLIC, OFFICE = range(8)

# Aturan pertama yang cocok menang, jadi yang khusus ditulis lebih dulu.
_RULES = [
    (OFFICE, r"^(pemasok|distributor|produsen|grosir|eksportir|importir|pengekspor|pabrik|konsultan|perusahaan"
             r"|kantor (perusahaan|pengacara)|agen (asuransi|properti))"),
    (HEALTH, r"dokter|klinik|rumah sakit|apotek|puskesmas|kesehatan|medis|terapis|bidan|psikolog|laboratorium|obat"
             r"|herbal|optik|salon|spa\b|pijat|kecantikan|cukur|pangkas|barber|kuku|perias|fitness|kebugaran|gym"
             r"|perawatan kulit|yoga"),
    (SHOP, r"^(toko|butik|minimarket|supermarket|toserba|swalayan|pasar\b|kios|dealer|pusat perbelanjaan|mal\b"
           r"|department store)"),
    (FOOD, r"restoran|rumah makan|warung|kafe|\bkopi|kedai|makan|bakso|\bmie\b|sate\b|seafood|roti|kue\b|bar\b"
           r"|pujasera|jajanan|katering|dapur|bistro|pizza|es krim|jus\b|minuman|martabak|klub malam"),
    (STAY, r"hotel|hostel|motel|penginapan|guest ?house|rumah wisata|pondok|\bkos\b|vila|homestay|akomodasi"
           r"|bed & breakfast|resor|losmen"),
    (PUBLIC, r"masjid|musala|gereja|vihara|pura\b|kuil|klenteng|ibadah|religius|keagamaan|agama|sekolah|taman"
             r"|universitas|perguruan|pendidikan|kursus|les privat|belajar|pelatihan|pemerintah|kelurahan|kecamatan"
             r"|museum|pemakaman|balai|perhentian|stasiun(?! pengisian)|halte|terminal|kantor pos|polisi|perpustakaan"
             r"|(tujuan|objek|tempat) wisata|bersejarah|jembatan|toilet|kamar mandi umum|olahraga|lapangan|organisasi"
             r"|yayasan|lembaga"),
    (SERVICE, r"bengkel|laundry|binatu|servis|service|reparasi|jasa|layanan|cuci|pencucian|penjahit|jahit|tukang"
              r"|percetakan|cetak|printer|fotokopi|studio|foto|sewa|persewaan|penyewaan|\batm\b|\bbank\b|spbu|pom bensin"
              r"|pengisian|parkir|biro|perjalanan|tour|kurir|warnet|salin|notaris|organizer|perancang|desainer|kontraktor"
              r"|gadai"),
    (SHOP, r"toko|penjual|pedagang|agen gas"),
    (OFFICE, r"kantor|konsultan|perusahaan|firma|hukum|pengacara|akuntan|arsitek|pemasok|distributor|produsen|grosir"
             r"|agen|gudang|koperasi|bisnis|asosiasi|pengembang|industri"),
]
_RULES = [(kind, re.compile(pattern)) for kind, pattern in _RULES]


@lru_cache(maxsize=8192)
def kind_of(category: str | None) -> int:
    text = (category or "").lower()
    return next((kind for kind, rule in _RULES if rule.search(text)), OTHER) if text else OTHER
