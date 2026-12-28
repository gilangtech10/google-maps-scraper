"""FastAPI application: API, live event socket and the built interface."""

import asyncio
import hmac
import mimetypes
import secrets
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import __version__
from .api import router
from .core.config import ROOT
from .scheduler import Scheduler
from .services import Services

DIST = ROOT / "frontend" / "dist"
# everything else comes from this computer
MAP_TILES = "https://tiles.openfreemap.org"
PHOTOS = "https://*.googleusercontent.com https://streetviewpixels-pa.googleapis.com"
mimetypes.add_type("text/javascript", ".mjs")   # the Windows registry may say otherwise
CSP = (f"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: {PHOTOS}; "
       "font-src 'self' data:; worker-src 'self' blob:; "
       f"connect-src 'self' ws://127.0.0.1:* ws://localhost:* {MAP_TILES}; "
       "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


def default_save_dialog(name: str, _file_type: str) -> Path:
    """Used when the interface runs in a browser during development."""
    folder = ROOT / "exports"
    folder.mkdir(exist_ok=True)
    return folder / name


def default_open_dialog(_file_type: str) -> Path | None:
    """During development: the newest backup in the exports folder."""
    return max((ROOT / "exports").glob("*.zip"), key=lambda p: p.stat().st_mtime, default=None)


def create_app(services: Services | None = None, token: str | None = None, autoconnect: bool = True) -> FastAPI:
    services = services or Services()
    token = token or secrets.token_urlsafe(24)
    scheduler = Scheduler(services)

    @asynccontextmanager
    async def lifespan(_app):
        if autoconnect:  # in the background, so the window appears immediately
            threading.Thread(target=services.connect, daemon=True).start()
        scheduler.start()
        yield
        scheduler.stop()
        await asyncio.to_thread(services.close)

    app = FastAPI(title="Google Maps Scraper", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None,
                  openapi_url=None)
    app.state.services = services
    app.state.scheduler = scheduler
    app.state.token = token
    app.state.desktop = {"save_dialog": default_save_dialog, "open_dialog": default_open_dialog}

    # The server only listens on this computer, but any website open in a browser could
    # still try to reach it. The host check stops DNS rebinding; the per-launch token,
    # which only our own page can read, stops everything else.
    @app.middleware("http")
    async def guard(request, call_next):
        if request.url.path.startswith("/api") and not _token_ok(request.headers.get("x-app-token"), token):
            return JSONResponse({"detail": "Not allowed"}, 403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    app.include_router(router)

    @app.websocket("/api/events")
    async def events(ws: WebSocket):
        if not _token_ok(ws.query_params.get("token"), token):
            await ws.close(1008)
            return
        await ws.accept()
        hub = services.hub
        q = hub.subscribe()
        try:
            await ws.send_json({"type": "snapshot", "data": {**hub.snapshot(), "phase": services.phase,
                                                             "runner": services.runner.state()}})
            reader = asyncio.create_task(_until_closed(ws))
            while not reader.done():
                getter = asyncio.create_task(q.get())
                done, _ = await asyncio.wait({getter, reader}, return_when=asyncio.FIRST_COMPLETED)
                if getter in done:
                    await ws.send_json(getter.result())
                else:
                    getter.cancel()
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            hub.unsubscribe(q)

    if (DIST / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

        @app.get("/favicon.svg", include_in_schema=False)
        def favicon():
            return HTMLResponse((DIST / "favicon.svg").read_text(encoding="utf-8"), media_type="image/svg+xml")

        @app.get("/", include_in_schema=False)
        def index():
            html = (DIST / "index.html").read_text(encoding="utf-8")
            html = html.replace("</head>", f'<meta name="app-token" content="{token}"></head>', 1)
            return HTMLResponse(html, headers={"Content-Security-Policy": CSP, "Cache-Control": "no-store"})
    return app


def _token_ok(given: str | None, expected: str) -> bool:
    return given is not None and hmac.compare_digest(given.encode(), expected.encode())


async def _until_closed(ws: WebSocket) -> None:
    try:
        while True:
            await ws.receive_text()
    except (WebSocketDisconnect, RuntimeError):
        pass
