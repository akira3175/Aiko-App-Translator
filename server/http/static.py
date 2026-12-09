"""Static web assets with safe SPA fallback."""

import mimetypes
from http import HTTPStatus
from urllib.parse import unquote

from server.http.responses import json_response


FONT_MIME_TYPES = {
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}


def serve_static(handler, path, web_root):
    if path.startswith("/api/"):
        return json_response(
            handler, {"error": "Không tìm thấy API"}, HTTPStatus.NOT_FOUND
        )
    relative = "index.html" if path in ("", "/") else unquote(path.lstrip("/"))
    root = web_root.resolve()
    target = (web_root / relative).resolve()
    if root not in target.parents or not target.is_file():
        target = web_root / "index.html"
    data = target.read_bytes()
    content_type = (
        FONT_MIME_TYPES.get(target.suffix.lower())
        or mimetypes.guess_type(target.name)[0]
        or "application/octet-stream"
    )
    handler.send_response(HTTPStatus.OK)
    handler.send_header("Content-Type", content_type)
    handler.send_header("Cache-Control", "no-store, max-age=0")
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)
