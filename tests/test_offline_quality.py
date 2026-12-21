import tempfile
import unittest
from pathlib import Path

from services.library.repository import safe_file, read_live_utf8
from services.reviews.offline import scan, set_ignored


class OfflineTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.folders = self.root / "raw", self.root / "translated"
        for folder in self.folders:
            folder.mkdir()
        self.name = "v1_c1_s1.md"

    def check_text(self, text, raw="", glossary=""):
        for path, data in zip(self.folders, [raw, text]):
            (path / self.name).write_bytes(data.encode())
        (self.root / "glossary.txt").write_text(glossary, encoding="utf-8")
        return scan(self.root, self.folders, [self.name], safe_file, read_live_utf8)["items"]

    def test_all_categories(self):
        line = "Một đoạn văn dài bất thường được lặp nguyên vẹn trong cùng chương."
        hits = self.check_text(f"{line}\n\n{line}\n“中文\n###END###",
                               "爱丽丝" * 400 + "![a](a.png)", "爱丽丝 = Alice")
        self.assertEqual({h["kind"] for h in hits},
                         {"repeat", "foreign", "image", "term", "short", "punct", "ai"})

    def test_crlf_emoji_and_stable_ignore(self):
        item, = self.check_text("🌙\r\n漢字")
        self.assertEqual((3, 2, "漢字"), (item["start"], item["line"], item["match"]))
        set_ignored(self.root, item["id"], True)
        self.assertTrue(self.check_text("🌙\n漢字")[0]["ignored"])
        self.assertFalse(self.check_text("🌙\n漫画")[0]["ignored"])

    def test_glossary_boundaries_and_markdown(self):
        text = "“Đã xong.” ![图](https://example.com/漢字.png) Alice"
        self.assertEqual([], self.check_text(text, "Snowman Alice 판결 ![图](https://example.com/漢字.png)",
                                             "Snow = Tuyết\nAlice = ALICE\n판 = Pan"))
        self.assertEqual("term", self.check_text("Anna", "Ann", "Ann = An")[0]["kind"])

    def test_validation(self):
        for names in ([], [self.name]*41, ["../a.md"], [None]):
            with self.assertRaises(ValueError):
                scan(self.root, self.folders, names, safe_file, read_live_utf8)
        with self.assertRaises(ValueError):
            set_ignored(self.root, "invalid", True)
