"""The PostgreSQL server that comes with the installed app.

It belongs to one Windows user: the data lives in that user's local profile, it only listens on this
computer, and its password is random and never shown. Nothing here runs in a development checkout, or when
the user points the installed app at a server of their own with a .env file.
"""

import json
import os
import secrets
import shutil
import socket
import subprocess
from pathlib import Path

from .config import ENV_FILE, ROOT

BUNDLE = ROOT / "pgsql" / "bin"
HOME = Path(os.environ.get("LOCALAPPDATA", ROOT)) / "GoogleMapsScraper"
USER = "postgres"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def in_use() -> bool:
    return BUNDLE.exists() and not ENV_FILE.exists()


def _run(bin_dir: Path, program: str, *args, timeout: float = 120) -> int:
    # no pipes: the server inherits them from pg_ctl and would keep us waiting for as long as it runs
    return subprocess.run([str(bin_dir / program), *map(str, args)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL, creationflags=NO_WINDOW, timeout=timeout).returncode


def _create(bin_dir: Path, home: Path) -> None:
    """Build the data folder aside and move it into place, so a half-made one is never used."""
    home.mkdir(parents=True, exist_ok=True)
    fresh, secret, password = home / "pgdata.new", home / "pg.secret", secrets.token_urlsafe(24)
    shutil.rmtree(fresh, ignore_errors=True)
    secret.write_text(password, encoding="ascii")
    try:
        code = _run(bin_dir, "initdb", "-D", fresh, "-U", USER, "-A", "scram-sha-256", f"--pwfile={secret}", "-E", "UTF8",
                    "--locale=C", "--locale-provider=icu", "--icu-locale=id-ID")
    finally:
        secret.unlink(missing_ok=True)
    if code:
        raise OSError(f"The database could not be created in {fresh} (initdb error {code}).")
    (home / "pg.json").write_text(json.dumps({"password": password}), encoding="utf-8")
    fresh.rename(home / "pgdata")


def _running_port(bin_dir: Path, data: Path) -> str | None:
    """The port of a server that is still up, for example after the app was killed."""
    if _run(bin_dir, "pg_ctl", "status", "-D", data):
        return None
    try:
        return (data / "postmaster.pid").read_text(encoding="utf-8", errors="replace").splitlines()[3].strip()
    except (OSError, IndexError):
        return None


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start(bin_dir: Path = BUNDLE, home: Path = HOME) -> dict[str, str]:
    """Create the server on first use, start it if needed, and return how to reach it."""
    data, log = home / "pgdata", home / "postgresql.log"
    if not (data / "PG_VERSION").exists():
        _create(bin_dir, home)
    password = json.loads((home / "pg.json").read_text(encoding="utf-8"))["password"]
    port = _running_port(bin_dir, data)
    if port is None:
        if log.exists() and log.stat().st_size > 5_000_000:
            log.unlink()
        port = str(_free_port())
        if _run(bin_dir, "pg_ctl", "start", "-w", "-t", "90", "-D", data, "-l", log, "-o",
                f"-p {port} -c listen_addresses=127.0.0.1"):
            tail = log.read_text(encoding="utf-8", errors="replace").splitlines()[-5:] if log.exists() else []
            raise OSError("The built-in database did not start.\n" + "\n".join(tail))
    return {"PGHOST": "127.0.0.1", "PGPORT": port, "PGUSER": USER, "PGPASSWORD": password}


def stop(bin_dir: Path = BUNDLE, home: Path = HOME) -> None:
    data = home / "pgdata"
    if (data / "postmaster.pid").exists():
        _run(bin_dir, "pg_ctl", "stop", "-m", "fast", "-w", "-t", "60", "-D", data)


def ensure() -> None:
    """Make the rest of the app use the built-in server, if this copy has one."""
    if in_use():
        try:
            os.environ.update(start())
        except (subprocess.SubprocessError, ValueError, KeyError) as exc:
            raise OSError(f"The built-in database did not start: {exc}") from exc
