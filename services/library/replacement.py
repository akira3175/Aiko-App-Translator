"""Preview-checked replacements with a persistent reverse patch for the latest batch."""
import gzip
import json
import uuid

from cores.chapters.history import snapshot
from cores.pronouns.storage import _write_lock
from cores.storage.project import _atomic_text
from services.polish_review import review_path
from .search import expand, fingerprint, matcher


def _plan(target, selection, matches, replacement, regexp):
    text = target.read_text(encoding="utf-8")
    positions = selection.get("positions")
    if not isinstance(positions, list) or not positions or not all(type(i) is int for i in positions):
        raise ValueError("Vị trí thay thế không hợp lệ.")
    if fingerprint(text) != selection.get("version"):
        raise ValueError(f"{target.name} đã thay đổi. Hãy xem trước lại.")
    wanted = set(positions)
    chunks, reverse = [], []
    cursor = shift = 0
    for match in matches(text):
        a, b = match.span()
        if a not in wanted:
            continue
        wanted.remove(a)
        new = expand(match, replacement, regexp)
        if new == match[0]:
            continue
        chunks.extend([text[cursor:a], new])
        reverse.append([a + shift, len(new), match[0]])
        shift += len(new) - (b - a)
        cursor = b
    if wanted:
        raise ValueError(f"Kết quả trong {target.name} không còn khớp. Hãy tìm lại.")
    updated = "".join(chunks) + text[cursor:]
    if not updated.strip():
        raise ValueError(f"Thao tác sẽ xóa toàn bộ nội dung {target.name}.")
    return updated, dict(before=fingerprint(text), after=fingerprint(updated), reverse=reverse)


def _restore(text, record):
    chunks = []
    cursor = 0
    for start, length, old in record["reverse"]:
        chunks.extend([text[cursor:start], old])
        cursor = start + length
    original = "".join(chunks) + text[cursor:]
    if fingerprint(original) != record["before"]:
        raise ValueError("Dữ liệu hoàn tác không khớp.")
    return original


def _checked(target, expected):
    if review_path(target).exists():
        raise ValueError(f"{target.name} đang chờ duyệt hiệu đính.")
    text = target.read_text(encoding="utf-8")
    if fingerprint(text) != expected:
        raise ValueError(f"{target.name} đã thay đổi. Không ghi đè nội dung mới.")
    return text


def _write(target, expected, new):
    with _write_lock(review_path(target)), _write_lock(target):
        _checked(target, expected)
        snapshot(target, "edit", new)
        _atomic_text(target, new)


def _save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(gzip.compress(json.dumps(data, ensure_ascii=False).encode("utf-8")))
    tmp.replace(path)


def batch_replace(root, translated, safe_file, body):
    if not isinstance(body, dict) or not root.is_dir():
        raise ValueError("Yêu cầu không hợp lệ.")
    path = root / ".history" / "replace.json.gz"
    action = body.get("action")
    if action == "status" and not path.exists():
        return {"batch": None}
    with _write_lock(path):
        previous = json.loads(gzip.decompress(path.read_bytes())) if path.exists() else None
        if action == "status":
            return {"batch": previous["id"] if previous else None,
                    "names": list(previous["files"]) if previous else []}
        if body.get("batch") != (previous["id"] if previous else None):
            raise ValueError("Đợt gần nhất đã thay đổi. Hãy mở lại tìm kiếm.")
        changes = {}
        if action == "undo" and previous:
            for name, record in previous["files"].items():
                target = safe_file(translated, name)
                text = target.read_text(encoding="utf-8")
                if fingerprint(text) == record["before"]:
                    continue
                _checked(target, record["after"])
                changes[target] = (text, _restore(text, record))
        elif action == "apply":
            if previous and previous.get("pending"):
                raise ValueError("Đợt trước bị gián đoạn. Hãy hoàn tác trước.")
            regexp = body.get("regex") is True
            matches = matcher(body.get("q"), body.get("case") is True, body.get("word") is True, regexp)
            replacement = body.get("replacement")
            files = body.get("files")
            if not isinstance(replacement, str) or len(replacement) > 500 or not isinstance(files, dict):
                raise ValueError("Dữ liệu thay thế không hợp lệ.")
            journal = {"id": uuid.uuid4().hex, "files": {}, "pending": True}
            for name, selection in files.items():
                if not isinstance(selection, dict):
                    raise ValueError("Lựa chọn không hợp lệ.")
                target = safe_file(translated, name)
                new, record = _plan(target, selection, matches, replacement, regexp)
                if record["reverse"]:
                    changes[target] = (_checked(target, record["before"]), new)
                    journal["files"][name] = record
            if not changes:
                raise ValueError("Không có nội dung cần thay đổi.")
            _save(path, journal)
        else:
            raise ValueError("Không có đợt thay thế để hoàn tác.")

        written = []
        try:
            for target, (old, new) in changes.items():
                _write(target, fingerprint(old), new)
                written.append(target)
            if action == "apply":
                journal["pending"] = False
                _save(path, journal)
            else:
                path.unlink()
        except Exception:
            for target in reversed(written):
                old, new = changes[target]
                _write(target, fingerprint(new), old)
            if action == "apply":
                if previous:
                    _save(path, previous)
                else:
                    path.unlink(missing_ok=True)
            raise
        return {"names": [p.name for p in changes], "batch": journal["id"] if action == "apply" else None}
