"""Run from the app root with Playwright and Chrome. The quality API is simulated."""
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

web = Path("web")
html = (web/"index.html").read_text(encoding="utf8")
styles = "".join(re.findall(r'<link [^>]*href="[^"]+\.css[^"]*"[^>]*>', html))
panel = re.search(r'<aside class="workspace-review".*?</aside>', html, re.S)[0]
button = re.search(r'<button [^>]*id="reviewToggle".*?</button>', html)[0]
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width":1440,"height":900})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    def serve(route):
        name = route.request.url.split('test.local/')[-1].split('?')[0]
        if not name:
            route.fulfill(content_type="text/html", body='<html data-theme="aiko-anime"><meta charset=utf-8>'+styles+
                          '<body>'+button+panel+'<textarea></textarea><script src="/vendor/codemirror/lib/codemirror.js"></script></body></html>')
        elif (web/name).is_file():
            route.fulfill(path=web/name,content_type='text/javascript' if name.endswith('.js') else 'text/css' if name.endswith('.css') else None)
        else:
            route.abort()
    page.route("http://test.local/**",serve)
    page.goto("http://test.local/")
    page.evaluate(r"""async()=>{
      const {createQuality}=await import('/features/quality.js');
      window.cm=CodeMirror.fromTextArea(document.querySelector('textarea'));
      cm.setValue('🌙\n中文');
      window.state={current:'a.md',project:'Demo',projectRevision:1,chapters:[{name:'b.md',translated:true}]};
      let ignored=false;
      const api=async(url,opts)=>{
        const data=JSON.parse(opts.body);
        if(url.includes('ignore')){ignored=data.ignored;return {};}
        if(!url.includes('quality/scan'))throw Error('Unexpected request');
        if(data.names[0]==='a.md')await new Promise(resolve=>window.late=resolve);
        return {items:data.names.map(name=>({name,kind:'foreign',level:'warn',id:name,start:3,match:'中文',line:2,message:name,ignored})),skipped:[]};
      };
      window.q=createQuality({api,state,toast:console.log,escapeHtml:s=>s,openChapter:async()=>false,showView:()=>{},editorFeature:{views:{target:cm},setWorkspaceMode(){},setEditorMode(){}}});
      q.refresh(true);
    }""")
    page.wait_for_function("!!window.late")
    page.evaluate("state.current='b.md';q.refresh(true)")
    page.wait_for_function("document.querySelector('#quickCount').textContent.includes('1')")
    page.evaluate("late()")
    page.wait_for_timeout(50)
    assert page.text_content(".quick-item p")=="b.md"
    page.click("#reviewToggle")
    assert page.locator(".review-tabs button").first.get_attribute("id")=="aiTab"
    assert page.is_visible("#reviewCurrentChapter") and page.is_hidden("#quickPanel")
    assert page.inner_text("#quickTabCount")=="1"
    page.click("#quickTab")
    page.wait_for_selector(".quick-item")
    assert page.inner_text(".quick-item p")=="b.md"
    assert page.is_hidden("#reviewCurrentChapter")
    page.click("#aiTab")
    assert page.is_visible("#reviewCurrentChapter") and page.is_hidden("#quickPanel")
    page.click("#quickTab")
    page.click("#quickAll")
    page.click("[data-start]")
    page.locator("dialog article button").nth(1).click()
    page.click("[data-close]")
    assert not page.inner_text("#quickCount")
    page.click("#quickAll")
    page.check("dialog input")
    page.locator("dialog article button").nth(1).click()
    page.click("[data-close]")
    page.locator(".quick-item button").first.click()
    page.wait_for_function("cm.getSelection()==='中文'")
    assert page.is_hidden("#workspaceReview")
    page.click("#reviewToggle")
    assert page.is_visible("#reviewCurrentChapter")
    page.click("#quickTab")
    page.locator(".quick-item button").nth(1).click()
    assert not page.inner_text("#quickCount")
    assert page.is_hidden("#quickTabCount")
    page.evaluate("state.current=null;q.refresh()")
    assert page.is_disabled("#quickRefresh")
    assert not page.inner_text("#quickCount")
    assert not errors, errors
    print("Chrome OK")
    browser.close()
