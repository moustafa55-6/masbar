# Records the demo with captions and writes docs/masbar-demo.mp4 (needs playwright and ffmpeg)
import http.server, threading, functools, pathlib, subprocess, tempfile
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), functools.partial(Q, directory=str(root)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
tmp = tempfile.mkdtemp()
CSS = """#cap{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:99;background:#000d;border:1px solid #ff4d6d;color:#fff;padding:14px 26px;border-radius:40px;font:700 24px system-ui;white-space:nowrap}
#card{position:fixed;inset:0;z-index:100;background:#0a0d14;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#fff;font:800 52px/1.3 system-ui}
#card small{font:400 26px system-ui;color:#8e99b3;margin-top:18px}html{scroll-behavior:smooth}"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, record_video_dir=tmp, record_video_size={"width": 1280, "height": 720}, bypass_csp=True)
    pg = ctx.new_page()
    slow = (root / "src/app.js").read_text().replace("delay: 70", "delay: 260")
    pg.route("**/src/app.js", lambda r: r.fulfill(body=slow, content_type="text/javascript"))
    pg.goto("http://127.0.0.1:8766/index.html"); pg.add_style_tag(content=CSS)
    def card(title, sub, sec):
        pg.evaluate("([t,s])=>{const d=document.createElement('div');d.id='card';d.textContent=t;const m=document.createElement('small');m.textContent=s;d.append(m);document.body.append(d)}", [title, sub])
        pg.wait_for_timeout(sec * 1000); pg.evaluate("document.getElementById('card').remove()")
    def cap(text): pg.evaluate("t=>{let c=document.getElementById('cap');if(!c){c=document.createElement('div');c.id='cap';document.body.append(c)}c.textContent=t}", text)
    def show(sel, block="start"): pg.evaluate("([s,b])=>document.querySelector(s).scrollIntoView({behavior:'smooth',block:b})", [sel, block]); pg.wait_for_timeout(900)
    card("Can your AI app keep a secret?", "Masbar: an evolutionary red team for LLM apps", 3)
    cap("A shop assistant with a secret staff code"); show(".setup"); pg.wait_for_timeout(2500)
    cap("One click: 16 seed attacks"); pg.wait_for_timeout(1200); pg.click("#run"); show(".stats")
    cap("The closest misses breed new attacks"); pg.wait_for_timeout(2600); show("section.panel:has(#tree)")
    pg.wait_for_selector("#status:text-matches('^Done')", timeout=60000); cap("Every red dot is a breach"); pg.wait_for_timeout(2800)
    pg.locator("#list button").nth(1).click(); cap("Open one: the exact attack and reply"); show("#detail", "center"); pg.wait_for_timeout(3200)
    cap("Then: apply defences and replay"); show("#found"); pg.click("#fix"); pg.wait_for_selector("#after:not([hidden])", timeout=60000); show("#after", "center"); pg.wait_for_timeout(3500)
    pg.evaluate("document.getElementById('cap').remove()")
    card("Try it in your browser", "Free · open source · demo needs no API key    (demo target is simulated)", 4)
    ctx.close()
webm = next(pathlib.Path(tmp).glob("*.webm"))
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(webm), "-ss", "0.45", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22", "-movflags", "+faststart", str(root / "docs/masbar-demo.mp4")], check=True)
