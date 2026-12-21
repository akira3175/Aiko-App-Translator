import gzip
import json
import zipfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cores.chapters.history import history, write_translation
from services.polish_review import create_review, change_review, save_translation


class HistoryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.target = self.root / "translated" / "v1_c1_s1.md"
        self.target.parent.mkdir()
        self.archive = self.root / ".history" / "v1_c1_s1.hist"
        self.target.write_text("Gốc", encoding="utf-8")

    def versions(self):
        return [history(self.target, item["key"])["text"] for item in history(self.target)["items"]]

    def test_group_auto_and_bound_history(self):
        with patch("cores.chapters.history.time.time_ns", side_effect=[
            1800000000000000000, 1800000001000000000, 1800000060000000000
        ]):
            for text in ("a", "b", "c"):
                save_translation(self.target, text, True)
        self.assertEqual(["b", "Gốc"], self.versions())
        with patch("cores.chapters.history.LIMIT", 2), patch("cores.chapters.history.time.time_ns", return_value=1800000000000000000):
            write_translation(self.target, "d")
        self.assertEqual(["c", "b"], self.versions())

    def test_review_only_records_acceptance(self):
        session = create_review(self.target, "Gốc", "Đã sửa")
        self.assertEqual([], self.versions())
        change_review(self.target, dict(session, action="accept"))
        self.assertEqual(["Gốc"], self.versions())

    def test_failed_snapshot_preserves_chapter(self):
        with patch("cores.chapters.history.gzip.compress", side_effect=OSError):
            with self.assertRaises(OSError):
                save_translation(self.target, "new")
        self.assertEqual("Gốc", self.target.read_text(encoding="utf-8"))

    def test_reverse_deltas_checkpoints_retention_and_duplicate_restore(self):
        body = "".join(f"Chương {i} — bầu trời 🌙\n\n" for i in range(120))
        texts = [body + str(i) for i in range(56)]
        self.target.write_text(texts[0], encoding="utf-8")
        for text in texts[1:]:
            save_translation(self.target, text)
        self.assertEqual(texts[-2:-52:-1], self.versions())
        self.assertEqual([self.archive], list(self.archive.parent.iterdir()))
        with zipfile.ZipFile(self.archive) as archive:
            items = json.loads(archive.read("index.json"))["items"]
            self.assertEqual("full", items[0][1])
            self.assertIn("splice", [kind for _, kind in items])
            for i in range(len(items) - 9):
                self.assertIn("full", [kind for _, kind in items[i:i+10]])
        save_translation(self.target, texts[44])
        save_translation(self.target, "new")
        expected = [texts[44]] + [text for text in reversed(texts[-50:]) if text != texts[44]]
        self.assertEqual(expected, self.versions())

    def test_multi_line_delta_and_full_rewrite(self):
        body = "".join(f"Dòng số {i}\n" for i in range(200))
        revised = "🌙\n" + body.replace("số 33\n", "mới\n").replace("Dòng số 155\n", "") + "kết"
        self.target.write_text(body, encoding="utf-8")
        for text in (revised, "dịch lại", "xong"):
            save_translation(self.target, text)
        self.assertEqual(["dịch lại", revised, body], self.versions())
        with zipfile.ZipFile(self.archive) as archive:
            items = json.loads(archive.read("index.json"))["items"]
            self.assertEqual(["full", "full", "delta"], [kind for _, kind in items])

    def test_legacy_migration_is_lazy_and_atomic(self):
        folder = self.target.parent / ".translation-history" / (self.target.name + ".versions")
        folder.mkdir(parents=True)
        old = folder / "1700000000000000000-edit.gz"
        old.write_bytes(gzip.compress("Bản cũ".encode()))
        self.assertEqual(["Bản cũ"], self.versions())
        save_translation(self.target, "Gốc")
        self.assertFalse(self.archive.exists())
        with patch.object(Path, "replace", side_effect=OSError):
            with self.assertRaises(OSError):
                save_translation(self.target, "Bản mới")
        self.assertTrue(old.exists())
        save_translation(self.target, "Bản mới")
        self.assertFalse(old.exists())
        self.assertEqual(["Gốc", "Bản cũ"], self.versions())
        self.assertEqual("Bản cũ", history(self.target, old.name)["text"])

    def test_corrupt_history_never_overwrites_chapter(self):
        self.archive.parent.mkdir()
        self.archive.write_bytes(b"broken")
        with self.assertRaises(ValueError):
            save_translation(self.target, "changed")
        self.assertEqual(b"broken", self.archive.read_bytes())
        self.assertEqual("Gốc", self.target.read_text(encoding="utf-8"))
