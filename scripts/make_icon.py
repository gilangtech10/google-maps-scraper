"""Render frontend/public/favicon.svg into assets/icon.ico (needs Microsoft Edge)."""
import struct
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SIZES = [16, 24, 32, 48, 64, 128, 256]
svg = (ROOT / "frontend/public/favicon.svg").read_text(encoding="utf-8")
images = []
with sync_playwright() as p:
    page = p.chromium.launch(channel="msedge").new_page()
    for size in SIZES:
        page.set_viewport_size({"width": size, "height": size})
        page.set_content(f"<style>*{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{svg}")
        images.append(page.screenshot(omit_background=True))

offset = 6 + 16 * len(SIZES)
out = struct.pack("<HHH", 0, 1, len(SIZES))
for size, png in zip(SIZES, images, strict=True):
    out += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(png), offset)
    offset += len(png)
(ROOT / "assets/icon.ico").write_bytes(out + b"".join(images))
print("assets/icon.ico written")
