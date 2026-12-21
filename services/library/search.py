"""Paged chapter search. Offsets use JavaScript UTF-16 units."""

import re
from hashlib import sha256
import unicodedata

from .repository import chapter_key


def fingerprint(text):
    return sha256(text.encode("utf-8")).hexdigest()


def matcher(term, case=False, word=False, regexp=False):
    if not isinstance(term, str) or not term or len(term) > 200:
        raise ValueError("Nhập từ cần tìm (tối đa 200 ký tự).")
    if regexp:
        try:
            import regex
        except ImportError:
            raise ValueError("Cần cài gói regex trong requirements-portable.txt để dùng Regex.") from None
        try:
            pattern = regex.compile(term, 0 if case else regex.I)
        except regex.error as exc:
            raise ValueError(f"Regex không hợp lệ: {exc}") from exc
        if pattern.flags & regex.REVERSE:
            raise ValueError("Không hỗ trợ tìm ngược bằng Regex.")
    else:
        pattern = re.compile(re.escape(term), 0 if case else re.IGNORECASE)

    def word_char(char):
        return char == "_" or unicodedata.category(char)[0] in "LNM"

    def matches(text, offset=0):
        try:
            for match in pattern.finditer(text, offset, **({"timeout": .25} if regexp else {})):
                start, end = match.span()
                if start == end:
                    raise ValueError("Regex cần khớp ít nhất một ký tự.")
                if word and ((start and word_char(text[start-1])) or (end < len(text) and word_char(text[end]))):
                    continue
                yield match
        except TimeoutError:
            raise ValueError("Regex chạy quá lâu. Hãy rút gọn biểu thức.") from None
    return matches


def expand(match, replacement, regexp):
    if not regexp:
        return replacement

    def group(token):
        key = token[0][1:]
        if key == "$":
            return "$"
        try:
            return match.group(int(key)) or ""
        except IndexError:
            raise ValueError("Không có nhóm $%s trong Regex." % key) from None
    return re.sub(r"\$(?:\$|[0-9]{1,2})", group, replacement)


def search_chapters(raw, translated, safe_file, read_text, query):
    term = query.get("q", [""])[0].strip()
    scope = query.get("scope", ["target"])[0]
    if not term or len(term) > 200:
        raise ValueError("Nhập từ cần tìm (tối đa 200 ký tự).")
    if scope not in ("source", "target", "both"):
        raise ValueError("Phạm vi tìm kiếm không hợp lệ.")
    try:
        file_index, offset = map(int, query.get("cursor", ["0:0"])[0].split(":"))
        if file_index < 0 or offset < 0:
            raise ValueError()
    except ValueError:
        raise ValueError("Vị trí tìm kiếm không hợp lệ.") from None
    folders = [("source", raw), ("target", translated)]
    names = sorted({p.name for _, folder in folders for p in folder.glob("*.md")}, key=chapter_key)
    first, last = (query.get(key, [""])[0] for key in ("first", "last"))
    if first or last:
        if (first and first not in names) or (last and last not in names):
            raise ValueError("Phạm vi chương đã thay đổi. Hãy tải lại truyện.")
        names = names[names.index(first) if first else 0:names.index(last)+1 if last else None]
        if not names:
            raise ValueError("Chương bắt đầu phải đứng trước chương kết thúc.")
    files = [(name, kind, folder) for name in names for kind, folder in folders
             if scope in (kind, "both") and (folder / name).is_file()]
    regexp = query.get("regex", ["0"])[0] == "1"
    matches = matcher(term, query.get("case", ["0"])[0] == "1", query.get("word", ["0"])[0] == "1", regexp)
    replacement = query.get("replacement", [""])[0]
    items = []
    scanned = 0
    while file_index < len(files) and scanned < 20:
        name, kind, folder = files[file_index]
        text = read_text(safe_file(folder, name)).replace("\r\n", "\n").replace("\r", "\n")
        title = next((line.lstrip("# ") for line in text.splitlines() if line.strip()), name)[:180]
        version = fingerprint(text)
        for match in matches(text, offset):
            start, end = match.span()
            items.append({"name": name, "kind": kind, "title": title,
                          "position": start, "version": version, "replacement": expand(match, replacement, regexp),
                          "start": len(text[:start].encode("utf-16-le")) // 2,
                          "end": len(text[:end].encode("utf-16-le")) // 2,
                          "match": match.group(), "before": text[max(0, start - 65):start],
                          "after": text[end:end + 85]})
            if len(items) == 100:
                return {"items": items, "next": f"{file_index}:{end}"}
        file_index += 1
        offset = 0
        scanned += 1
    return {"items": items, "next": f"{file_index}:0" if file_index < len(files) else None}
