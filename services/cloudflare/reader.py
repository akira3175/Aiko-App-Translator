"""Personal Reader provisioning and incremental sync. Owner keys never enter project files."""
import base64
import difflib
import gzip
import io
import json
import os
import re
import secrets
from pathlib import Path
from urllib.parse import quote
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from cores.chapters.history import snapshot
from cores.pronouns.storage import _write_lock
from cores.storage.project import _atomic_text, load_json, save_json
from services.library.search import fingerprint
from services.polish_review import review_path
from . import reader_images
from .setup import _multipart_worker, _validate_credentials, cloudflare_api


def _source(root):
    folder = root / "cloudflare" / "reader"
    assets = {}
    for name, mime in [("index.html", "text/html"), ("reader.js", "text/javascript"), ("editor.js", "text/javascript"),
                       ("reader.css", "text/css"), ("media.js", "text/javascript"), ("sw.js", "text/javascript"),
                       ("manifest.webmanifest", "application/manifest+json")]:
        assets["/" if name == "index.html" else "/" + name] = [mime+"; charset=utf-8", (folder/name).read_text("utf-8-sig")]
    assets["/icon.svg"] = ["image/svg+xml", (root/"web/assets/anime/nav-devices.svg").read_text("utf-8-sig")]
    assets["/assets/favicon-48.png"] = ["image/png", base64.b64encode((root/"web/assets/favicon-48.png").read_bytes()).decode("ascii")]
    assets["/diff.js"] = ["text/javascript", (root/"web/features/polish-diff.js").read_text("utf-8-sig")]
    assets["/features/favicon.js"] = ["text/javascript", (root/"web/features/favicon.js").read_text("utf-8-sig")]
    version = fingerprint(json.dumps(assets))[:16]
    assets["/sw.js"][1] = assets["/sw.js"][1].replace("aiko-reader-v1", "aiko-reader-" + version)
    return ((folder/"worker.mjs").read_text("utf-8-sig") + "\nconst STATIC=" + json.dumps(assets) + ";").encode()


def deploy(root, folder, payload, call=cloudflare_api):
    account, token, _ = _validate_credentials(payload, "aiko-reader")
    config_path = folder / "config.json"
    cfg = load_json(config_path, {})
    if cfg and cfg["account"] != account:
        raise ValueError("Đã kết nối tài khoản Cloudflare khác.")
    source = _source(root)
    if not cfg:
        cfg = dict(account=account, owner=secrets.token_hex(32), resource="aiko-reader-"+secrets.token_hex(6))
        save_json(config_path, cfg)
    resource = cfg["resource"]
    domain = call(account, token, "GET", "/workers/subdomain").get("subdomain")
    if not domain or not re.fullmatch("[a-z0-9-]+", domain):
        raise ValueError("Hãy tạo tên miền workers.dev trong Cloudflare trước.")
    if not cfg.get("bucket"):
        call(account, token, "POST", "/r2/buckets", {"name": resource})
        cfg["bucket"] = resource
        save_json(config_path, cfg)
    if not cfg.get("db"):
        cfg["db"] = call(account, token, "POST", "/d1/database", {"name": resource})["uuid"]
        save_json(config_path, cfg)
    schema = (root/"cloudflare/reader/schema.sql").read_text("utf-8-sig")
    for statement in schema.split(";"):
        if statement.strip():
            call(account, token, "POST", f"/d1/database/{cfg['db']}/query", {"sql": statement})
    body, kind = _multipart_worker(source, resource, [
        {"type": "r2_bucket", "name": "BOOKS", "bucket_name": resource},
        {"type": "d1", "name": "DB", "id": cfg["db"]},
        {"type": "secret_text", "name": "OWNER", "text": cfg["owner"]},
    ])
    script = "/workers/scripts/"+resource
    call(account, token, "PUT", script, body, {"Content-Type": kind})
    call(account, token, "POST", script+"/subdomain", {"enabled": True, "previews_enabled": False})
    cfg["url"] = f"https://{resource}.{domain}.workers.dev"
    save_json(config_path, cfg)
    return {"configured": True}


