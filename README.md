# Google Maps Scraper

[![CI](https://github.com/gilangtech10/google-maps-scraper/actions/workflows/ci.yml/badge.svg)](https://github.com/gilangtech10/google-maps-scraper/actions/workflows/ci.yml)

A Windows desktop app that collects business data from Google Maps village by village, covering all
91,162 official regions of Indonesia, and stores it in PostgreSQL.

> Independent project, not affiliated with or endorsed by Google. Automated collection may be restricted
> by Google's terms of service, and business contacts can be personal data. Use it responsibly.

![Live view of a running scan](docs/live.png)

<sub>All screenshots show invented demo data.</sub>

## What it does

- **New scan**: tick a province, city, district or single village, then run a *Full Scan* (every kind of
  place) or search for your own keywords.
- **Live**: watch each village fill in, with the yield of every query and a full log.
- **Places**: filter, sort and browse a million rows, then export to Excel, CSV or GeoJSON.
- **Enrich**: find emails and social accounts on each website, or fetch opening hours, prices and ratings.
- **Jobs**: stop at any time and resume where you left off. Jobs queue up behind each other.
- **Ctrl K** jumps to any page or region.

| Pick regions | Browse results |
|---|---|
| ![Region browser](docs/scan.png) | ![Places table with detail panel](docs/places.png) |

<details><summary>Light theme</summary>

![Places in the light theme](docs/places-light.png)
</details>

## Built with

React 19, TypeScript, Tailwind CSS 4, shadcn/ui, TanStack Query, Table and Virtual, Zustand, FastAPI,
WebSocket, PostgreSQL and pywebview (WebView2).

## Run it

Needs Windows, Python, Node.js and PostgreSQL. Developed on Windows 11 with Python 3.14, Node.js 24 and
PostgreSQL 18.

1. Run `setup.bat` and fill in the PostgreSQL password in `.env`.
2. Open `Google Maps Scraper.bat`. The database is created on first launch.

To look around without scanning, fill a separate database with invented places:

```bat
set PGDATABASE=google_maps_scraper_demo
.venv\Scripts\python scripts\seed_demo_db.py
.venv\Scripts\python app.py
```

## How it works

```
React UI  <-- HTTP + WebSocket -->  FastAPI  -->  Runner  -->  Engine (8 workers)  -->  Google Maps
(WebView2)                             |                          |
                                       +------- PostgreSQL <------+
```

- **Full Scan** starts from about 240 categories, orders them by past yield, adds categories it discovers,
  and stops when recent queries no longer find anything new.
- **Throttling** is shared by all workers. On a rate limit it halves the speed, pauses, and recovers slowly.
- **Local only**: the server listens on 127.0.0.1, checks the host, and needs a token created at each launch.
- Every query's state lives in the database, so a crash loses nothing.

| Path | Contents |
|---|---|
| `app.py` | Desktop window |
| `backend/` | API, job runner, exporter |
| `backend/core/` | Google client, parser, scan engine, schema |
| `frontend/src/` | React interface |
| `scripts/` | Sample data and app icon |

## Performance

Measured on a database of 1.1 million places, on a desktop PC:

| Query | Time |
|---|---|
| Newest 200 places | 4 ms |
| Has a phone, no website, rated 4+, 20+ reviews | 43 ms |
| Text search across name, address and category | 117 ms |

Only the rows on screen exist in the page, so scrolling stays smooth at any size.

## Roadmap

- [x] Desktop app, scan engine, live view, places, jobs, export
- [ ] Dashboard, interactive map and built-in demo mode
- [ ] Lead finder and a small CRM
- [ ] Market analysis, scheduled scans and optional AI search
- [ ] One-click installer

## Develop

```bash
pip install -r requirements-dev.txt
python app.py --serve            # API on :8765
cd frontend && npm run dev       # interface on :5173

pytest && ruff check .           # uses its own throw-away database, never contacts Google
cd frontend && npx vitest run && npx tsc -b
```

Region data: Kepmendagri 300.2.2-2138/2025, via [cahyadsn/wilayah](https://github.com/cahyadsn/wilayah).
