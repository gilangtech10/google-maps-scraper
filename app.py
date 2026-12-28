"""Google Maps Scraper: desktop entry point.

    python app.py           open the desktop window
    python app.py --serve   API only on port 8765, for `npm run dev` in frontend/
    add --demo to either    start with invented data in a database of its own
    python app.py --stop-database   used by the installer before it replaces files
"""

import ctypes
import importlib
import logging
import os
import socket
import sys
import threading
import time
import winreg
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TITLE = "Google Maps Scraper"
DEMO = "--demo" in sys.argv
SPLASH = """<!doctype html><meta name="color-scheme" content="light dark">
<style>
  body{margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:18px;
       font:15px 'Segoe UI Variable Text','Segoe UI',sans-serif;background:#f7faf8;color:#55675f}
  svg{width:56px;animation:p 1.6s ease-in-out infinite alternate} @keyframes p{to{opacity:.55}}
  @media(prefers-color-scheme:dark){body{background:#0c1512;color:#9db3a9}}
  @media(prefers-reduced-motion:reduce){svg{animation:none}}
</style>%s<div>Starting…</div>"""


def serve_dev() -> None:
    import uvicorn

    from backend.server import create_app
    from backend.services import Services
    uvicorn.run(create_app(Services(demo_mode=DEMO), token="dev"), host="127.0.0.1", port=8765, log_level="warning")


def already_running() -> bool:
    """Two copies would fight over the same jobs, so only one may run per user."""
    global _mutex  # keeps the handle open for the lifetime of the process
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _mutex = kernel32.CreateMutexW(None, False, "GoogleMapsScraper.SingleInstance")
    return ctypes.get_last_error() == 183  # ERROR_ALREADY_EXISTS


def message(text: str) -> None:
    ctypes.windll.user32.MessageBoxW(None, text, TITLE, 0x40)


class Desktop:
    """The window opens at once; the backend loads behind the splash screen."""

    def __init__(self, webview):
        self.webview = webview
        self.services = None
        self.server = None
        self.thread: threading.Thread | None = None
        self.quitting = False
        logo = (ROOT / "frontend/dist/favicon.svg").read_text(encoding="utf-8")
        self.window = webview.create_window(TITLE, html=SPLASH % logo, width=1360, height=860, min_size=(1180, 720),
                                            background_color="#0c1512")
        self.window.events.closing += self.on_closing

    def boot(self) -> None:
        """Runs on a background thread once the window is visible."""
        try:
            self._start_server()
        except Exception as exc:  # noqa: BLE001 - without this the splash would stay forever
            logging.exception("start-up failed")
            message(f"The app could not start.\n\n{type(exc).__name__}: {exc}")
            self.window.destroy()

    def _start_server(self) -> None:
        import uvicorn

        from backend.server import create_app
        from backend.services import Services

        self.services = Services(demo_mode=DEMO)
        app = create_app(self.services)
        app.state.desktop.update(quit=self.quit, save_dialog=self.save_dialog, open_dialog=self.open_dialog)
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        self.server = uvicorn.Server(uvicorn.Config(app, log_config=None, access_log=False, timeout_graceful_shutdown=1))
        self.thread = threading.Thread(target=self.server.run, kwargs={"sockets": [sock]}, daemon=True)
        self.thread.start()
        while not self.server.started:
            if not self.thread.is_alive():
                raise RuntimeError("the local server stopped unexpectedly")
            time.sleep(0.02)
        self.window.load_url(f"http://127.0.0.1:{sock.getsockname()[1]}/")

    def on_closing(self) -> bool:
        if self.services is not None and self.services.runner.busy and not self.quitting:
            self.services.hub.publish("close_requested", {})  # the page asks for confirmation
            return False
        return True

    def quit(self) -> None:
        self.quitting = True

        def finish():
            self.services.runner.stop()
            self.services.runner.wait_idle(15)
            self.window.destroy()
        threading.Thread(target=finish, daemon=True).start()

    def save_dialog(self, name: str, file_type: str) -> str | None:
        picked = self.window.create_file_dialog(self.webview.FileDialog.SAVE, save_filename=name, file_types=(file_type,))
        return (picked if isinstance(picked, str) else picked[0]) if picked else None

    def open_dialog(self, file_type: str) -> str | None:
        picked = self.window.create_file_dialog(self.webview.FileDialog.OPEN, file_types=(file_type,))
        return picked[0] if picked else None

    def shutdown(self) -> None:
        if self.server is not None and self.thread is not None:
            self.server.should_exit = True
            self.thread.join(20)
        stop_database()


def stop_database() -> None:
    from backend.core import embedded
    if embedded.in_use():
        embedded.stop()


def has_webview() -> bool:
    """Windows 11 always has the WebView2 runtime; an old Windows 10 may not."""
    client = r"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    places = ((winreg.HKEY_LOCAL_MACHINE, rf"SOFTWARE\WOW6432Node\{client}"), (winreg.HKEY_CURRENT_USER, rf"Software\{client}"))
    for root, path in places:
        try:
            with winreg.OpenKey(root, path) as key:
                if winreg.QueryValueEx(key, "pv")[0] not in ("", "0.0.0.0"):
                    return True
        except OSError:
            pass
    return False


def main() -> int:
    if not (ROOT / "frontend/dist/index.html").exists():
        message("The interface has not been built yet.\n\nRun: cd frontend && npm install && npm run build")
        return 1
    if not has_webview():
        message("This app needs Microsoft Edge WebView2, a free part of Windows that is missing here.\n\n"
                "Get it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and open the app again.")
        return 1
    if already_running():
        message("Google Maps Scraper is already open.")
        return 0
    ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("GoogleMapsScraper.Desktop")

    # the backend takes a few seconds to import; start now, in parallel with the window
    threading.Thread(target=importlib.import_module, args=("backend.server",), daemon=True).start()
    import webview

    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    desktop = Desktop(webview)
    # a fixed profile folder: the default is a new temporary one per launch, often left behind
    profile = Path(os.environ.get("LOCALAPPDATA", ROOT)) / "GoogleMapsScraper" / "WebView2"
    webview.start(desktop.boot, icon=str(ROOT / "assets/icon.ico"), private_mode=False, storage_path=str(profile))
    desktop.shutdown()
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING)
    if "--stop-database" in sys.argv:
        stop_database()
    elif "--serve" in sys.argv:
        serve_dev()
    else:
        code = main()
        logging.shutdown()
        # everything is saved and closed by now; a normal exit would spend another
        # 15 seconds or so unloading the .NET runtime behind the window
        os._exit(code)
