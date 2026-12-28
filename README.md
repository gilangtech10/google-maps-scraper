# Google Maps Scraper

[![CI](https://github.com/gilangtech10/google-maps-scraper/actions/workflows/ci.yml/badge.svg)](https://github.com/gilangtech10/google-maps-scraper/actions/workflows/ci.yml)

A Windows desktop app that collects business data from Google Maps village by village, covering all
91,162 official regions of Indonesia, and stores it in PostgreSQL.

> Independent project, not affiliated with or endorsed by Google. Automated collection may be restricted
> by Google's terms of service, and business contacts can be personal data. Use it responsibly.

![A scan running: villages fill in on the map as places are found](docs/live.gif)

<sub>All pictures show the built-in demo mode. Every business in them is invented.</sub>

## What it does

- **Dashboard**: what has been collected, where, and how reachable those businesses are. Every number and
  bar opens the matching places.
- **New scan**: pick provinces, cities, districts or single villages from a list or by clicking the map, then
  run a *Full Scan* (every kind of place) or search for your own keywords.
- **Live**: watch places drop onto the map as they are found, with the yield of every query and a full log.
- **Places**: filter a million places as a table or on the map, then export to Excel, CSV or GeoJSON.
- **Leads**: ranks reachable businesses by how much they are missing and how popular they are, then tracks the ones
  you pick from first contact to won or lost, with notes, follow-up days and a ready-made WhatsApp message.
- **Market**: compares areas for a category, or categories for an area, and points out where there are fewer places than
  usual while the ones there are popular.
- **Click any dot** on a map to open the place in a sidebar. *Full info* then gets the latest from Google: photos, Street View,
  opening hours, prices and top reviews, and looks for an email on the website.
- **Maps you can read**: dots are coloured by kind of business, and closer in the busiest places get an icon and their name.
  Point at one for its photo, rating, whether it is open right now, and how to reach it.
  Click a colour in the legend to hide that kind, in the table and exports too, or colour the map by lead score instead.
- **A list beside the map** follows what is in view: the busiest places, or the best leads.
- **Select an area** by dragging over the map, then add everything in it to your leads or export it.
- **Work on many places at once**: tick rows (Shift for a range) or everything that matches, then add them to your leads,
  export or delete them.
- **Storage**: how much disk space the data takes, by part and per place, and two ways to make room. Filters find closed places,
  shared phone numbers and places no scan has seen for a while.
- **Saved filters** keep a filter and its sorting under a name.
- **Changes over time**: scanning again keeps the earlier rating, review count and status of every place.
- **Backup**: everything in one file. Restoring merges it into your data and never deletes anything.
- **Schedules**: repeat a scan every day, week or 30 days while the app is open, and see which places are new, have
  closed or are gaining reviews.
- **Jobs**: stop at any time and resume where you left off. Jobs queue up behind each other.
- **Demo mode**: one switch fills a separate database with invented places and lets you run real-looking scans
  without contacting Google.
- **Five colour palettes**, each in light and dark. The maps follow along.
- **Ctrl K** jumps to any page or region.

| | |
|---|---|
| ![Dashboard](docs/dashboard.png) | ![Picking villages on the map](docs/scan.png) |
| ![Places as a table, with the detail panel](docs/places.png) | ![Places on the map, light theme](docs/places-map-light.png) |
| ![Lead finder, best score first](docs/leads-find.jpg) | ![Lead pipeline, one column per stage](docs/leads-pipeline.jpg) |

## Built with

React 19, TypeScript, Tailwind CSS 4, shadcn/ui, TanStack Query, Table and Virtual, Zustand, MapLibre GL with a
custom WebGL layer, FastAPI, WebSocket, PostgreSQL and pywebview (WebView2).

## Run it

The installer holds everything, including PostgreSQL, and needs no administrator rights. Its data stays in your
Windows profile (`%LOCALAPPDATA%\GoogleMapsScraper`), also when you update or uninstall. To move from a development
copy, make a backup there and restore it in the installed app.

### From source

Needs Windows, Python, Node.js and PostgreSQL. Developed on Windows 11 with Python 3.14, Node.js 24 and
PostgreSQL 18.

1. Run `setup.bat` and fill in the PostgreSQL password in `.env`.
2. Open `Google Maps Scraper.bat`. The database is created on first launch.

To look around without scanning, press **Try the demo** on the empty dashboard, or switch on demo mode in
Settings. `python app.py --demo` starts in it directly.

## How it works

```
React UI  <-- HTTP + WebSocket -->  FastAPI  -->  Runner  -->  Engine (8 workers)  -->  Google Maps
(WebView2)                             |                          |
                                       +------- PostgreSQL <------+
```

- **Full Scan** starts from about 240 categories, orders them by past yield, adds categories it discovers,
  and stops when recent queries no longer find anything new.
- **Throttling** is shared by all workers. On a rate limit it halves the speed, pauses, and recovers slowly.
- **Maps** draw every place from a single GPU buffer in a small WebGL layer. Positions are kept relative to the
  centre of the screen, so dots stay steady at street level. The outlines of 83,194 villages ship with the app
  in a 29 MB file, which keeps region picking working offline.
- **Local only**: the server listens on 127.0.0.1, checks the host, and needs a token created at each launch.
  Besides Google (photos included) and the websites you choose to visit, the app only contacts OpenFreeMap for street tiles, and
  that can be turned off.
- Every query's state lives in the database, so a crash loses nothing.

| Path | Contents |
|---|---|
| `app.py` | Desktop window |
| `backend/` | API, job runner, exporter |
| `backend/core/` | Google client, parser, scan engine, schema |
| `frontend/src/` | React interface |
| `data/` | Official regions and their outlines ([sources](data/SOURCES.md)) |
| `scripts/` | Builds the installer, the region outlines, sample data and the app icon |

## Performance

Measured on a database of 1.1 million places, on one Windows 11 PC:

| Query | Time |
|---|---|
| Newest 200 places | 4 ms |
| Has a phone, no website, rated 4+, 20+ reviews | 43 ms |
| Text search across name, address and category | 117 ms |
| All 1.1 million places onto the map | 2.4 s, then 60 frames per second on Intel UHD graphics |

Only the rows on screen exist in the page, so scrolling stays smooth at any size.

## Roadmap

- [x] Desktop app, scan engine, live view, places, jobs, export
- [x] Dashboard, interactive map and built-in demo mode
- [x] Lead finder and a small CRM
- [x] Change history and backups
- [x] Scheduled scans
- [x] Market analysis
- [x] One-click installer
- [x] Storage overview, bulk actions and saved filters
- [ ] Optional AI search

## Develop

```bash
pip install -r requirements-dev.txt
python app.py --serve            # API on :8765, add --demo for invented data
cd frontend && npm run dev       # interface on :5173

pytest && ruff check .           # uses its own throw-away database, never contacts Google
cd frontend && npx vitest run && npx tsc -b
```

To build the installer (needs [Inno Setup 6](https://jrsoftware.org/isinfo.php); Python and PostgreSQL are copied from
your own computer):

```bash
cd frontend && npm run build && cd ..
python scripts/build_installer.py    # build/GoogleMapsScraper-Setup-<version>.exe
```

Region codes and outlines: [cahyadsn/wilayah](https://github.com/cahyadsn/wilayah) and
[wilayah_boundaries](https://github.com/cahyadsn/wilayah_boundaries). Street map: OpenFreeMap, OpenMapTiles and
OpenStreetMap contributors.
