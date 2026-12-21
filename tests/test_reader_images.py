import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from services.cloudflare.reader_images import sync_images


class ReaderImageTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for name in ("raw", "translated", "image"):
            (self.root/name).mkdir()
        self.chapter = self.root/"translated"/"v1_c1_s1.md"
        self.chapter.write_text("# Demo\n\n![A](../image/a.png)",encoding="utf8")
        self.image = self.root/"image"/"a.png"
        self.image.write_bytes(b"first")
        (self.root/"image"/"b.webp").write_bytes(b"other")
        self.uploads = []
        self.index = []

    def call(self, action, **data):
        if action == "images":
            return {"items":self.index}
        if action == "upload":
            self.uploads.append(data["content"])
        elif action == "publishImages":
            self.index = data["items"]
        else:
            self.fail(action)

    def sync(self, **options):
        return sync_images(self.root,self.root/"cache",self.call,options)

    def test_default_all_and_off(self):
        self.sync()
        self.assertEqual([b"first"], self.uploads)
        self.assertEqual(["v1_c1_s1.md"],self.index[0]["chapters"])
        self.assertEqual(0,self.sync()["uploaded"])
        self.sync(scope="all")
        self.assertEqual([b"first",b"other"],self.uploads)
        self.assertEqual(2,len(self.index))
        self.sync(scope="off")
        self.assertEqual([],self.index)

    def test_images_in_raw_and_duplicate_content(self):
        (self.root/"raw"/self.chapter.name).write_text("![a](image/c.png)\n[img]https://cdn.example/p.jpg[/img]")
        (self.root/"image"/"c.png").write_bytes(b"first")
        self.assertEqual(3,self.sync()["count"])
        self.assertEqual([b"first"],self.uploads)
        self.assertEqual("https://cdn.example/p.jpg",self.index[-1]["url"])

    def test_public_url_reuse_and_changed_local_image(self):
        with patch("services.cloudflare.reader_images.project_r2_image_map",return_value={"a.png":"https://cdn.example/a.png"}):
            self.assertEqual(1,self.sync()["reused"])
            self.assertEqual(1,self.sync()["reused"])
            self.assertEqual([],self.uploads)
            self.assertEqual("https://cdn.example/a.png",self.index[0]["url"])
            self.image.write_bytes(b"changed")
            self.assertEqual(0,self.sync()["reused"])
            self.assertEqual([b"changed"],self.uploads)
            self.assertFalse(self.index[0]["url"])
            self.sync()
            self.assertFalse(self.index[0]["url"])

    def test_private_override_and_missing_file(self):
        with patch("services.cloudflare.reader_images.project_r2_image_map",return_value={"a.png":"https://cdn.example/a.png"}):
            self.sync(reuse=False)
            self.assertEqual([b"first"],self.uploads)
        self.image.unlink()
        self.assertEqual(["a.png"],self.sync()["missing"])
        self.assertEqual([],self.index)

    def test_interrupted_publish_resumes(self):
        def fail(action, **kwargs):
            if action=="publishImages":
                raise OSError("interrupted")
            return self.call(action,**kwargs)
        with self.assertRaises(OSError):
            sync_images(self.root,self.root/"cache",fail,{})
        self.sync()
        self.assertEqual([b"first"],self.uploads)
        self.assertEqual(1,len(self.index))
