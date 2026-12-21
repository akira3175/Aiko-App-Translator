"""Reverse deltas in a per-chapter archive. Writers hold the chapter lock."""
import gzip
import io
import os
import json
import re
import time
import zipfile
import zlib
from difflib import SequenceMatcher
from pathlib import Path

from cores.pronouns.storage import _write_lock
from cores.storage.project import _atomic_text

LIMIT = 50
CHECKPOINT = 10
KEY = re.compile(r"(\d{16,22})-(edit|auto|polish|translate|retry)\.gz")


def _archive(target):
    return target.parent.parent / ".history" / (target.stem + ".hist")


def _legacy(target):
    folder = target.parent / ".translation-history" / (target.name + ".versions")
    if not folder.is_dir():
        return []
    return sorted((p for p in folder.iterdir() if KEY.fullmatch(p.name)), reverse=True)


def _compress(data):
    return gzip.compress(data.encode("utf-8"), compresslevel=4, mtime=0)


def _encode(base, text):
    full = _compress(text)
    if base is None:
        return "full", full
    # A small edit in one long paragraph can be cheaper as a character splice.
    prefix = len(os.path.commonprefix((base, text)))
    suffix = len(os.path.commonprefix((base[prefix:][::-1], text[prefix:][::-1])))
    splice = _compress(json.dumps([prefix, suffix, text[prefix:len(text) - suffix]],
                                  ensure_ascii=False, separators=(",", ":")))
    if len(splice) < 64:
        return ("splice", splice) if len(splice) < len(full) else ("full", full)
    # Store only replaced lines, indexed in the newer text.
    newer, older = base.splitlines(True), text.splitlines(True)
    changes = [[i, j, "".join(older[a:b])] for tag, i, j, a, b in
               SequenceMatcher(None, newer, older).get_opcodes() if tag != "equal"]
    delta = _compress(json.dumps(changes, ensure_ascii=False, separators=(",", ":")))
    return min((("full", full), ("splice", splice), ("delta", delta)), key=lambda pair: len(pair[1]))


def _decode(base, kind, data):
    value = gzip.decompress(data).decode("utf-8")
    if kind == "full":
        return value
    if kind == "splice" and base is not None:
        prefix, suffix, replacement = json.loads(value)
        return base[:prefix] + replacement + base[len(base) - suffix:]
    if kind != "delta" or base is None:
        raise ValueError("Mốc lịch sử không hợp lệ")
    lines = base.splitlines(True)
    for start, end, replacement in reversed(json.loads(value)):
        lines[start:end] = [replacement]
    return "".join(lines)


def _load(target, key=None, *, index_only=False):
    """Return newest first. A single preview starts at its nearest checkpoint."""
    path = _archive(target)
    try:
        if not path.exists():
            files = _legacy(target)
            if index_only:
                return 0, [(p.name, None, None) for p in files]
            return 0, [(p.name, gzip.decompress(p.read_bytes()).decode("utf-8"), None)
                       for p in files if key is None or p.name == key]
        # Read into memory so an open preview never blocks replacement on Windows.
        with zipfile.ZipFile(io.BytesIO(path.read_bytes())) as archive:
            meta = json.loads(archive.read("index.json"))
            if meta["format"] != 1:
                raise ValueError("Định dạng lịch sử chưa được hỗ trợ")
            items = meta["items"]
            if key is not None:
                stop = next((i for i, item in enumerate(items) if item[0] == key), None)
                if stop is None:
                    return meta["serial"], []
                start = stop
                while start and items[start][1] != "full":
                    start -= 1
                items = items[start:stop + 1]
            rows = []
            base = None
            for name, kind in items:
                if not KEY.fullmatch(name):
                    raise ValueError("Mã phiên bản không hợp lệ")
                if index_only:
                    rows.append((name, None, None))
                    continue
                data = archive.read(name)
                base = _decode(base, kind, data)
                rows.append((name, base, (kind, data)))
            return meta["serial"], rows
    except (zipfile.BadZipFile, EOFError, OSError, zlib.error, KeyError, IndexError,
            TypeError, ValueError) as exc:
        raise ValueError("Không đọc được lịch sử chương. File lịch sử được giữ nguyên.") from exc


def history(target, key=""):
    if key and not KEY.fullmatch(key):
        raise ValueError("Mã phiên bản không hợp lệ")
    _, rows = _load(target, key or None, index_only=not key)
    if key:
        if not rows:
            raise ValueError("Không tìm thấy phiên bản này. Hãy mở lại lịch sử.")
        return {"text": rows[-1][1]}
    return {"items": [{"key": name, "time": int(name.split("-")[0]) // 1000000,
                       "reason": KEY.fullmatch(name)[2]} for name, _, _ in rows]}


def _store(target, serial, rows):
    path = _archive(target)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".hist.tmp")
    index = []
    seen = set()
    base = None
    previous_kept = False
    depth = 0
    try:
        # ZIP is only a directory for independently compressed Gzip records.
        with zipfile.ZipFile(tmp, "w") as archive:
            for name, text, cached in rows:
                if text in seen:
                    previous_kept = False
                    continue
                seen.add(text)
                if base is None or depth >= CHECKPOINT - 1:
                    kind, data = _encode(None, text)
                elif cached and previous_kept and len(index) > 1:
                    kind, data = cached
                elif len(index) == 1 and (serial - 1) % CHECKPOINT == 0:
                    kind, data = _encode(None, text)
                else:
                    kind, data = _encode(base, text)
                depth = 0 if kind == "full" else depth + 1
                archive.writestr(name, data)
                index.append([name, kind])
                base, previous_kept = text, True
                if len(index) >= LIMIT:
                    break
            archive.writestr("index.json", json.dumps({"format": 1, "serial": serial, "items": index}))
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def snapshot(target, reason, replacement=None, *, source=None):
    source = source or target
    if not source.is_file():
        return
    current = source.read_text(encoding="utf-8")
    if current == replacement or not current:
        return
    now = time.time_ns()
    if reason == "auto":
        _, items = _load(target, index_only=True)
        if items and items[0][0].endswith("-auto.gz"):
            elapsed = now - int(items[0][0].split("-")[0])
            if 0 <= elapsed < 60_000_000_000:
                return
    serial, rows = _load(target)
    if rows:
        last = int(rows[0][0].split("-")[0])
        now = max(now, last + 1)
    _store(target, serial + 1, [(f"{now}-{reason}.gz", current, None), *rows])
    # Only retire legacy files after the new archive has been committed.
    for old in _legacy(target):
        old.unlink(missing_ok=True)


def write_translation(path, content, reason="translate", *, expected=None):
    target = Path(path)
    with _write_lock(target):
        if expected is not None:
            current = target.read_text("utf-8") if target.exists() else ""
            if current != expected and current != content:
                raise ValueError("Đã có thay đổi từ thiết bị khác. Bản đang sửa được giữ trong editor. Hãy sao chép trước khi tải lại.")
        snapshot(target, reason, content)
        _atomic_text(target, content)
