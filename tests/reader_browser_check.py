"""Run from repository root with PYTHONPATH=. and Node 24, Playwright and Chrome."""
import json
import base64
from services.cloudflare.reader_images import sync_images
from pathlib import Path
from subprocess import Popen, PIPE
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from playwright.sync_api import sync_playwright
from services.cloudflare.reader import _source, sync
from services.library.repository import safe_file
from cores.chapters.history import history

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    root = Path(tmp)
    script = root / "worker.mjs"
    script.write_bytes(_source(Path(".")))
    node = Popen(["node", "tests/reader_worker_fixture.mjs", script.as_uri()], stdout=PIPE, text=True)
    try:
        host = "http://127.0.0.1:" + node.stdout.readline().strip()
        with urlopen(host+"/assets/favicon-48.png?v=2",timeout=5) as icon:
            assert icon.headers.get_content_type()=="image/png"
            assert icon.read()==Path("web/assets/favicon-48.png").read_bytes()
        book = "1"*32
        def call(action, **data):
            headers={"Authorization":"Bearer "+"a"*64, "Content-Type":"application/json"}
            if action=="upload":
                body=data["content"]
                headers.update({"Content-Type":"application/octet-stream","X-Book":book,"X-Hash":data["hash"]})
            else:
                body=json.dumps(dict(book=book, action=action, **data)).encode()
            req = Request(host+"/sync", data=body, headers=headers)
            with urlopen(req, timeout=5) as res:
                return json.load(res)
        for folder in ("raw","translated"):
            (root/folder).mkdir()
        name = "v1_c1_s1.md"
        target = root/"translated"/name
        (root/"image").mkdir()
        (root/"image/demo.png").write_bytes(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="))
        suffix = "\n\n![Ánh trăng](../image/demo.png)\n\n**Một đêm** yên tĩnh."
        original = "# Chương một\n\nCâu thứ nhất.\n\nCâu thứ hai."+suffix
        target.write_text(original,encoding="utf8")
        (root/"raw"/name).write_text("原文",encoding="utf8")
        def desktop():
            return sync(root,root/"cache",call,safe_file)
        assert desktop()["pushed"]==1
        assert sync_images(root,root/"cache",call,{})["uploaded"]==1
        assert sync_images(root,root/"cache",call,{})["uploaded"]==0
        code = call("pair")["code"]
        browser = pw.chromium.launch(channel="chrome",headless=True)
        icon_page=browser.new_page()
        icon_page.set_default_timeout(5000)
        remote_icon="https://raw.githubusercontent.com/akira3175/Aiko-App-Translator/main/web/assets/favicon-48.png"
        icon_body=Path("web/assets/favicon-48.png").read_bytes()
        icon_page.route(remote_icon,lambda route:route.fulfill(
            headers={"Access-Control-Allow-Origin":"*"},content_type="image/png",body=icon_body))
        icon_page.goto(host)
        favicon=icon_page.locator('link[rel="icon"][href^="data:image/png"]')
        favicon.wait_for(state="attached")
        saved=favicon.get_attribute("href")
        icon_page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
        icon_body=b"invalid"
        icon_page.reload()
        assert favicon.get_attribute("href")==saved
        icon_page.context.set_offline(True)
        icon_page.reload()
        assert favicon.get_attribute("href")==saved
        icon_body=(root/"image/demo.png").read_bytes()
        icon_page.context.set_offline(False)
        icon_page.locator('link[rel="icon"]:not([href="'+saved+'"])[href^="data:"]').wait_for(state="attached")
        icon_page.close()
        context=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        context.grant_permissions(["clipboard-read","clipboard-write"],origin=host)
        page=context.new_page()
        page.set_default_timeout(7000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(host+"/#"+book+"."+code+".Demo")
        page.click("#join button")
        page.click("#chapters button")
        page.wait_for_selector("#prose p")
        page.locator("#prose p").first.click()
        assert not page.is_visible("#sheet")
        page.locator("#prose p").first.click()
        page.locator("#prose img").evaluate("(img)=>img.decode()")
        page.click("#prose img")
        page.click("#magnify")
        page.click("#zoom [data-close]")
        page.click("#copy")
        page.click("#rich")
        page.wait_for_selector("#clipboard",state="hidden")
        copied=page.evaluate("navigator.clipboard.readText()")
        assert "![Ánh trăng](../image/demo.png)" in copied and "**" not in copied and "blob:" not in copied
        rich_html=page.evaluate("navigator.clipboard.read().then(async xs=>(await xs[0].getType('text/html')).text())")
        assert "blob:" not in rich_html and "demo.png" in rich_html and "<strong>" in rich_html
        page.click("#copy")
        page.click("#markdown")
        page.wait_for_selector("#clipboard",state="hidden")
        assert page.evaluate("navigator.clipboard.readText()").replace("\r\n","\n")==original
        page.click("#copy")
        page.click("#original")
        page.wait_for_selector("#clipboard",state="hidden")
        assert page.evaluate("navigator.clipboard.readText()")=="原文"
        page.click("#font")
        page.select_option("#theme","paper")
        page.select_option("#family","serif")
        page.click("#typography [data-close]")
        page.click("#shelf")
        assert page.locator("#grid figure").count()==1
        page.click("#gallery [data-close]")
        page.click("#mode")
        page.click("#full")
        page.locator("#draft").evaluate("(el)=>el.setSelectionRange(0,0)")
        page.click("#insert")
        page.click("#grid button")
        assert page.input_value("#draft").startswith("![Ánh trăng](../image/demo.png)")
        page.click("#undo")
        assert page.input_value("#draft")==original
        page.click("#redo")
        assert page.input_value("#draft").startswith("![")
        page.once("dialog",lambda d:d.accept())
        page.click("#cancel")
        page.click("#mode")
        page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
        page.screenshot(path=".runtime/reader-mobile.png")
        try:
            call("join",code=code)
            raise AssertionError("QR reused")
        except HTTPError as exc:
            assert exc.code==403
        page.click("#mode")
        page.locator("#prose [data-start]").nth(1).click()
        for mark in ("**","*","~~"):
            page.locator("#draft").evaluate("el=>el.setSelectionRange(0,3)")
            page.click('[data-mark="'+mark+'"]')
            assert page.input_value("#draft").startswith(mark+"Câu"+mark)
            page.click('[data-mark="'+mark+'"]')
            assert page.input_value("#draft")=="Câu thứ nhất."
        page.click("#findToggle")
        page.fill("#needle","nhất")
        page.fill("#replacement","một")
        page.click("#replaceOne")
        assert page.input_value("#draft")=="Câu thứ một."
        page.click("#findToggle")
        page.fill("#draft","**Nháp** chưa gửi")
        page.wait_for_selector("#live strong")
        page.locator("#draftState").filter(has_text="Đã lưu nháp").wait_for()
        page.set_viewport_size({"width":360,"height":390})
        page.wait_for_timeout(150)
        assert page.locator("#draft").bounding_box()["height"]>=80
        assert page.locator("#copyLine").bounding_box()["y"]<390
        page.screenshot(path=".runtime/reader-editor.png")
        page.set_viewport_size({"width":390,"height":844})
        page.reload()
        page.click("#chapters button")
        page.click("#recoverDraft")
        assert page.input_value("#draft")=="**Nháp** chưa gửi"
        assert call("get",name=name)["text"]==original
        page.fill("#draft","Sửa online.")
        page.click("#edit button.primary")
        page.locator("#status").filter(has_text="Đã đồng bộ").wait_for()
        assert call("get",name=name)["text"]==original.replace("Câu thứ nhất.","Sửa online.")
        context.set_offline(True)
        page.reload()
        page.wait_for_selector("html[data-theme=paper]")
        page.click("#chapters button")
        page.locator("#prose img").evaluate("(img)=>img.decode()")
        page.click("#mode")
        page.locator("#prose [data-start]").nth(1).click()
        page.fill("#draft","Sửa offline.")
        page.click("#edit button.primary")
        page.wait_for_selector("#sheet",state="hidden")
        target.write_text(original.replace("Câu thứ hai.","PC."),encoding="utf8")
        context.set_offline(False)
        page.locator("#status").filter(has_text="Đã đồng bộ").wait_for()
        assert desktop()["pulled"]==[name]
        assert target.read_text(encoding="utf8")=="# Chương một\n\nSửa offline.\n\nPC."+suffix
        assert history(target)["items"]
        if page.get_attribute("#mode","aria-pressed")!="true":
            page.click("#mode")
        page.locator("#prose [data-start]").nth(2).click()
        page.fill("#draft","Điện thoại.")
        page.click("#edit button.primary")
        page.locator("#conflict").wait_for()
        page.once("dialog",lambda dialog:dialog.accept())
        page.click("#useCloud")
        page.locator("#status").filter(has_text="Đã đồng bộ").wait_for()
        public_url="https://images.example.invalid/a.png"
        context.route(public_url+"*",lambda route:route.fulfill(content_type="image/png",body=(root/"image/demo.png").read_bytes()))
        page.evaluate("""async url=>{
          const cache=await caches.open('reader-public-images');
          await cache.put(url,new Response('broken image',{headers:{'Content-Type':'image/png'}}));
        }""",public_url)
        private=call("images")["items"]
        call("publishImages",items=[dict(private[0],url=public_url)])
        page.click("#sync")
        page.locator("#status").filter(has_text="Đã đồng bộ").wait_for()
        page.locator("#prose img").scroll_into_view_if_needed()
        page.locator("#prose img").evaluate("""img=>new Promise((resolve,reject)=>{
          if(img.naturalWidth)return resolve();
          img.addEventListener('load',()=>resolve(),{once:true});
          setTimeout(()=>reject(Error('Public image retry failed')),5000);
        })""")
        assert not page.locator("#prose img.unavailable").count()
        page.click("#copy")
        page.click("#rich")
        page.wait_for_selector("#clipboard",state="hidden")
        assert "[img]"+public_url+"[/img]" in page.evaluate("navigator.clipboard.readText()")
        rich=page.evaluate("navigator.clipboard.read().then(async xs=>(await xs[0].getType('text/html')).text())")
        assert public_url in rich and "blob:" not in rich
        call("publishImages",items=private)
        def owner(scope,action,**kwargs):
            req=Request(host+"/sync",data=json.dumps(dict(action=action,book=scope,**kwargs)).encode(),
                        headers={"Content-Type":"application/json","Authorization":"Bearer "+"a"*64})
            with urlopen(req,timeout=5) as response:
                return json.load(response)
        owner("library","register",items=[dict(book=book,title="Truyện một")])
        personal=owner("library","pair")["code"]
        second=browser.new_context(viewport={"width":360,"height":760},is_mobile=True,has_touch=True)
        mobile=second.new_page()
        mobile.set_default_timeout(6000)
        mobile.on("pageerror",lambda e:errors.append(str(e)))
        mobile.goto(host+"/#library."+personal)
        mobile.click("#join button")
        mobile.wait_for_selector("#bookCards .card-title")
        assert mobile.locator("#bookCards article").count()==1
        other="2"*32
        owner("library","register",items=[dict(book=other,title="Truyện hai")])
        owner(other,"save",name=name,text="# Chương 1",raw="",base="")
        mobile.click("#sync")
        mobile.locator("#bookCards article").nth(1).wait_for()
        mobile.wait_for_selector("#bookCards .cover img[src]")
        mobile.screenshot(path=".runtime/reader-library.png")
        mobile.fill("#bookSearch","hai")
        mobile.locator("#bookCards .card-title").filter(has_text="Truyện hai").click()
        mobile.click("#chapters button")
        assert mobile.inner_text("#prose h1")=="Chương 1"
        mobile.click("#mode")
        mobile.click("#full")
        mobile.fill("#draft","# Chương 1 mới")
        mobile.click("#edit button.primary")
        mobile.locator("#status").filter(has_text="Đã đồng bộ").wait_for()
        assert owner(other,"get",name=name)["text"]=="# Chương 1 mới"
        mobile.reload()
        mobile.locator("#bookCards .continue").filter(has_text="Đọc tiếp").wait_for()
        assert mobile.locator("#bookCards .card-title").first.inner_text()=="Truyện hai"
        member=owner("library","devices")["items"][0]
        owner("library","revoke",id=member["id"])
        mobile.click("#sync")
        mobile.locator("#status").filter(has_text="thu hồi").wait_for()
        second.close()
        device=call("devices")["items"][0]

        image=call("images")["items"][0]
        auth=page.evaluate("""async()=>{const db=await new Promise(r=>{const req=indexedDB.open("aiko-reader");req.onsuccess=()=>r(req.result)});
          return new Promise(r=>{const req=db.transaction('data').objectStore('data').get('accounts');req.onsuccess=()=>r(Object.values(req.result)[0].token)})}""")
        for scope,action in [("library","library"),(other,"list"),(other,"save"),("library","register")]:
            assert context.request.post(host+"/sync",data=dict(book=scope,action=action),headers={"Authorization":"Bearer "+auth}).status==403
        call("revoke",id=device["id"])
        response=context.request.post(host+"/sync",data=dict(book=book,action="image",name=image["name"],hash=image["hash"]),headers={"Authorization":"Bearer "+auth})
        assert response.status==403
        page.click("#sync")
        page.locator("#status").filter(has_text="thu hồi").wait_for()
        def request(scope,action,token="",**data):
            return context.request.post(host+"/sync",data=dict(book=scope,action=action,**data),
                                        headers={"Authorization":"Bearer "+token})
        def connect(scope):
            return request(scope,"join",code=owner(scope,"pair")["code"]).json()["token"]
        broad,direct,independent=map(connect,["library",book,other])
        assert request(book,"list",broad).ok
        assert request("library","revokeAll",broad,confirm="library").status==403
        assert request("library","allDevices",broad).status==403
        devices=owner("library","allDevices")["items"]
        assert any(d["seen"] for d in devices) and all("token" not in d for d in devices)
        old=owner("library","pair")["code"]
        call("revokeAll",confirm=book)
        assert request("library","join",code=old).status==403
        for token in (direct,broad):
            for action in ("list","save","images"):
                assert request(book,action,token).status==403
        assert [i["book"] for i in request("library","library",broad).json()["items"]]==[other]
        assert request(other,"list",broad).ok and request(other,"list",independent).ok
        new=connect(book)
        assert request(book,"list",new).ok
        old=call("pair")["code"]
        owner("library","revokeAll",confirm="library")
        assert request(book,"join",code=old).status==403
        assert not owner("library","allDevices")["items"]
        for scope,token in [(other,broad),(other,independent),(book,new)]:
            assert request(scope,"list",token).status==403
        assert call("images")["items"] and call("get",name=name)["text"]
        assert not errors,errors
        print("Reader Chrome online/offline sync, QR reuse, automatic merge, conflict and revocation OK")
        browser.close()
    finally:
        node.terminate()
        node.wait(timeout=5)
