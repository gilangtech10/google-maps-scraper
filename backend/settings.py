"""User preferences in %APPDATA%. The local port changes on every launch, so the
browser's own storage would not survive a restart."""

import json
import os
import threading
from pathlib import Path

from .core.config import DEFAULT_SPEED

DEFAULTS = {"theme": "system", "palette": "survey", "speed": DEFAULT_SPEED, "depth": "Normal", "find_emails": True,
            "fetch_details": False, "street_map": True, "table": None, "views": [],
            "message": "Halo {name}, saya menemukan usaha Anda di Google Maps. Boleh saya bertanya sebentar?"}


def default_path() -> Path:
    base = os.environ.get("GMS_CONFIG_DIR") or Path(os.environ.get("APPDATA", Path.home())) / "GoogleMapsScraper"
    return Path(base) / "settings.json"


class Settings:
    def __init__(self, path: Path | None = None):
        self.path = path or default_path()
        self._lock = threading.Lock()
        self._data = dict(DEFAULTS)
        try:
            saved = json.loads(self.path.read_text(encoding="utf-8"))
            self._data.update({k: v for k, v in saved.items() if k in DEFAULTS})
        except (OSError, ValueError, AttributeError):
            pass  # first launch, or an unreadable file: start from the defaults

    def all(self) -> dict:
        with self._lock:
            return dict(self._data)

    def get(self, key: str):
        return self.all()[key]

    def update(self, changes: dict) -> dict:
        with self._lock:
            self._data.update({k: v for k, v in changes.items() if k in DEFAULTS})
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self._data, indent=2), encoding="utf-8")
            tmp.replace(self.path)
            return dict(self._data)
