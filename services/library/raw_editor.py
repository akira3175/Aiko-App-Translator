"""Normalize and safely persist edited raw chapter Markdown."""

from __future__ import annotations

import re
from pathlib import Path

from cores.pronouns.storage import _write_lock
from cores.storage.project import _atomic_text

ZERO_WIDTH_RE = re.compile(r"[\u200B\u200C\u200D\u2060\uFEFF]")
COMBINED_IMAGE_RE = re.compile(
    r"!\[[^\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)|\[img(?:=[^\]]+)?\][^\[\n]+\[/img\]",
    re.IGNORECASE,
)
HEADING_RE = re.compile(r"^(#{1,6})\s+(.+)$")


def _normalize_heading(block: str) -> str:
    match = HEADING_RE.match(block)
    if not match:
        return block
    return f"{match.group(1)} {match.group(2).strip()}"


def format_raw_markdown(content: str) -> str:
    """Apply import-style whitespace and block spacing normalization to raw text."""
    if not isinstance(content, str):
        raise ValueError("Nội dung bản gốc không hợp lệ")
    blocks: list[str] = []
    for raw_line in content.splitlines():
        line = ZERO_WIDTH_RE.sub("", raw_line).strip()
        if not line:
            continue
        cursor = 0
        has_image = False
        for match in COMBINED_IMAGE_RE.finditer(line):
            has_image = True
            before = line[cursor : match.start()].strip()
            if before:
                blocks.append(_normalize_heading(before))
            blocks.append(match.group(0).strip())
            cursor = match.end()
        if not has_image:
            blocks.append(_normalize_heading(line))
        else:
            remainder = line[cursor:].strip()
            if remainder:
                blocks.append(_normalize_heading(remainder))
    if not blocks:
        raise ValueError("Nội dung bản gốc đang trống. Hãy kiểm tra lại trước khi lưu.")
    return "\n\n".join(blocks) + "\n"


def save_raw_chapter(target: Path | str, content: str) -> str:
    """Format raw Markdown and write atomically with a .bak backup."""
    formatted = format_raw_markdown(content)
    target_path = Path(target)
    with _write_lock(target_path):
        _atomic_text(target_path, formatted, backup=True)
    return formatted
