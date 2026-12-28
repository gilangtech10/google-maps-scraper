"""Put everything the app needs into build/app and, with Inno Setup, into one installer.

    python scripts/build_installer.py [--pg "C:/Program Files/PostgreSQL/18"] [--no-installer]

Run it with the project's own .venv on Windows. Python, the libraries and PostgreSQL are copied from this
computer, so nothing is downloaded. Build the interface first: cd frontend && npm run build
"""

import argparse
import compileall
import os
import re
import shutil
import subprocess
import sys
from importlib import metadata
from pathlib import Path

from packaging.requirements import Requirement

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "build" / "app"
SKIP_PYTHON = {"test", "site-packages", "idlelib", "tkinter", "turtledemo", "ensurepip", "__pycache__", "lib2to3"}
# scrapling brings two browsers along; the app only uses its plain HTTP client
SKIP_LIBRARIES = {"playwright"}
SKIP_FOLDERS = ("patchright/driver",)
PG_PROGRAMS = {"postgres.exe", "initdb.exe", "pg_ctl.exe"}
RUNTIME = ("msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll")     # not every computer has them


def copy_python() -> Path:
    base, target = Path(sys.base_prefix), OUT / "python"
    target.mkdir(parents=True)
    for f in base.iterdir():
        if f.is_file() and f.suffix.lower() in (".exe", ".dll", ".txt"):
            shutil.copy2(f, target)
    shutil.copytree(base / "DLLs", target / "DLLs", ignore=shutil.ignore_patterns("_test*", "_tk*", "tcl*", "tk*", "*.pdb"))
    shutil.copytree(base / "Lib", target / "Lib", ignore=lambda _d, names: SKIP_PYTHON & set(names))
    return target / "Lib" / "site-packages"


def needed(names: list[str]) -> dict[str, metadata.Distribution]:
    """The libraries in requirements.txt and everything they need in turn."""
    found: dict[str, metadata.Distribution] = {}
    seen, todo = set(), [Requirement(n) for n in names]
    while todo:
        req = todo.pop()
        name = re.sub(r"[-_.]+", "-", req.name).lower()
        if name in SKIP_LIBRARIES or (name, frozenset(req.extras)) in seen:
            continue
        seen.add((name, frozenset(req.extras)))
        dist = found.setdefault(name, metadata.distribution(req.name))
        for text in dist.requires or []:
            child = Requirement(text)
            if child.marker is None or any(child.marker.evaluate({"extra": e}) for e in (req.extras or {""})):
                todo.append(child)
    return found


def copy_libraries(target: Path) -> None:
    lines = (ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()
    for dist in needed([line for line in lines if line.strip() and not line.startswith("#")]).values():
        for file in dist.files or []:
            path = file.as_posix()
            if path.startswith("..") or "__pycache__" in path or path.startswith(SKIP_FOLDERS):
                continue
            source = Path(dist.locate_file(file))
            if source.is_file():
                (target / path).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target / path)


def copy_app() -> None:
    target = OUT / "app"
    skip = shutil.ignore_patterns("__pycache__")
    for folder in ("backend", "data", "assets", "frontend/dist"):
        shutil.copytree(ROOT / folder, target / folder, ignore=skip)
    shutil.copy2(ROOT / "app.py", target)


def copy_postgres(pg: Path) -> None:
    target = OUT / "app" / "pgsql"
    (target / "bin").mkdir(parents=True)
    for f in (pg / "bin").iterdir():
        if f.name.lower() in PG_PROGRAMS or (f.suffix.lower() == ".dll" and not f.name.lower().startswith("wx")):
            shutil.copy2(f, target / "bin")
    for name in RUNTIME:
        if not (target / "bin" / name).exists():
            shutil.copy2(Path(os.environ["SystemRoot"]) / "System32" / name, target / "bin")
    shutil.copytree(pg / "lib", target / "lib", ignore=shutil.ignore_patterns("*.lib", "*.a", "pkgconfig", "pgxs", "bitcode"))
    shutil.copytree(pg / "share", target / "share", ignore=shutil.ignore_patterns("locale", "doc", "man"))
    shutil.copy2(pg / "server_license.txt", target / "LICENSE.txt")


def find_compiler() -> str | None:
    folders = [os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"),
               os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs")]
    known = [Path(f) / "Inno Setup 6" / "ISCC.exe" for f in folders if f]
    return shutil.which("iscc") or next((str(p) for p in known if p.exists()), None)


def main() -> int:
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--pg", type=Path, default=Path("C:/Program Files/PostgreSQL/18"))
    args.add_argument("--no-installer", action="store_true", help="only fill build/app")
    options = args.parse_args()
    if not (ROOT / "frontend/dist/index.html").exists():
        print("Build the interface first: cd frontend && npm run build")
        return 1
    if not (options.pg / "bin/postgres.exe").exists():
        print(f"No PostgreSQL in {options.pg}")
        return 1
    shutil.rmtree(OUT, ignore_errors=True)
    copy_libraries(copy_python())
    copy_app()
    copy_postgres(options.pg)
    # byte code now: the first start is quicker, and the installed files never change afterwards
    compileall.compile_dir(OUT / "python" / "Lib", quiet=2, workers=0)
    compileall.compile_dir(OUT / "app", quiet=2)
    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"{OUT}: {size / 1e6:.0f} MB")
    if options.no_installer:
        return 0
    compiler = find_compiler()
    if compiler is None:
        print("Inno Setup 6 is not installed, so there is no installer yet. See https://jrsoftware.org/isinfo.php")
        return 1
    sys.path.insert(0, str(ROOT))
    from backend import __version__
    return subprocess.run([compiler, "/Qp", f"/DVersion={__version__}", str(ROOT / "scripts" / "installer.iss")]).returncode


if __name__ == "__main__":
    raise SystemExit(main())