def remote(cfg, book, action, **kwargs):
    if not re.fullmatch(r"https://aiko-reader-[a-f0-9]{12}\.[a-z0-9-]+\.workers\.dev", cfg["url"]):
        raise ValueError("URL Reader không hợp lệ.")
    headers = {"User-Agent": "AikoReader/1.0", "Authorization": "Bearer " + cfg["owner"]}
    if action == "upload":
        data = kwargs["content"]
        headers.update({"Content-Type":"application/octet-stream", "X-Book":book, "X-Hash":kwargs["hash"]})
    else:
        headers["Content-Type"] = "application/json"
        data = json.dumps(dict(book=book, action=action, **kwargs)).encode()
    req = Request(cfg["url"]+"/sync", data=data, headers=headers)
    try:
        with urlopen(req, timeout=30) as res:
            return json.load(res)
    except HTTPError as exc:
        if action in ("allDevices","revokeAll") and exc.code == 400:
            raise ValueError("Hãy cập nhật Worker trong Cài đặt → Aiko Reader để quản lý thiết bị.") from None
        if book == "library" and exc.code == 400:
            raise ValueError("Hãy cập nhật Worker trong Cài đặt → Aiko Reader để dùng QR thư viện.") from None
        if action in ("images","upload","publishImages") and exc.code in (400,404,500):
            raise ValueError("Hãy cập nhật Worker trong Cài đặt → Aiko Reader trước khi đồng bộ ảnh.") from None
        if exc.code == 403:
            body = exc.read(4096)
            if b"error code: 1010" in body.lower():
                raise ValueError("Cloudflare chặn ứng dụng Reader (HTTP 403, mã 1010). Hãy kiểm tra phiên bản Aiko trên PC.") from None
            if "application/json" in (exc.headers or {}).get("Content-Type", ""):
                raise ValueError("Worker từ chối quyền truy cập Reader (HTTP 403). Kiểm tra kết nối trong Cài đặt → Aiko Reader.") from None
            raise ValueError("Không được phép truy cập Reader (HTTP 403). Kiểm tra cấu hình truy cập Cloudflare.") from None
        raise ValueError(f"Reader HTTP {exc.code}. Hãy đồng bộ lại sau.") from None
    except (URLError, TimeoutError):
        raise ValueError("Không kết nối được Reader. Dữ liệu trên máy vẫn được giữ.") from None


def merge(base, local, remote_text):
    if local == base or local == remote_text:
        return remote_text
    if remote_text == base:
        return local
    lines = base.splitlines(True)
    changes = []
    for text in (local, remote_text):
        new = text.splitlines(True)
        for tag, a, b, c, d in difflib.SequenceMatcher(None, lines, new).get_opcodes():
            if tag == "equal" or (a, b, new[c:d]) in changes:
                continue
            if any(max(a, i) < min(b, j) or (a == i and (a == b or i == j))
                   or a < i == j < b or i < a == b < j for i, j, _ in changes):
                return None
            changes.append((a, b, new[c:d]))
    for start, end, value in sorted(changes, reverse=True):
        lines[start:end] = value
    return "".join(lines)


def sync(project, cache, call, safe_file, decision=None):
    raw, translated = project/"raw", project/"translated"
    heads = {}
    after = ""
    while True:
        page = call("list", after=after)["items"]
        heads.update((item["name"], item["rev"]) for item in page)
        if len(page) < 500:
            break
        after = page[-1]["name"]
    result = dict(pushed=0, pulled=[], conflicts=[], skipped=[], more=False)
    cache.mkdir(parents=True, exist_ok=True)
    for name in sorted(p.name for p in translated.glob("*.md") if p.is_file()):
        if decision and name != decision.get("name"):
            continue
        target, source = safe_file(translated, name), safe_file(raw, name)
        entry = cache/(name+".gz")
        if review_path(target).exists() or target.with_suffix(".md.web-backup").exists():
            result["skipped"].append(name)
            continue
        local = target.read_text("utf8")
        if not local.strip():
            continue
        original = source.read_text("utf8") if source.exists() else ""
        old = json.loads(gzip.decompress(entry.read_bytes())) if entry.exists() else {}
        rev = heads.get(name, "")
        if old.get("rev") == rev and old["text"] == local and old["raw"] == fingerprint(original):
            continue
        if result["pushed"] + len(result["pulled"]) >= 20:
            result["more"] = True
            break
        new = local
        cloud = None
        if rev and rev != old.get("rev"):
            cloud = call("get", name=name)
            rev = cloud["rev"]
            new = merge(old.get("text", ""), local, cloud["text"])
            if new is None:
                stamp = fingerprint(local)
                if decision and decision.get("rev") == rev and decision.get("stamp") == stamp and decision.get("choice") in ("pc","mobile"):
                    new = local if decision["choice"] == "pc" else cloud["text"]
                else:
                    result["conflicts"].append(dict(name=name, rev=rev, stamp=stamp))
                    continue
        if not cloud or new != cloud["text"] or original != cloud["raw"]:
            rev = call("save", name=name, base=rev, raw=original, text=new)["rev"]
            result["pushed"] += 1
        if local != new:
            with _write_lock(review_path(target)), _write_lock(target):
                if review_path(target).exists() or target.read_text("utf8") != local:
                    result["skipped"].append(name)
                    continue
                snapshot(target, "edit", new)
                _atomic_text(target, new)
            result["pulled"].append(name)
        tmp = entry.with_suffix(".tmp")
        tmp.write_bytes(gzip.compress(json.dumps(dict(rev=rev, text=new, raw=fingerprint(original)), ensure_ascii=False).encode()))
        tmp.replace(entry)
    return result


