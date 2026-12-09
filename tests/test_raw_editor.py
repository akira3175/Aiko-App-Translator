import tempfile
import unittest
from pathlib import Path

from services.library.raw_editor import format_raw_markdown, save_raw_chapter
from services.library.repository import chapters


class RawEditorTests(unittest.TestCase):
    def test_format_raw_markdown_cleans_whitespace_and_spacing(self):
        raw = (
            "\ufeff\u200b   #   第一章   開端  \n"
            "\u3000\u3000\t  第一段正文。\u200c\n\n\n\n"
            "\u2060\u3000第二段正文。  \n"
            "  #not-a-heading  \n"
            "###\t小節  \n"
        )
        formatted = format_raw_markdown(raw)
        self.assertEqual(
            "# 第一章   開端\n\n"
            "第一段正文。\n\n"
            "第二段正文。\n\n"
            "#not-a-heading\n\n"
            "### 小節\n",
            formatted,
        )

    def test_format_raw_markdown_splits_inline_images_and_preserves_plain_first_line(self):
        raw = (
            "  Plain opening without hash  \n"
            "前文![img1](../image/pic1.png)後文[img]https://example.com/a.jpg[/img]末尾"
        )
        formatted = format_raw_markdown(raw)
        self.assertEqual(
            "Plain opening without hash\n\n"
            "前文\n\n"
            "![img1](../image/pic1.png)\n\n"
            "後文\n\n"
            "[img]https://example.com/a.jpg[/img]\n\n"
            "末尾\n",
            formatted,
        )

    def test_format_raw_markdown_rejects_empty_or_non_string(self):
        for bad in ("", "   \n\u3000\u200b\ufeff\n\t "):
            with self.subTest(bad=repr(bad)), self.assertRaises(ValueError):
                format_raw_markdown(bad)
        with self.assertRaises(ValueError):
            format_raw_markdown(None)

    def test_save_raw_chapter_writes_bak_and_updates_chapter_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            library = Path(directory)
            project = library / "Truyện mẫu"
            raw_dir = project / "raw"
            (project / "translated").mkdir(parents=True)
            raw_dir.mkdir()
            target = raw_dir / "v1_c1_s1.md"
            target.write_text("# Old Title\n\nOld text\n", encoding="utf-8")

            before = chapters(library, "Truyện mẫu")
            self.assertEqual("Old Title", before[0]["title"])

            formatted = save_raw_chapter(
                target,
                "\u3000#   New Title\n\u3000\u200bUpdated paragraph one\n\n\nUpdated two",
            )
            self.assertEqual(
                "# New Title\n\nUpdated paragraph one\n\nUpdated two\n",
                formatted,
            )
            self.assertEqual(formatted, target.read_text(encoding="utf-8"))
            self.assertEqual(
                "# Old Title\n\nOld text\n",
                target.with_name("v1_c1_s1.md.bak").read_text(encoding="utf-8"),
            )

            after = chapters(library, "Truyện mẫu")
            self.assertEqual("New Title", after[0]["title"])
            self.assertGreater(after[0]["words"], before[0]["words"])


if __name__ == "__main__":
    unittest.main()
