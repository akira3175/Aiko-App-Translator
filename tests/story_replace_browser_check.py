"""Chrome smoke test using real search and replacement services on temporary files."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright
from services.library.search import search_chapters
from services.library.replacement import batch_replace
from services.library.repository import safe_file, read_live_utf8

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    root = Path(tmp)
    raw, translated = root/"raw", root/"translated"
    raw.mkdir()
    translated.mkdir()
    paths = [translated/"a.md", translated/"b.md"]
    for path in paths:
        path.write_text("Alice Alice", encoding="utf8")
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("dialog", lambda dialog: dialog.accept())

    def route(req):
        url = urlsplit(req.request.url)
        if url.path == "/":
            req.fulfill(content_type="text/html", body='<meta charset=utf-8><link rel=stylesheet href="/story-search.css"><button id=storySearchToggle>Open</button>')
        elif url.path == "/api/story-search":
            req.fulfill(json=search_chapters(raw, translated, safe_file, read_live_utf8, parse_qs(url.query)))
        elif url.path == "/api/story-replace":
            req.fulfill(json=batch_replace(root, translated, safe_file, req.request.post_data_json))
        else:
            req.fulfill(path=Path("web")/url.path[1:], content_type="text/css" if url.path.endswith(".css") else "text/javascript")

    page.route("http://test.local/**",route)
    page.goto("http://test.local/")
    page.evaluate("""async()=>{
      const {createStorySearchFeature}=await import('/features/story-search.js');
      const state={project:'Demo',current:'a.md',chapters:[{name:'a.md'},{name:'b.md'}]};
      const api=async(url,options)=>(await fetch(url,options)).json();
      window.searchFeature=createStorySearchFeature({api,state,toast:console.log,escapeHtml:s=>s,editorFeature:{refreshEditors(){}},
         openChapter:async n=>{window.reloaded=n},loadChapters:async()=>{}});
      searchFeature.bind();
    }""")
    page.keyboard.press("Control+Shift+f")
    page.check("#storyReplaceMode")
    page.fill("#storySearchQuery","Alice")
    page.fill("#storyReplacement","Alice New")
    page.click("#storySubmit")
    page.wait_for_selector("ins")
    assert page.locator("ins").count() == 4
    page.locator("[data-group]").last.uncheck()
    page.locator("[data-item]").first.uncheck()
    page.click("#storyApply")
    page.wait_for_selector("#storyUndo")
    assert paths[0].read_text() == "Alice Alice New" and paths[1].read_text() == "Alice Alice"
    assert page.evaluate("window.reloaded") == "a.md"
    page.click("#storyUndo")
    page.wait_for_selector("#storyUndo", state="hidden")
    assert all(p.read_text()=="Alice Alice" for p in paths)
    paths[0].write_text("Alice " * 2001, encoding="utf8")
    page.evaluate("searchFeature.replaceTerm({original:'Alice',expected:'Alicia',retained:true})")
    page.select_option("#storyLast","a.md")
    page.click("#storySubmit")
    page.wait_for_function("document.querySelector('#storyApply').textContent.includes('2001')")
    page.click("#storyNext")
    page.locator("[data-item]").first.uncheck()
    page.click("#storyApply")
    page.wait_for_selector("#storyUndo")
    assert paths[0].read_text().count("Alicia")==2000
    assert paths[1].read_text()=="Alice Alice"
    page.click("#storyUndo")
    page.wait_for_selector("#storyUndo",state="hidden")
    assert paths[0].read_text()=="Alice " * 2001
    assert not errors, errors
    print("Chrome search, preview, selective apply, editor reload and undo OK")
    browser.close()
