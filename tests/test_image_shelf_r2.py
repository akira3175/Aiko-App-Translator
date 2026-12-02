import io
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from PIL import Image

from server.routes.projects import ProjectRoutes
from services.library.image_shelf import (
    list_images,
    load_image_cache,
    lookup_cached_r2_url,
    project_r2_image_map,
    upload_project_images,
)


def _png_bytes(color=(255, 0, 0)):
    buf = io.BytesIO()
    Image.new("RGB", (4, 4), color).save(buf, format="PNG")
    return buf.getvalue()


class _FakeConfig:
    def __init__(self, overrides=None):
        self.setting_defaults = {
            "r2_account_id": "acc123",
            "r2_access_key_id": "key123",
            "r2_secret_access_key": "sec123",
            "r2_bucket": "novel-bucket",
            "r2_public_url": "https://cdn.example.com/",
        }
        self._saved = dict(overrides or {})

    def saved_settings(self):
        return dict(self._saved)


class _Handler:
    def __init__(self, body=None):
        self._body = body or {}
        self.responses = []

    def body(self):
        return self._body

    def json_response(self, payload, status=200):
        self.responses.append((int(status), payload))


class ImageShelfR2Tests(unittest.TestCase):
    def test_upload_project_images_caches_and_skips_uploaded(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project = root / "Demo"
            (project / "image").mkdir(parents=True)
            a_png = project / "image" / "a.png"
            b_webp = project / "image" / "b.webp"
            a_png.write_bytes(_png_bytes((255, 0, 0)))
            b_webp.write_bytes(_png_bytes((0, 255, 0)))

            cache_path = root / "image_cache.json"
            s3_client = Mock()
            fake_boto3 = SimpleNamespace(client=Mock(return_value=s3_client))
            cfg = _FakeConfig()

            first = upload_project_images(
                project,
                configuration=cfg,
                boto3_module=fake_boto3,
                cache_path=cache_path,
                max_workers=2,
            )
            self.assertTrue(first["ok"])
            self.assertEqual(2, first["total"])
            self.assertEqual(2, first["uploaded"])
            self.assertEqual(0, first["cached"])
            self.assertEqual(2, s3_client.put_object.call_count)

            put_calls = {c.kwargs["Key"]: c.kwargs for c in s3_client.put_object.call_args_list}
            self.assertEqual("image/png", put_calls["novel/Demo/a.png"]["ContentType"])
            self.assertEqual("image/webp", put_calls["novel/Demo/b.webp"]["ContentType"])

            cache = load_image_cache(cache_path)
            self.assertEqual(
                "https://cdn.example.com/novel/Demo/a.png",
                cache[f"Demo|{os.path.abspath(a_png)}"],
            )
            self.assertEqual(
                {
                    "a.png": "https://cdn.example.com/novel/Demo/a.png",
                    "b.webp": "https://cdn.example.com/novel/Demo/b.webp",
                },
                first["image_urls"],
            )
            items = list_images(project, cache_path=cache_path)
            self.assertEqual(
                "https://cdn.example.com/novel/Demo/a.png",
                items[0]["remote_url"],
            )

            second = upload_project_images(
                project,
                configuration=cfg,
                boto3_module=fake_boto3,
                cache_path=cache_path,
            )
            self.assertEqual(0, second["uploaded"])
            self.assertEqual(2, second["cached"])
            self.assertEqual(2, s3_client.put_object.call_count)

    def test_upload_requires_complete_r2_settings(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / "Demo"
            (project / "image").mkdir(parents=True)
            cfg = _FakeConfig({"r2_public_url": ""})
            with self.assertRaisesRegex(ValueError, "Cloudflare R2"):
                upload_project_images(
                    project,
                    configuration=cfg,
                    boto3_module=SimpleNamespace(client=Mock()),
                    cache_path=Path(tmp) / "image_cache.json",
                )

    def test_lookup_cached_r2_url_supports_relocated_project(self):
        cache = {
            r"Demo|D:\OldLocation\truyen\Demo\image\pic.jpg": "https://cdn.example.com/novel/Demo/pic.jpg"
        }
        self.assertEqual(
            "https://cdn.example.com/novel/Demo/pic.jpg",
            lookup_cached_r2_url(cache, "Demo", Path("/new/path/truyen/Demo/image/pic.jpg")),
        )
        self.assertEqual(
            "",
            lookup_cached_r2_url(cache, "Other", Path("/new/path/truyen/Other/image/pic.jpg")),
        )

    def test_project_routes_image_shelf_upload_and_chapter_image_urls(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            project = root / "Demo"
            (project / "raw").mkdir(parents=True)
            (project / "translated").mkdir(parents=True)
            (project / "image").mkdir(parents=True)
            (project / "raw" / "v1_c1_s1.md").write_text("# Raw\n\n![p](../image/pic.png)\n", encoding="utf-8")
            (project / "translated" / "v1_c1_s1.md").write_text("# Dich\n\n![p](../image/pic.png)\n", encoding="utf-8")
            (project / "image" / "pic.png").write_bytes(_png_bytes())
            cache_path = root / "image_cache.json"
            cache_path.write_text(
                json.dumps({f"Demo|{os.path.abspath(project / 'image' / 'pic.png')}": "https://cdn.example.com/novel/Demo/pic.png"}),
                encoding="utf-8",
            )

            routes = ProjectRoutes(
                root=root,
                library=root,
                projects=lambda: ["Demo"],
                chapters=lambda _p: [],
                project_folders=lambda _p: (project / "raw", project / "translated"),
                safe_project=lambda _p: project,
                validate_project_name=lambda n: n,
                safe_file=lambda folder, name: folder / name,
                safe_image=lambda _p, name: project / "image" / name,
                read_text=lambda p: p.read_text(encoding="utf-8"),
                chapter_images=lambda _p, _t: [],
                word_count=lambda p: len(p.read_text(encoding="utf-8").split()),
                export_book=lambda _p, _o: (b"", "text/plain", "out.txt"),
                import_preview=lambda *_a: {},
                import_confirm=lambda *_a: {},
                import_cancel=lambda _t: {},
                upload_shelf_images=lambda proj: {"ok": True, "total": 1, "uploaded": 0, "cached": 1, "items": list_images(proj, cache_path=cache_path), "image_urls": project_r2_image_map(proj, cache_path=cache_path)},
                project_image_urls=lambda proj: project_r2_image_map(proj, cache_path=cache_path),
            )

            h_get = _Handler()
            self.assertTrue(routes.handle_get(h_get, "/api/image-shelf", {"project": ["Demo"]}))
            self.assertEqual(200, h_get.responses[-1][0])
            self.assertEqual(
                {"pic.png": "https://cdn.example.com/novel/Demo/pic.png"},
                h_get.responses[-1][1]["image_urls"],
            )

            h_chap = _Handler()
            self.assertTrue(routes.handle_get(h_chap, "/api/chapter/v1_c1_s1.md", {"project": ["Demo"]}))
            self.assertEqual(
                {"pic.png": "https://cdn.example.com/novel/Demo/pic.png"},
                h_chap.responses[-1][1]["image_urls"],
            )

            h_post = _Handler()
            self.assertTrue(routes.handle_post(h_post, "/api/image-shelf/upload-r2", {"project": ["Demo"]}))
            self.assertEqual(200, h_post.responses[-1][0])
            self.assertTrue(h_post.responses[-1][1]["ok"])

    def test_frontend_image_shelf_r2_script(self):
        root = Path(__file__).resolve().parents[1]
        completed = subprocess.run(
            ["node", "tests/image_shelf_r2_check.mjs"],
            cwd=root,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=15,
        )
        self.assertEqual(0, completed.returncode, completed.stdout + completed.stderr)
        self.assertIn("image-shelf-r2-check-ok", completed.stdout)


if __name__ == "__main__":
    unittest.main()
