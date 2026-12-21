import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from server.routes.projects import ProjectRoutes
from services.importing.chapters import create_preview, cancel
from services.polish_review import create_review, load_review


class _Handler:
    def __init__(self, body=None):
        self.request_body = body or {}
        self.responses = []
        self.headers = {}
        self.rfile = io.BytesIO()

    def body(self):
        return self.request_body

    def json_response(self, payload, status=200):
        self.responses.append((status, payload))

    def download_response(self, body, content_type, filename):
        self.responses.append((200, (body, content_type, filename)))


class ProjectRouteTests(unittest.TestCase):
    def test_offline_scan_ignore_and_undo(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "Demo").mkdir()
            routes = self._routes(root)
            (root / "translated" / "c.md").write_text("Chữ 中文", encoding="utf-8")

            def request(action, body):
                h = _Handler(body)
                routes.handle_post(h, "/api/quality/" + action, {"project": ["Demo"]})
                self.assertEqual(200, h.responses[-1][0])
                return h.responses[-1][1]

            data = {"names": ["c.md", "missing.md"]}
            initial = request("scan", data)
            self.assertEqual(["missing.md"], initial["skipped"])
            item, = initial["items"]
            self.assertFalse(item["ignored"])
            for status in (True, False):
                request("ignore", {"id": item["id"], "ignored": status})
                self.assertEqual(status, request("scan", data)["items"][0]["ignored"])

    def test_history_after_editor_saves(self):
        with tempfile.TemporaryDirectory() as directory:
            routes = self._routes(Path(directory))
            query = {"project": ["Demo"]}
            for text in ("Một", "Hai", "Hai"):
                h = _Handler({"translated": text})
                routes.handle_post(h, "/api/chapter/c.md", query)
                self.assertEqual(200, h.responses[-1][0])
            url = "/api/translation-history/c.md"
            routes.handle_get(h, url, query)
            item, = h.responses[-1][1]["items"]
            self.assertEqual("edit", item["reason"])
            routes.handle_get(h, url, dict(query, version=[item["key"]]))
            self.assertEqual({"text": "Một"}, h.responses[-1][1])
            routes.handle_get(h, url, dict(query, version=["../c.md"]))
            self.assertEqual(400, h.responses[-1][0])

    def test_ai_import_preview_passes_method_to_service(self):
        with tempfile.TemporaryDirectory() as directory:
            calls = []
            def preview(project, fmt, limit, content, **kwargs):
                calls.append((project, fmt, limit, b''.join(content), kwargs))
                return {'token': 'ai-preview'}
            routes = self._routes(Path(directory), import_preview=preview)
            handler = _Handler()
            handler.headers = {'Content-Length': '4'}
            handler.rfile = io.BytesIO(b'text')
            routes.handle_post(handler, '/api/chapters/import-preview', {
                'project': ['Demo'], 'format': ['txt'], 'split_method': ['ai']})
            self.assertEqual(200, handler.responses[-1][0])
            self.assertEqual([('Demo', 'txt', 5000, b'text', {'split_method': 'ai'})], calls)

    def test_new_project_uses_ai_splitter_when_requested(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            routes = self._routes(root)
            handler = _Handler()
            handler.headers = {'Content-Length': '4'}
            handler.rfile = io.BytesIO(b'text')
            def split(source, volume, base, **kwargs):
                self.assertEqual('text', Path(source).read_text())
                raw = Path(kwargs['project_dir']) / 'raw'
                raw.mkdir()
                (raw / 'v1_c0_s1.md').write_text('# Heading\n\nBody')
                return {'chapters': 1, 'segments': 1, 'split_method': 'ai'}
            with patch('split.ai_txt.split_txt_with_ai', side_effect=split) as mocked:
                routes.handle_post(handler, '/api/projects', {
                    'name': ['Demo'], 'format': ['txt'], 'split_method': ['ai']})
            self.assertEqual(201, handler.responses[-1][0], handler.responses)
            self.assertEqual(1, mocked.call_count)
            self.assertFalse((root / 'Demo' / '.import.txt').exists())

    def test_large_upload_streams_through_create_and_preview(self):
        size = 301 * 1024 * 1024 + 7

        class Stream:
            remaining = size

            def read(stream, count):
                self.assertLessEqual(count, 1024 * 1024)
                count = min(count, stream.remaining)
                stream.remaining -= count
                return b'x' * count

        def split(source, _volume, _base, *, project_dir, **_kwargs):
            self.assertEqual(Path(source).stat().st_size, size)
            raw = Path(project_dir) / 'raw'
            raw.mkdir()
            (raw / 'v0_c0_s1.md').write_text('# Chapter\n\nContent', encoding='utf-8')
            return {'chapters': 1, 'segments': 1, 'metrics': ['words']}

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)

            def preview(project, fmt, limit, content):
                return create_preview(project, root / project, root / project / 'raw',
                                      root / '.runtime', fmt, limit, content, splitter=split)

            routes = self._routes(root, import_preview=preview)
            for endpoint in ('/api/projects', '/api/chapters/import-preview'):
                with self.subTest(endpoint=endpoint):
                    handler = _Handler()
                    handler.headers = {'Content-Length': str(size)}
                    handler.rfile = Stream()
                    with patch('split.chapter_splitter_novelpia_md.split_epub_to_md', side_effect=split):
                        routes.handle_post(handler, endpoint, {'name': ['Demo'], 'project': ['Demo']})
                    status, result = handler.responses[-1]
                    self.assertIn(status, (200, 201), result)
                    self.assertEqual(handler.rfile.remaining, 0)
                    if 'token' in result:
                        cancel(result['token'])
            self.assertFalse((root / 'Demo' / '.import.epub').exists())

    def test_interrupted_upload_cleans_project_and_preview(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)

            def preview(project, fmt, limit, content):
                return create_preview(project, root / project, root / project / 'raw',
                                      root / '.runtime', fmt, limit, content)

            routes = self._routes(root, import_preview=preview)
            for endpoint in ('/api/projects', '/api/chapters/import-preview'):
                handler = _Handler()
                handler.headers = {'Content-Length': '100'}
                handler.rfile = io.BytesIO(b'incomplete')
                routes.handle_post(handler, endpoint, {'name': ['Demo'], 'project': ['Demo']})
                self.assertEqual(handler.responses[-1][0], 400)
                self.assertFalse((root / 'Demo').exists())
                self.assertEqual(list((root / '.runtime' / 'chapter-imports').glob('*')), [])

    def test_rejects_empty_or_invalid_upload_length(self):
        for length in ('0', '-1', 'invalid'):
            handler = _Handler()
            handler.headers = {'Content-Length': length}
            with self.subTest(length=length), self.assertRaises(ValueError):
                ProjectRoutes._upload_body(handler)

    def _routes(self, root, **overrides):
        translated = root / "translated"
        translated.mkdir(exist_ok=True)
        values = {
            "root": root,
            "library": root,
            "projects": lambda: [{"name": "Demo"}],
            "chapters": lambda _project: [
                {"name": "v1_c1_s1.md", "translated": True}
            ],
            "project_folders": lambda _project: (root / "raw", translated),
            "safe_project": lambda name: root / name,
            "validate_project_name": lambda name: name,
            "safe_file": lambda folder, name: folder / name,
            "safe_image": lambda _project, name: root / "image" / name,
            "read_text": lambda path: path.read_text(encoding="utf-8"),
            "chapter_images": lambda _project, _text: [],
            "word_count": lambda path: len(path.read_text(encoding="utf-8").split()),
            "export_book": lambda _project, _options: (b"book", "text/plain", "book.txt"),
            "import_preview": lambda *_args: {"token": "preview"},
            "import_confirm": lambda *_args: {"ok": True},
            "import_cancel": lambda _token: {"ok": True},
        }
        values.update(overrides)
        return ProjectRoutes(**values)

    def test_get_projects_and_chapters(self):
        with tempfile.TemporaryDirectory() as directory:
            routes = self._routes(Path(directory))
            handler = _Handler()

            self.assertTrue(routes.handle_get(handler, "/api/projects", {}))
            self.assertTrue(
                routes.handle_get(
                    handler, "/api/chapters", {"project": ["Demo"]}
                )
            )

        self.assertEqual("Demo", handler.responses[0][1]["items"][0]["name"])
        self.assertEqual(1, handler.responses[1][1]["translated"])

    def test_post_chapter_saves_translation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            routes = self._routes(root)
            handler = _Handler({"translated": "xin chào thế giới"})

            handled = routes.handle_post(
                handler,
                "/api/chapter/v1_c1_s1.md",
                {"project": ["Demo"]},
            )

            self.assertTrue(handled)
            self.assertEqual(4, handler.responses[0][1]["words"])
            self.assertEqual(
                "xin chào thế giới",
                (root / "translated" / "v1_c1_s1.md").read_text(encoding="utf-8"),
            )

    def test_unknown_route_is_left_for_next_dispatcher(self):
        with tempfile.TemporaryDirectory() as directory:
            routes = self._routes(Path(directory))
            self.assertFalse(routes.handle_get(_Handler(), "/api/settings", {}))
            self.assertFalse(routes.handle_post(_Handler(), "/api/jobs", {}))

    def test_chapter_exposes_review_and_accept_endpoint_saves_it(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            routes = self._routes(root)
            name = "v1_c1_s1.md"
            target = root / "translated" / name
            target.write_text("# Cũ\n", encoding="utf-8")
            review = create_review(target, "# Cũ\n", "# Mới\n")
            handler = _Handler()
            routes.handle_get(handler, "/api/chapter/" + name, {"project": ["Demo"]})
            self.assertEqual(review, handler.responses[-1][1]["polish_review"])
            self.assertEqual("# Cũ\n", handler.responses[-1][1]["translated"])
            handler = _Handler({"id": review["id"], "revision": 0, "action": "accept", "values": review["values"]})
            self.assertTrue(routes.handle_post(handler, "/api/polish-review/" + name, {"project": ["Demo"]}))
            self.assertEqual(200, handler.responses[-1][0])
            self.assertEqual("# Mới\n", target.read_text(encoding="utf-8"))
            self.assertIsNone(load_review(target))

    def test_review_endpoint_returns_conflict_for_stale_session(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            routes = self._routes(root)
            target = root / "translated" / "v1_c1_s1.md"
            target.write_text("Cũ", encoding="utf-8")
            create_review(target, "Cũ", "Mới")
            handler = _Handler({"id": "stale", "revision": 0, "action": "discard"})
            routes.handle_post(handler, "/api/polish-review/v1_c1_s1.md", {"project": ["Demo"]})
            self.assertEqual(409, handler.responses[-1][0])
            self.assertIsNotNone(load_review(target))

    def test_post_chapter_saves_formatted_raw_with_backup(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            project = root / "Demo"
            raw_dir = project / "raw"
            translated_dir = project / "translated"
            raw_dir.mkdir(parents=True)
            translated_dir.mkdir()
            raw_target = raw_dir / "v1_c1_s1.md"
            raw_target.write_text("# 旧标题\n\n旧内容\n", encoding="utf-8")
            (translated_dir / "v1_c1_s1.md").write_text(
                "# Tiêu đề cũ\n\nNội dung bản dịch đã dài hơn 10 byte\n",
                encoding="utf-8",
            )
            (project / "image").mkdir()
            (project / "image" / "pic.png").write_bytes(b"png")

            routes = self._routes(
                root,
                project_folders=lambda _project: (raw_dir, translated_dir),
                safe_project=lambda name: root / name,
                chapter_images=lambda _project, text: (
                    [{"id": "pic", "url": "/api/image/pic.png?project=Demo"}]
                    if "pic.png" in text
                    else []
                ),
            )
            handler = _Handler(
                {
                    "raw": "\ufeff\u3000#   新标题\n\u3000\u200b第一段![img](../image/pic.png)第二段\n\n\n"
                }
            )

            handled = routes.handle_post(
                handler, "/api/chapter/v1_c1_s1.md", {"project": ["Demo"]}
            )

            self.assertTrue(handled)
            status, payload = handler.responses[-1]
            self.assertEqual(200, status, payload)
            expected = "# 新标题\n\n第一段\n\n![img](../image/pic.png)\n\n第二段\n"
            self.assertEqual(expected, payload["raw"])
            self.assertEqual(expected, raw_target.read_text(encoding="utf-8"))
            self.assertEqual(
                "# 旧标题\n\n旧内容\n",
                raw_target.with_name("v1_c1_s1.md.bak").read_text(encoding="utf-8"),
            )
            self.assertEqual(True, payload["has_translation"])
            self.assertEqual(1, len(payload["images"]))
            self.assertGreater(payload["words"], 0)

    def test_post_chapter_raw_rejects_empty_missing_and_active_job(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            project = root / "Demo"
            raw_dir = project / "raw"
            translated_dir = project / "translated"
            raw_dir.mkdir(parents=True)
            translated_dir.mkdir()
            (raw_dir / "v1_c1_s1.md").write_text("# Old\n\nBody\n", encoding="utf-8")

            routes = self._routes(
                root,
                project_folders=lambda _project: (raw_dir, translated_dir),
                safe_project=lambda name: root / name,
            )

            empty_handler = _Handler({"raw": "   \u3000\u200b\n\n"})
            routes.handle_post(
                empty_handler, "/api/chapter/v1_c1_s1.md", {"project": ["Demo"]}
            )
            self.assertEqual(400, empty_handler.responses[-1][0])

            missing_handler = _Handler({"raw": "# Test\n\nBody"})
            routes.handle_post(
                missing_handler, "/api/chapter/v1_c99_s1.md", {"project": ["Demo"]}
            )
            self.assertEqual(400, missing_handler.responses[-1][0])

            busy_routes = self._routes(
                root,
                project_folders=lambda _project: (raw_dir, translated_dir),
                safe_project=lambda name: root / name,
                active_project_job=lambda name: "pipeline" if name == "Demo" else None,
            )
            busy_handler = _Handler({"raw": "# New\n\nBody"})
            busy_routes.handle_post(
                busy_handler, "/api/chapter/v1_c1_s1.md", {"project": ["Demo"]}
            )
            self.assertEqual(409, busy_handler.responses[-1][0])
            self.assertEqual(
                "# Old\n\nBody\n",
                (raw_dir / "v1_c1_s1.md").read_text(encoding="utf-8"),
            )


if __name__ == "__main__":
    unittest.main()