def reader_action(routes, project_name, payload):
    if not isinstance(payload, dict):
        raise ValueError("Dữ liệu không hợp lệ.")
    action = payload.get("action")
    folder = Path(os.getenv("LOCALAPPDATA") or Path.home()) / "AikoReader" / fingerprint(str(routes.root.resolve()))[:16]
    path = folder / "config.json"
    if action == "status" and not path.exists():
        return {"configured": False, "enabled": False, "paused": False, "url": ""}
    with _write_lock(path):
        if action == "setup":
            return deploy(routes.root, folder, payload)
        cfg = load_json(path, {})
        books = cfg.setdefault("books", {})
        book = books.get(project_name)
        settings = cfg.get("images", {}).get(project_name, {})
        if action == "status":
            return dict(images=reader_images.options(settings), configured=bool(cfg.get("url")), account=cfg.get("account", ""), enabled=bool(book), paused=cfg.get("paused", {}).get(project_name,False), url=cfg.get("url",""))
        if not cfg.get("url"):
            raise ValueError("Chưa thiết lập Reader.")
        if action == "check":
            # Authenticated, read-only probe that also works before the first book.
            result = remote(cfg, "0" * 32, "devices")
            if not isinstance(result.get("items"), list):
                raise ValueError("Phản hồi Reader không hợp lệ.")
            return {"ok": True}
        if action == "allDevices":
            names = {uid:title for title,uid in books.items()}
            result = remote(cfg, "library", "allDevices")
            for item in result["items"]:
                item["title"] = "Toàn thư viện" if item["book"] == "library" else names.get(item["book"], "Truyện khác")
            return result
        if action == "revokeDevice":
            return remote(cfg, payload["book"], "revoke", id=payload["id"])
        if action == "revokeAll":
            scope = payload.get("scope")
            target = "library" if scope == "all" else book if scope == "book" else None
            if not target or payload.get("confirmed") is not True:
                raise ValueError("Cần xác nhận phạm vi thu hồi.")
            return remote(cfg, target, "revokeAll", confirm=target)
        if not project_name:
            raise ValueError("Chưa chọn truyện.")
        project = routes.safe_project(project_name)
        if not project.is_dir():
            raise ValueError("Chưa chọn truyện.")
        def register(items):
            for start in range(0, len(items), 40):
                remote(cfg, "library", "register", items=items[start:start+40])

        if action in ("enable","imageSettings"):
            if "images" in payload:
                cfg.setdefault("images", {})[project_name] = reader_images.options(payload["images"])
            if action == "imageSettings":
                save_json(path,cfg)
                return {"ok": True}
            new_book = books.get(project_name) or secrets.token_hex(16)
            if cfg.get("personal") and not book:
                register([{"book":new_book, "title":project_name}])
            books[project_name] = new_book
            save_json(path, cfg)
            return {"ok": True}
        if not book:
            raise ValueError("Truyện chưa bật đồng bộ.")
        personal = payload.get("scope") == "library" and action in ("pair", "devices", "revoke")
        if personal and action == "pair":
            register([{"book":uid,"title":title} for title,uid in books.items()])
            cfg["personal"] = True
            save_json(path, cfg)
        scope = "library" if personal else book

        def call(op, **data):
            return remote(cfg, scope, op, **data)
        if action == "pause":
            cfg.setdefault("paused", {})[project_name] = bool(payload.get("paused"))
            save_json(path, cfg)
            return {"ok": True}
        if action == "pair":
            import segno
            title = "Thư viện cá nhân" if personal else project_name[:80]
            link = cfg["url"]+"/#"+scope+"."+call("pair")["code"]+"."+quote(title,safe="").replace(".", "%2E")
            out = io.BytesIO()
            segno.make(link, micro=False).save(out, kind="png", scale=6)
            return {"qr": "data:image/png;base64,"+base64.b64encode(out.getvalue()).decode(), "link":link}
        if action == "devices":
            return call("devices")
        if action == "revoke":
            return call("revoke", id=payload["id"])
        if action in ("sync", "resolve", "compare"):
            if routes.active_project_job and routes.active_project_job(project_name):
                raise ValueError("Hãy chờ tác vụ của truyện hoàn tất.")
            if action == "compare":
                target = routes.safe_file(project/"translated", payload["name"])
                return dict(pc=target.read_text("utf8"), mobile=call("get", name=target.name)["text"])
            result = sync(project, folder/book, call, routes.safe_file, payload if action == "resolve" else None)
            if action == "sync" and not result["more"]:
                try:
                    result["images"] = reader_images.sync_images(project, folder/book, call, settings)
                except (ValueError,OSError) as exc:
                    result["imageError"] = str(exc)
            return result
        raise ValueError("Thao tác Reader không hợp lệ.")
