"""Background export of the filtered places to CSV, Excel or GeoJSON."""

import csv
import itertools
import json
import os
import re
import threading
import time
from datetime import datetime
from decimal import Decimal
from pathlib import Path

from .core import db
from .hub import Hub
from .vocab import BY_KEY, PLACE_STATUS_LABEL, public_value

FORMATS = {"csv": "CSV (*.csv)", "xlsx": "Excel workbook (*.xlsx)", "geojson": "GeoJSON (*.geojson)"}
XLSX_MAX_ROWS = 1_048_575   # Excel's own limit, minus the header row
CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


class Cancelled(Exception):
    pass


def flat(key: str, v):
    """Readable cell value: numbers stay numbers, structured data becomes text."""
    v = public_value(BY_KEY[key].db, v)
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.replace(tzinfo=None, microsecond=0)
    if isinstance(v, Decimal):
        return float(v)
    if key == "status":
        return PLACE_STATUS_LABEL.get(v, v)
    if key == "lead_stage":
        return v.capitalize()
    if key == "unclaimed":
        return "Yes" if v else ""
    if key == "hours" and isinstance(v, dict):
        return "; ".join(f"{d} {h}" for d, h in v.items())
    if key == "attributes" and isinstance(v, dict):
        return "; ".join(f"{g}: {', '.join(names)}" for g, names in v.items())
    if key == "rating_breakdown" and isinstance(v, list):
        return " · ".join(f"{i + 1}★ {n}" for i, n in enumerate(v))
    if key == "review_topics" and isinstance(v, list):
        return ", ".join(f"{t[0]} ({t[1]})" for t in v)
    return CONTROL_CHARS.sub("", v) if isinstance(v, str) else v


def csv_safe(v):
    """Text from Google must not run as a formula when the CSV is opened in Excel."""
    return "'" + v if isinstance(v, str) and v[:1] in ("=", "@") else ("" if v is None else v)


def write_csv(path: Path, keys: list[str], rows, tick) -> None:
    with path.open("w", newline="", encoding="utf-8-sig") as fh:
        w = csv.writer(fh)
        w.writerow([BY_KEY[k].label for k in keys])
        for row in rows:
            w.writerow([csv_safe(flat(k, v)) for k, v in zip(keys, row)])
            tick()


def write_xlsx(path: Path, keys: list[str], rows, tick) -> None:
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.styles import Font

    wb = Workbook(write_only=True)
    ws = wb.create_sheet("Places")
    ws.freeze_panes = "A2"
    for i, k in enumerate(keys):
        ws.column_dimensions[_letter(i)].width = max(10, BY_KEY[k].width / 7)
    header = []
    for k in keys:
        cell = WriteOnlyCell(ws, BY_KEY[k].label)
        cell.font = Font(bold=True)
        header.append(cell)
    ws.append(header)

    def text_or_value(v):
        if isinstance(v, str) and v.startswith("="):
            cell = WriteOnlyCell(ws, v)
            cell.data_type = "s"  # openpyxl would otherwise store it as a live formula
            return cell
        return v

    for row in rows:
        ws.append([text_or_value(flat(k, v)) for k, v in zip(keys, row)])
        tick()
    wb.save(path)


def _letter(i: int) -> str:
    from openpyxl.utils import get_column_letter
    return get_column_letter(i + 1)


def write_geojson(path: Path, keys: list[str], rows, tick) -> None:
    """`keys` must end with lng, lat; places without coordinates are skipped."""
    props = keys[:-2]
    with path.open("w", encoding="utf-8") as fh:
        fh.write('{"type":"FeatureCollection","features":[\n')
        first = True
        for row in rows:
            tick()
            lng, lat = row[-2], row[-1]
            if lng is None or lat is None:
                continue
            feature = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [lng, lat]},
                       "properties": {k: public_value(BY_KEY[k].db, v) for k, v in zip(props, row)}}
            fh.write(("" if first else ",\n") + json.dumps(feature, ensure_ascii=False, default=str))
            first = False
        fh.write("\n]}\n")


WRITERS = {"csv": write_csv, "xlsx": write_xlsx, "geojson": write_geojson}


class Exporter:
    def __init__(self, hub: Hub):
        self.hub = hub
        self._ids = itertools.count(1)
        self._cancel: dict[int, threading.Event] = {}
        self.finished: dict[int, Path] = {}

    def start(self, path: Path, fmt: str, db_filter: dict, keys: list[str], order: str, desc: bool,
              total: int) -> int:
        eid = next(self._ids)
        self._cancel[eid] = threading.Event()
        threading.Thread(target=self._run, args=(eid, path, fmt, db_filter, keys, order, desc, total),
                         daemon=True, name=f"export-{eid}").start()
        return eid

    @property
    def busy(self) -> bool:
        return bool(self._cancel)

    def cancel(self, eid: int) -> None:
        if eid in self._cancel:
            self._cancel[eid].set()

    def shutdown(self, timeout: float = 5) -> None:
        """Cancel running exports and wait until their partial files are gone."""
        end = time.monotonic() + timeout
        for event in list(self._cancel.values()):
            event.set()
        while self._cancel and time.monotonic() < end:
            time.sleep(0.05)

    def _run(self, eid, path: Path, fmt, db_filter, keys, order, desc, total) -> None:
        done = 0

        def report(state: str, **extra):
            self.hub.publish("export", {"id": eid, "state": state, "done": done, "total": total,
                                        "file": path.name, **extra})

        def tick():
            nonlocal done
            done += 1
            if done % 1000 == 0:
                if self._cancel[eid].is_set():
                    raise Cancelled
                report("running")

        # write next to the target and rename at the end: a cancelled or failed export
        # never leaves a half-written file under the name the user chose
        part = path.with_name(path.name + ".part")
        report("running")
        try:
            cols = keys + ["lng", "lat"] if fmt == "geojson" else keys
            with db.connect() as conn:
                rows = db.iter_export(conn, db_filter, [BY_KEY[k].db for k in cols], order, desc)
                try:
                    next(rows)  # header with database labels; the writers use their own
                    WRITERS[fmt](part, cols, rows, tick)
                finally:
                    rows.close()
            os.replace(part, path)
            self.finished[eid] = path
            report("done", folder=str(path.parent))
        except Cancelled:
            part.unlink(missing_ok=True)
            report("cancelled")
        except Exception as exc:  # noqa: BLE001 - shown to the user
            part.unlink(missing_ok=True)
            message = ("The file is open in another program. Close it and export again."
                       if isinstance(exc, PermissionError) else f"{type(exc).__name__}: {exc}")
            report("failed", error=message)
        finally:
            self._cancel.pop(eid, None)
