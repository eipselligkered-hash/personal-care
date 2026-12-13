"""Checks of the deployed app that need no sign-in: the page serves, shows the sign-in screen, the service worker registers,
and the database refuses logged-out (anon) requests for every personal_care_ table.
usage: /workspace/.venv-pw/bin/python tests/live_check.py https://eipselligkered-hash.github.io/personal-care/"""
import sys, re, json, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "https://eipselligkered-hash.github.io/personal-care/"
res = []
def ok(n, c): res.append(bool(c)); print(("PASS " if c else "FAIL ") + n)
cfg = urllib.request.urlopen(BASE + "config.js").read().decode()
URL = re.search(r"supabaseUrl: '([^']+)'", cfg).group(1); KEY = re.search(r"supabaseAnonKey: '([^']+)'", cfg).group(1)
ok("config holds only the anon key", json.loads(__import__('base64').urlsafe_b64decode(KEY.split('.')[1] + '==')).get('role') == 'anon' and len(re.findall(r"eyJ[\w-]+\.[\w-]+\.[\w-]+", cfg)) == 1)
for t in ["daily_items", "daily_logs", "grooming_jobs", "verruca_state", "verruca_logs", "checkups"]:
    req = urllib.request.Request(f"{URL}/rest/v1/personal_care_{t}?select=*", headers={"apikey": KEY, "Authorization": "Bearer " + KEY})
    try: body = urllib.request.urlopen(req).read().decode(); code = 200
    except urllib.error.HTTPError as e: code = e.code; body = e.read().decode()
    ok(f"anon read personal_care_{t} refused ({code})", code in (401, 403) or (code == 200 and body.strip() == "[]" and False))
    req = urllib.request.Request(f"{URL}/rest/v1/personal_care_{t}", data=b"{}", method="POST", headers={"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
    try: urllib.request.urlopen(req); code = 200
    except urllib.error.HTTPError as e: code = e.code
    ok(f"anon write personal_care_{t} refused ({code})", code in (401, 403))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="en-IE")
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.wait_for_selector(".login")
    ok("live: sign-in screen", "Send sign-in email" in pg.inner_text("#view"))
    ok("live: no page errors", not errs)
    pg.wait_for_timeout(1500)
    ok("live: service worker registered", pg.evaluate("navigator.serviceWorker.getRegistrations().then(r=>r.length)") >= 1)
    ok("live: manifest + icon load", pg.evaluate("fetch('manifest.webmanifest').then(r=>r.ok)") and pg.evaluate("fetch('icons/icon-192.png').then(r=>r.ok)"))
    pg.screenshot(path="screenshots/live-login.png")
    b.close()
print(f"{sum(res)}/{len(res)} passed"); sys.exit(0 if all(res) else 1)
