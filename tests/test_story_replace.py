from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from cores.chapters.history import history
from services.library import replacement
from services.library.repository import safe_file, read_live_utf8
from services.library.search import search_chapters
from services.polish_review import create_review


class ReplacementTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.raw, self.translated = self.root/"raw", self.root/"translated"
        self.raw.mkdir()
        self.translated.mkdir()
        self.paths = [self.translated/f"v1_c{i}_s1.md" for i in range(1, 4)]
        self.old = "🌙 Alice Alice ALICE Alice2"
        for path in self.paths:
            path.write_text(self.old, encoding="utf8")
            (self.raw/path.name).write_text("Alice", encoding="utf8")

    def request(self, **data):
        return replacement.batch_replace(self.root, self.translated, safe_file, data)

    def preview(self, **options):
        query = dict(q="Alice", replacement="Alicia", word="1", **options)
        data = search_chapters(self.raw, self.translated, safe_file, read_live_utf8,
                               {k:[v] for k,v in query.items()})
        files = {}
        for hit in data["items"]:
            files.setdefault(hit["name"], dict(version=hit["version"], positions=[]))["positions"].append(hit["position"])
        return dict(action="apply", q=query["q"], replacement=query["replacement"], word=True, files=files)

    def test_selective_history_and_persistent_undo(self):
        body = self.preview(first=self.paths[1].name)
        self.assertEqual(2, len(body["files"]))
        body["files"][self.paths[1].name]["positions"] = [2]
        result = self.request(**body)
        self.assertEqual(self.old, self.paths[0].read_text(encoding="utf8"))
        self.assertEqual("🌙 Alicia Alice ALICE Alice2", self.paths[1].read_text(encoding="utf8"))
        self.assertEqual("🌙 Alicia Alicia Alicia Alice2", self.paths[2].read_text(encoding="utf8"))
        self.assertEqual("Alice", (self.raw/self.paths[1].name).read_text())
        self.assertEqual(1, len(history(self.paths[1])["items"]))
        self.assertEqual(result["batch"], self.request(action="status")["batch"])
        self.request(action="undo", batch=result["batch"])
        self.assertTrue(all(p.read_text(encoding="utf8")==self.old for p in self.paths))
        self.assertIsNone(self.request(action="status")["batch"])

    def test_stale_preview_and_pending_review(self):
        body = self.preview()
        self.paths[-1].write_text("edited")
        with self.assertRaises(ValueError):
            self.request(**body)
        self.assertEqual(self.old, self.paths[0].read_text(encoding="utf8"))
        self.paths[-1].write_text(self.old, encoding="utf8")
        create_review(self.paths[-1], self.old, "proposal")
        with self.assertRaises(ValueError):
            self.request(**body)
        self.assertEqual(self.old, self.paths[0].read_text(encoding="utf8"))

    def test_conflict_blocks_entire_undo(self):
        result = self.request(**self.preview())
        self.paths[-1].write_text("new edit")
        with self.assertRaises(ValueError):
            self.request(action="undo", batch=result["batch"])
        self.assertIn("Alicia", self.paths[0].read_text(encoding="utf8"))
        self.assertEqual("new edit", self.paths[-1].read_text())

    def test_io_failure_rolls_back(self):
        write = replacement._atomic_text
        def fail(path, content):
            if path == self.paths[1]:
                raise OSError("simulated")
            write(path, content)
        with patch.object(replacement, "_atomic_text", fail), self.assertRaises(OSError):
            self.request(**self.preview())
        self.assertTrue(all(p.read_text(encoding="utf8")==self.old for p in self.paths))
        self.assertIsNone(self.request(action="status")["batch"])

    def test_regex_preview_and_apply(self):
        data = search_chapters(self.raw, self.translated, safe_file, read_live_utf8,
                               dict(q=["(Ali)(ce)"], regex=["1"], replacement=["$2-$1"], case=["1"]))
        hit = data["items"][0]
        self.assertEqual("ce-Ali", hit["replacement"])
        self.request(action="apply", q="(Ali)(ce)", regex=True, case=True, replacement="$2-$1",
                     files={hit["name"]:dict(positions=[hit["position"]], version=hit["version"])})
        self.assertEqual("🌙 ce-Ali Alice ALICE Alice2", self.paths[0].read_text(encoding="utf8"))
        for pattern in ("(", "(?=Alice)"):
            with self.assertRaises(ValueError):
                search_chapters(self.raw, self.translated, safe_file, read_live_utf8, dict(q=[pattern], regex=["1"]))

    def test_delete_and_undo(self):
        result = self.request(**{**self.preview(), "replacement":""})
        self.assertEqual("🌙    Alice2", self.paths[0].read_text(encoding="utf8"))
        self.request(action="undo", batch=result["batch"])
        self.assertEqual(self.old, self.paths[0].read_text(encoding="utf8"))
