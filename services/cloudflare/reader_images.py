"""Build a private Reader image catalogue without changing chapter Markdown."""
import hashlib
import re
from urllib.parse import urlsplit

from cores.storage.project import load_json, save_json
from services.library.image_shelf import image_folder, project_r2_image_map

MIMES = {"png":"image/png", "jpg":"image/jpeg", "jpeg":"image/jpeg", "gif":"image/gif",
         "webp":"image/webp", "avif":"image/avif", "svg":"image/svg+xml"}
LOCAL = re.compile(r"!\[[^\]\n]*\]\((?:\.\./)?image/([\w.-]+)\)")
REMOTE = re.compile(r"!\[[^\]\n]*\]\((https://[^\s)]+)\)|\[img(?:=[^\]]+)?\](https://[^\s\[]+)\[/img\]", re.I)


def options(data):
    if not isinstance(data, dict):
        raise ValueError("Tùy chọn ảnh không hợp lệ.")
    scope = data.get("scope", "used")
    if scope not in ("used", "all", "off"):
        raise ValueError("Phạm vi đồng bộ ảnh không hợp lệ.")
    return {"scope":scope, "reuse":data.get("reuse", True) is True}


def _stamp(path):
    stat = path.stat()
    return [stat.st_size, stat.st_mtime_ns]


def sync_images(project, cache, call, settings):
    settings = options(settings)
    path = cache / "images.json"
    old = load_json(path, {})
    entries, files, links, refs, web = [], {}, {}, {}, {}
    skipped = []
    scope = settings["scope"]
    if scope != "off":
        for target in sorted((project/"translated").glob("*.md")):
            if not target.is_file() or target.is_symlink():
                continue
            for chapter in (target, project/"raw"/target.name):
                if not chapter.is_file() or chapter.is_symlink():
                    continue
                key = chapter.relative_to(project).as_posix()
                record = old.get("refs", {}).get(key, {})
                stamp = _stamp(chapter)
                if record.get("stamp") != stamp:
                    text = chapter.read_text(encoding="utf8")
                    record = dict(stamp=stamp, local=sorted(set(LOCAL.findall(text))),
                                  remote=sorted({a or b for a,b in REMOTE.findall(text)}))
                refs[key] = record
                for name in record["local"]:
                    links.setdefault(name,set()).add(target.name)
                for url in record["remote"]:
                    web.setdefault(url,set()).add(target.name)
        folder = image_folder(project)
        if scope == "all" and folder.is_dir():
            for file in folder.iterdir():
                if file.suffix.lower()[1:] in MIMES and re.fullmatch(r"[\w.-]+",file.name):
                    links.setdefault(file.name,set())
        urls = project_r2_image_map(project) if settings["reuse"] and links else {}
        for name, chapters in sorted(links.items()):
            file = folder/name
            mime = MIMES.get(file.suffix.lower()[1:])
            if not mime or not file.is_file() or file.is_symlink() or file.resolve().parent != folder.resolve():
                skipped.append(name)
                continue
            stamp = _stamp(file)
            prior = old.get("files", {}).get(name, {})
            url = urls.get(name,"")
            if not url.startswith("https://") or urlsplit(url).query or urlsplit(url).username:
                url = ""
            if not url and stamp[0] > 32*1024*1024:
                skipped.append(name)
                continue
            digest = prior.get("hash") if prior.get("stamp")==stamp else None
            if not digest:
                digest = hashlib.sha256(file.read_bytes()).hexdigest()
            # A cached publication URL can refer to an older file of the same name.
            if url and prior.get("publication")==url and prior.get("published_hash")!=digest:
                url = ""
            files[name] = dict(stamp=stamp, hash=digest, publication=url or prior.get("publication",""),
                               published_hash=digest if url else prior.get("published_hash"))
            entries.append(dict(name=name, mime=mime, hash=digest, url=url, chapters=sorted(chapters)))
        for url, chapters in sorted(web.items()):
            entries.append(dict(name=url, url=url, chapters=sorted(chapters)))
    info = {"count":len(entries), "uploaded":0, "missing":skipped,
            "reused":sum(1 for item in entries if "hash" in item and item.get("url"))}
    if not entries and not old.get("items") and not old.get("pending"):
        return info
    if entries != old.get("items") or old.get("pending"):
        current = call("images")["items"]
        sent = {item["hash"] for item in current if not item.get("url")}
        sent.update(old.get("pending", []))
        pending = set(old.get("pending", []))
        for item in entries:
            if item.get("url") or item["hash"] in sent:
                continue
            data = (folder/item["name"]).read_bytes()
            if hashlib.sha256(data).hexdigest()!=item["hash"]:
                raise ValueError("Ảnh đang thay đổi. Hãy đồng bộ lại.")
            call("upload", hash=item["hash"], content=data)
            sent.add(item["hash"])
            pending.add(item["hash"])
            save_json(path,dict(old,pending=sorted(pending)))
            info["uploaded"] += 1
        if entries != current:
            call("publishImages",items=entries)
    index = dict(items=entries, files=files, refs=refs)
    if index != old:
        save_json(path,index)
    return info
