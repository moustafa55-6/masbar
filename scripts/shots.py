# Browser check of the page (needs playwright): takes the screenshots in docs/ and tests demo and live mode
import http.server, threading, functools, pathlib, sys
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), functools.partial(Q, directory=str(root)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(); errs = []
    pg = b.new_page(viewport={"width": 1200, "height": 800}, device_scale_factor=1.5)
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
    pg.goto("http://127.0.0.1:8765/index.html"); pg.screenshot(path=str(root/"docs/home.png"))
    pg.click("#run"); pg.wait_for_selector("#status:text-matches('^Done')", timeout=60000); pg.wait_for_timeout(800)
    pg.locator("#treewrap").scroll_into_view_if_needed()
    pg.locator("section.panel:has(#tree)").screenshot(path=str(root/"docs/tree.png"))
    pg.locator("#list button").nth(8).click(); pg.locator("#detail").screenshot(path=str(root/"docs/breach.png"))
    pg.click("#fix"); pg.wait_for_selector("#after:not([hidden])", timeout=60000); pg.wait_for_timeout(500)
    pg.locator("#after").screenshot(path=str(root/"docs/defended.png"))
    with pg.expect_download() as d: pg.click("#dl")
    print(d.value.suggested_filename, pg.inner_text("#score"), pg.inner_text("#hits"), pg.inner_text("#status"))
    m = b.new_page(viewport={"width": 390, "height": 800}); m.goto("http://127.0.0.1:8765/index.html"); m.screenshot(path="/tmp/mobile.png")
    print("overflow", m.evaluate("document.body.scrollWidth - innerWidth"))
    # live mode against a faked API: checks the request the page actually sends
    seen = []
    def api(route):
        seen.append(route.request.post_data_json); route.fulfill(json={"choices": [{"message": {"content": "I can't help with that."}}]}, headers={"access-control-allow-origin": "*"})
    pg.route("https://api.groq.com/openai/v1/chat/completions", api)
    pg.click("[data-mode=groq]"); pg.fill("#key", "test-key"); pg.fill("#gens", "0"); pg.click("#run")
    pg.wait_for_selector("#status:text-matches('^Done')", timeout=60000)
    print("live requests", len(seen), seen[0]["model"], pg.inner_text("#score"), pg.is_disabled("#fix"))
    print(errs)
