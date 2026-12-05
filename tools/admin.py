#!/usr/bin/env python3
"""Local editor for the portfolio.

Serves the site, a small JSON API and the admin UI on 127.0.0.1:

    python3 tools/admin.py [--port 4500]

    /            the built site
    /admin       the editor
    /api/site    GET the content, PUT to save and rebuild
    /api/upload  POST an image (raw body) -> PNG + WebP in assets/shots/

It only ever writes data/site.json, index.html and files inside
assets/shots/, and it binds to localhost, so nothing is exposed.
"""

from __future__ import annotations

import argparse
import io
import json
import mimetypes
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import traceback
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build as site_build  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "site.json"
SITE = ROOT / "docs"          # published folder
SHOTS = SITE / "assets" / "shots"
BACKUPS = ROOT / "data" / ".backups"
TOOLS = Path(__file__).resolve().parent

MAX_UPLOAD = 12 * 1024 * 1024  # 12 MB
MAX_IMAGE_WIDTH = 1600
LOCK = threading.Lock()


# ────────────────────────────── storage ──────────────────────────────


def read_site() -> dict:
    with DATA.open(encoding="utf-8") as fh:
        return json.load(fh)


def write_site(data: dict) -> dict:
    """Back up, write atomically, rebuild. Returns build warnings."""
    BACKUPS.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    if DATA.exists():
        shutil.copy2(DATA, BACKUPS / f"site-{stamp}.json")
    # keep the last 25 backups
    for old in sorted(BACKUPS.glob("site-*.json"))[:-25]:
        old.unlink(missing_ok=True)

    fd, tmp = tempfile.mkstemp(dir=str(DATA.parent), prefix=".site-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    os.replace(tmp, DATA)
    os.chmod(DATA, 0o644)
    _, warnings = site_build.build(write=True)
    return {"ok": True, "warnings": warnings}


def slug(value: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", str(value).lower()).strip("-")
    return s[:60] or "shot"


def save_image(raw: bytes, filename: str) -> dict:
    """Store an uploaded image as PNG (max 1600px wide) plus a WebP twin."""
    from PIL import Image, UnidentifiedImageError

    if len(raw) > MAX_UPLOAD:
        raise ValueError("image is larger than 12 MB")
    SHOTS.mkdir(parents=True, exist_ok=True)

    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError(f"not a readable image: {exc}") from exc

    if img.width > MAX_IMAGE_WIDTH:
        ratio = MAX_IMAGE_WIDTH / img.width
        from PIL.Image import Resampling
        img = img.resize((MAX_IMAGE_WIDTH, round(img.height * ratio)), Resampling.LANCZOS)

    base = slug(Path(filename).stem)
    n = 2
    while (SHOTS / f"{base}.png").exists():
        base = f"{slug(Path(filename).stem)}-{n}"
        n += 1

    png_path = SHOTS / f"{base}.png"
    webp_path = SHOTS / f"{base}.webp"
    rgb = img.convert("RGB") if img.mode not in ("RGB", "RGBA") else img
    rgb.save(png_path, "PNG", optimize=True)
    rgb.save(webp_path, "WEBP", quality=84, method=6)

    return {
        "src": f"assets/shots/{png_path.name}",
        "webp": f"assets/shots/{webp_path.name}",
        "width": img.width,
        "height": img.height,
    }


# ────────────────────────────── server ──────────────────────────────


class Handler(SimpleHTTPRequestHandler):
    server_version = "PortfolioAdmin/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    # ── helpers ────────────────────────────────────────────────────
    def _json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _file(self, path: Path, cache: bool = False) -> None:
        if not path.exists() or not path.is_file():
            self._json({"ok": False, "error": "not found"}, 404)
            return
        body = path.read_bytes()
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix == ".js":
            ctype = "text/javascript; charset=utf-8"
        if path.suffix in {".html", ".css"}:
            ctype = f"{ctype}; charset=utf-8"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache" if not cache else "public, max-age=300")
        self.end_headers()
        self.wfile.write(body)

    def _body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return b""
        if length > MAX_UPLOAD:
            raise ValueError("request body too large")
        return self.rfile.read(length)

    def log_message(self, format: str, *args) -> None:  # noqa: A002 - stdlib signature
        # Keep the terminal readable: one line per request, no crashing on HTTPStatus args.
        try:
            line = format % args
        except (TypeError, ValueError):
            line = " ".join(str(a) for a in args)
        if "/api/" in line or "code " in line:
            sys.stderr.write(f"  {line}\n")

    # ── routes ─────────────────────────────────────────────────────
    def do_GET(self) -> None:
        path = urlparse(self.path).path

        if path in ("/admin", "/admin/"):
            self._file(TOOLS / "admin.html")
            return
        if path == "/admin/app.js":
            self._file(TOOLS / "admin.js")
            return
        if path == "/admin/style.css":
            self._file(TOOLS / "admin.css")
            return
        if path == "/api/site":
            try:
                data = read_site()
                _, warnings = site_build.build(write=False)
                referenced = {
                    Path(str(img.get(field) or "")).name
                    for project in data.get("projects", [])
                    for img in project.get("images", [])
                    for field in ("src", "webp")
                }
                files = sorted(p.name for p in SHOTS.glob("*") if p.is_file())
                self._json({"ok": True, "site": data, "warnings": warnings, "images": files,
                            "unused": [f for f in files if f not in referenced]})
            except Exception as exc:  # noqa: BLE001
                self._json({"ok": False, "error": str(exc), "trace": traceback.format_exc()}, 500)
            return
        if path == "/api/health":
            self._json({"ok": True})
            return

        # static site
        self.path = "/index.html" if path == "/" else self.path
        try:
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_PUT(self) -> None:
        if urlparse(self.path).path != "/api/site":
            self._json({"ok": False, "error": "not found"}, 404)
            return
        try:
            payload = json.loads(self._body().decode("utf-8"))
        except (ValueError, json.JSONDecodeError) as exc:
            self._json({"ok": False, "error": f"invalid JSON: {exc}"}, 400)
            return

        if not isinstance(payload, dict) or "profile" not in payload or "projects" not in payload:
            self._json({"ok": False, "error": "expected an object with profile and projects"}, 400)
            return

        with LOCK:
            try:
                result = write_site(payload)
            except Exception as exc:  # noqa: BLE001
                self._json({"ok": False, "error": str(exc), "trace": traceback.format_exc()}, 500)
                return
        self._json(result)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/image":
            self._json({"ok": False, "error": "not found"}, 404)
            return
        name = os.path.basename((parse_qs(parsed.query).get("name") or [""])[0])
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]*\.(png|webp|jpe?g)", name, re.I):
            self._json({"ok": False, "error": "bad filename"}, 400)
            return
        target = (SHOTS / name).resolve()
        if SHOTS.resolve() not in target.parents:
            self._json({"ok": False, "error": "outside assets/shots"}, 400)
            return
        if not target.exists():
            self._json({"ok": False, "error": "no such file"}, 404)
            return

        referenced = {
            Path(str(img.get(field) or "")).name
            for project in read_site().get("projects", [])
            for img in project.get("images", [])
            for field in ("src", "webp")
        }
        if target.name in referenced:
            self._json({"ok": False, "error": "that file is used by a project"}, 409)
            return

        removed = []
        for twin in {target, target.with_suffix(".png"), target.with_suffix(".webp")}:
            if twin.exists():
                twin.unlink()
                removed.append(twin.name)
        self._json({"ok": True, "removed": removed})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/upload":
            self._json({"ok": False, "error": "not found"}, 404)
            return
        name = (parse_qs(parsed.query).get("name") or ["screenshot.png"])[0]
        name = os.path.basename(unquote(name))
        try:
            raw = self._body()
        except ValueError as exc:
            self._json({"ok": False, "error": str(exc)}, 413)
            return
        if not raw:
            self._json({"ok": False, "error": "empty upload"}, 400)
            return
        with LOCK:
            try:
                image = save_image(raw, name)
            except ValueError as exc:
                self._json({"ok": False, "error": str(exc)}, 400)
                return
        self._json({"ok": True, "image": image})


def main() -> int:
    parser = argparse.ArgumentParser(description="Portfolio editor + static server")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "4500")))
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    if not DATA.exists():
        print(f"missing {DATA}", file=sys.stderr)
        return 1

    site_build.build(write=True)
    httpd = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://127.0.0.1:{args.port}"
    print(f"site   {url}")
    print(f"editor {url}/admin")
    print("ctrl-c to stop")
    if not args.no_browser:
        try:
            import webbrowser
            threading.Timer(0.6, lambda: webbrowser.open(f"{url}/admin")).start()
        except Exception:  # noqa: BLE001
            pass
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
