import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from services.cloudflare.reader import deploy, merge, reader_action, remote, sync
from services.library.repository import safe_file
from services.polish_review import save_translation, create_review


class ReaderTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.project = self.root / "Demo"
        (self.project/"translated").mkdir(parents=True)
        self.target = self.project/"translated"/"v1_c1_s1.md"
        self.target.write_text("a\nb\nc", encoding="utf8")
        self.cache = self.root/"cache"
        self.head = {}
        self.routes = SimpleNamespace(root=self.root, safe_project=lambda name:self.project)

    def remote(self, action, **data):
        if action=="list":
            return {"items":[dict(name=self.target.name, rev=self.head["rev"])] if self.head else []}
        if action=="get":
            return self.head.copy()
        self.assertEqual(action,"save")
        self.assertEqual(data["base"],self.head.get("rev",""))
        self.head.update(data,rev=str(int(data["base"] or "0")+1))
        return self.head.copy()

    def run_sync(self, decision=None):
        return sync(self.project,self.cache,self.remote,safe_file,decision)

    def test_reader_identifies_desktop_and_distinguishes_403(self):
        from io import BytesIO
        from urllib.error import HTTPError

        cfg = {"url": "https://aiko-reader-123456789abc.demo.workers.dev", "owner": "test"}
        with patch("services.cloudflare.reader.urlopen") as send:
            send.return_value.__enter__.return_value.read.return_value = b'{"items":[]}'
            self.assertEqual(remote(cfg, "0"*32, "devices"), {"items": []})
            request = send.call_args.args[0]
            self.assertEqual(request.get_header("User-agent"), "AikoReader/1.0")
            self.assertEqual(request.get_header("Authorization"), "Bearer test")
            for mime, body, message in [
                ("text/plain", b"error code: 1010", "1010"),
                ("application/json", b'{"error":"denied"}', "Worker"),
            ]:
                send.side_effect = HTTPError(cfg["url"], 403, "Forbidden",
                                             {"Content-Type": mime}, BytesIO(body))
                with self.assertRaisesRegex(ValueError, message):
                    remote(cfg, "0"*32, "devices")

    def test_merge_and_conflict(self):
        self.assertEqual("A\nb\nC", merge("a\nb\nc","A\nb\nc","a\nb\nC"))
        self.assertIsNone(merge("a", "A", "B"))
        self.assertEqual(1,self.run_sync()["pushed"])
        self.assertEqual(0,self.run_sync()["pushed"])
        self.target.write_text("PC")
        self.head.update(rev="2",text="Phone")
        hit,=self.run_sync()["conflicts"]
        self.assertEqual("PC",self.target.read_text())
        self.head.update(rev="3",text="Phone 2")
        hit,=self.run_sync(dict(hit,choice="mobile"))["conflicts"]
        self.run_sync(dict(hit,choice="mobile"))
        self.assertEqual("Phone 2",self.target.read_text())
        with self.assertRaises(ValueError):
            save_translation(self.target,"stale write",expected="PC")
        self.assertEqual("Phone 2",self.target.read_text())

    def test_review_and_race(self):
        self.run_sync()
        self.head.update(rev="2",text="Phone")
        def racing(action,**data):
            if action=="get":
                self.target.write_text("Manual")
            return self.remote(action,**data)
        self.assertEqual([self.target.name],sync(self.project,self.cache,racing,safe_file)["skipped"])
        self.assertEqual("Manual",self.target.read_text())
        create_review(self.target,"Manual","AI")
        self.assertEqual([self.target.name],self.run_sync()["skipped"])

    def test_setup_is_reusable_and_does_not_save_api_token(self):
        calls=[]
        def api(account, token, method, path, body=None, headers=None):
            calls.append((path,body))
            if path=="/workers/subdomain":
                return {"subdomain":"demo"}
            if path=="/d1/database":
                return {"uuid":"test-db"}
            return {}
        for _ in range(2):
            deploy(Path(__file__).resolve().parents[1],self.cache,
                   {"account_id":"a"*32,"api_token":"example-token"},api)
        self.assertEqual(1,sum(path=="/r2/buckets" for path,_ in calls))
        self.assertEqual(1,sum(path=="/d1/database" for path,_ in calls))
        self.assertNotIn("example-token",(self.cache/"config.json").read_text())
        worker=next(body for path,body in calls if isinstance(body,bytes))
        for marker in (b"test-db",b"secret_text",b"Aiko Reader",b"/sw.js"):
            self.assertIn(marker,worker)

    def test_setup_status_and_check_without_project(self):
        with patch.dict("os.environ", {"LOCALAPPDATA":str(self.root)}):
            self.routes.safe_project = lambda name: self.fail("Unexpected project lookup")
            self.assertFalse(reader_action(self.routes, "", {"action":"status"})["configured"])
            with patch("services.cloudflare.reader.deploy",return_value={"configured":True}):
                self.assertTrue(reader_action(self.routes, "", {"action":"setup"})["configured"])
            cfg = next(self.root.glob("AikoReader/*"))
            (cfg/"config.json").write_text(json.dumps({"url":"https://example.invalid","account":"abc","owner":"secret"}))
            value = reader_action(self.routes, "", {"action":"status"})
            self.assertEqual("abc", value["account"])
            self.assertNotIn("owner", value)
            with patch("services.cloudflare.reader.remote",return_value={"items":[]}):
                self.assertTrue(reader_action(self.routes, "", {"action":"check"})["ok"])
            with self.assertRaises(ValueError):
                reader_action(self.routes, "", {"action":"enable"})

    def test_personal_qr_registers_current_and_future_books(self):
        with patch.dict("os.environ",{"LOCALAPPDATA":str(self.root)}):
            from services.library.search import fingerprint
            folder=self.root/"AikoReader"/fingerprint(str(self.root.resolve()))[:16]
            folder.mkdir(parents=True)
            (folder/"config.json").write_text(json.dumps({"url":"https://example.invalid","owner":"secret"}))
            reader_action(self.routes,"Demo",{"action":"enable"})
            with patch("services.cloudflare.reader.remote",return_value={"code":"c"*32}) as remote_call:
                result=reader_action(self.routes,"Demo",{"action":"pair","scope":"library"})
                self.assertIn("#library.",result["link"])
                register,pair=remote_call.call_args_list
                self.assertEqual(register.args[1:],("library","register"))
                self.assertEqual(register.kwargs["items"][0]["title"],"Demo")
                self.assertEqual(pair.args[1:],("library","pair"))
                reader_action(self.routes,"New",{"action":"enable"})
                self.assertEqual(remote_call.call_args.kwargs["items"][0]["title"],"New")
                reader_action(self.routes,"Demo",{"action":"revoke","scope":"library","id":"dev"})
                self.assertEqual(remote_call.call_args.args[1:],("library","revoke"))
                reader_action(self.routes,"Demo",{"action":"devices"})
                self.assertNotEqual(remote_call.call_args.args[1],"library")
                book=remote_call.call_args.args[1]
                with self.assertRaises(ValueError):
                    reader_action(self.routes,"Demo",{"action":"revokeAll","scope":"all"})
                reader_action(self.routes,"Demo",{"action":"revokeAll","scope":"book","confirmed":True})
                self.assertEqual(remote_call.call_args.args[1:],(book,"revokeAll"))
                self.assertEqual(remote_call.call_args.kwargs,{"confirm":book})
                reader_action(self.routes,"",{"action":"revokeAll","scope":"all","confirmed":True})
                self.assertEqual(remote_call.call_args.args[1:],("library","revokeAll"))
                remote_call.return_value={"items":[{"book":book},{"book":"library"}]}
                listed=reader_action(self.routes,"",{"action":"allDevices"})
                self.assertEqual([d["title"] for d in listed["items"]],["Demo","Toàn thư viện"])

    def test_pair_qr_only_exposes_one_time_code(self):
        with patch.dict("os.environ",{"LOCALAPPDATA":str(self.root)}):
            self.assertFalse(reader_action(self.routes,"Demo",{"action":"status"})["configured"])
            from services.library.search import fingerprint
            (self.root/"AikoReader"/fingerprint(str(self.root.resolve()))[:16]).mkdir(parents=True)
            cfg=next(self.root.glob("AikoReader/*"))
            (cfg/"config.json").write_text(json.dumps({"url":"https://example.invalid","owner":"secret"}))
            reader_action(self.routes,"Demo",{"action":"enable"})
            with patch("services.cloudflare.reader.remote",return_value={"code":"c"*32}):
                data=reader_action(self.routes,"Demo",{"action":"pair"})
            self.assertTrue(data["qr"].startswith("data:image/png;base64,"))
            self.assertNotIn("secret",data["link"])
            self.assertIn("c"*32,data["link"])
