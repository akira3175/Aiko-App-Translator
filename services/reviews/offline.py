"""Offline checks on saved Markdown. All offsets sent to CodeMirror use UTF-16."""
import hashlib
import re
from collections import Counter
from bisect import bisect_left

from cores.chapters.images import IMAGE_RE
from cores.pronouns.storage import _write_lock
from cores.storage.project import load_json, save_json

FOREIGN = re.compile(r"[\u3400-\u9fff\u3041-\u30ff\uac00-\ud7af]+")
RESIDUE = re.compile(
    r"###(?:START|END|PRONOUNS|GLOSSARY|TRANSLATION|CONTEXT)###|\[\[IMAGE_\d+\]\]|"
    r"^ *(?:\x60{3}json\b|(?:Dưới đây là|Sau đây là) bản dịch\b|Here is (?:the|your) translation\b|"
    r'\{?\s*"(?:pronouns|translation|translated_text|glossary|characters)"\s*:)',
    re.I | re.M)
LINK = re.compile(r"https?://[^\s)]+|`[^`\n]+`")
PAIRS = dict(zip("“‘([{「『《", "”’)]}」』》"))
IGNORE = ".quality-ignored.json"


def _mask(text):
    def blank(match):
        return " " * len(match[0])
    return LINK.sub(blank, IMAGE_RE.sub(blank, text))


def _contains(text, term):
    if term not in text:
        return False
    if re.search(r"[\u3400-\u9fff\u3041-\u30ff]", term):
        return True
    if re.search(r"[가-힣]", term):
        suffix = r"(?:이|가|은|는|을|를|의|에|도|와|과|에게|에서|으로|로|만)?(?!\w)" if len(term) == 1 else ""
        return bool(re.search(r"(?<!\w)" + re.escape(term) + suffix, text))
    return bool(re.search(r"(?<!\w)" + re.escape(term) + r"(?!\w)", text))


def _issues(raw, target, terms):
    clean, source = _mask(target), _mask(raw)
    for match in RESIDUE.finditer(clean):
        yield "ai", "high", "Có thể còn lời dẫn, mã ảnh hoặc dữ liệu AI", *match.span()
    for match in FOREIGN.finditer(clean):
        yield "foreign", "warn", "Còn ký tự Trung, Nhật hoặc Hàn", *match.span()

    seen = set()
    for line in re.finditer(r"[^\n]+", clean):
        normalized = " ".join(line[0].split()).casefold()
        if len(normalized) >= 45 and len(set(normalized)) >= 8:
            if normalized in seen:
                yield "repeat", "warn", "Đoạn văn trùng với đoạn phía trước", *line.span()
            seen.add(normalized)

    opening = {char: [] for char in PAIRS}
    closing = {end: start for start, end in PAIRS.items()}
    quote = None
    for i, char in enumerate(clean):
        if char in opening:
            opening[char].append(i)
        elif char in closing:
            stack = opening[closing[char]]
            if stack:
                stack.pop()
            elif char != "’":
                yield "punct", "hint", f"Không thấy dấu mở {closing[char]}", i, i + 1
        elif char == '"' and (not i or clean[i-1] != "\\"):
            quote = i if quote is None else None
    if quote is not None:
        yield "punct", "hint", 'Dấu ngoặc kép chưa thành cặp', quote, quote + 1
    for char, positions in opening.items():
        for i in positions:
            yield "punct", "hint", f"Không thấy dấu đóng {PAIRS[char]}", i, i + 1

    if not raw:
        return
    missing = Counter(IMAGE_RE.findall(raw)) - Counter(IMAGE_RE.findall(target))
    if missing:
        yield "image", "high", f"Thiếu hoặc thay đổi {sum(missing.values())} ảnh so với bản gốc", 0, min(80, len(target))
    size = len(re.sub(r"\s", "", source))
    if size >= 300 and len(re.sub(r"\s", "", clean)) < size * .45:
        yield "short", "warn", "Bản dịch ngắn hơn 45% độ dài bản gốc (bỏ khoảng trắng)", 0, min(80, len(target))
    folded = clean.casefold()
    for original, expected in terms:
        if _contains(source, original) and not _contains(folded, expected.casefold()):
            pos = clean.find(original)
            start = max(0, pos)
            yield "term", "warn", f"Không thấy bản dịch theo glossary: {original} → {expected}", start, min(
                len(target), start + (len(original) if pos >= 0 else 80)), dict(
                    original=original, expected=expected, retained=pos >= 0)


def scan(project, folders, names, safe_file, read_text):
    if not isinstance(names, list) or not 1 <= len(names) <= 40:
        raise ValueError("Mỗi lượt cần từ 1 đến 40 chương")
    glossary = project / "glossary.txt"
    terms = {}
    if glossary.is_file():
        for line in glossary.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.partition("=")
            if sep and key.strip() and value.strip():
                terms[key.strip()] = value.strip()
    ignored = set(load_json(project / IGNORE, []))
    items, skipped = [], []
    for name in names:
        if not isinstance(name, str):
            raise ValueError("Tên chương không hợp lệ")
        raw_path, target_path = (safe_file(folder, name) for folder in folders)
        if not target_path.is_file():
            skipped.append(name)
            continue
        def read(path):
            return read_text(path).replace("\r\n", "\n").replace("\r", "\n")
        target = read(target_path)
        raw = read(raw_path) if raw_path.is_file() else ""
        occurrences = Counter()
        newlines = [m.start() for m in re.finditer("\n", target)]
        astral = [m.start() for m in re.finditer(r"[\U00010000-\U0010ffff]", target)]
        for kind, level, message, start, end, *details in _issues(raw, target, terms.items()):
            excerpt = target[start:min(end, start + 100)]
            identity = "\0".join([name, kind, message, target[max(0, start-20):end+20]])
            occurrences[identity] += 1
            uid = hashlib.sha256(f"{identity}\0{occurrences[identity]}".encode()).hexdigest()
            offset = start + bisect_left(astral, start)
            items.append(dict(id=uid, name=name, kind=kind, level=level, message=message,
                              start=offset, match=excerpt, ignored=uid in ignored,
                              line=bisect_left(newlines, start) + 1, **(details[0] if details else {})))
    return {"items": items, "skipped": skipped}


def set_ignored(project, uid, ignored):
    if not isinstance(uid, str) or not re.fullmatch("[0-9a-f]{64}", uid) or type(ignored) is not bool:
        raise ValueError("Cảnh báo không hợp lệ")
    path = project / IGNORE
    with _write_lock(path):
        ids = set(load_json(path, []))
        if ignored:
            ids.add(uid)
        else:
            ids.discard(uid)
        save_json(path, sorted(ids))
    return {"ok": True}
