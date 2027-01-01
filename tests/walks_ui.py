"""Split evening checks, history and Art walks. Phone viewport; mock/stubbed data only.
usage: /workspace/.venv-pw/bin/python tests/walks_ui.py [base_url]
"""
import sys, json, base64, time, copy
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8771/"
OLD = "8734186d-6d54-4046-ad53-986e3e66af1d"
EAT = "ce6eddbf-da2f-5e5e-8aea-95da283df1c8"
EX = "32bea369-2b41-5537-a271-c5896edf3fab"
MORNING = "f35ffd76-0ff1-4a3a-bd8b-11e9a5bdb3f5"
EVENING = "33dd412a-5388-42b3-8f9b-9457aa69eb6b"
UID = "00000000-0000-0000-0000-000000000001"
errors, results = [], []
def ok(name, cond): results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name)

ITEMS = [
 {"id": "11111111-1111-4111-8111-111111111111", "period": "morning", "title": "Water", "note": None, "sort_order": 10},
 {"id": OLD, "period": "evening", "title": "End-of-day eating & exercise check", "note": "Original combined criteria", "sort_order": 38, "retired_on": "2027-01-01"},
 {"id": EAT, "period": "evening", "title": "End-of-day eating check", "note": "Eaten properly = lunch + a proper evening meal (not just snacks/skipped).", "sort_order": 36},
 {"id": EX, "period": "evening", "title": "End-of-day exercise check", "note": "Exercise slot = gym session or longer dog walk done, or still planned and protected.", "sort_order": 37},
 {"id": "602fc66d-f995-42d8-8299-6712df7cfe74", "period": "evening", "title": "Evening finished on time", "note": None, "sort_order": 39},
]
def walk(who="Derek", longer=True, day="2027-01-02", item=MORNING):
 return {"id": "walk-" + item, "item_id": item, "done_on": day, "who": who, "longer_walk": longer,
         "art_items": {"name": "Morning walk" if item == MORNING else "Evening walk" if item == EVENING else "Breakfast"}}

with sync_playwright() as p:
 b = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
 opts = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="en-IE", timezone_id="America/Los_Angeles", service_workers="block")

 # Local mock backend
 ctx = b.new_context(**opts)
 pg = ctx.new_page()
 pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
 pg.on("pageerror", lambda e: errors.append(str(e)))
 row = lambda name, page=None: (page or pg).locator(".item.daily").filter(has=(page or pg).get_by_text(name, exact=True))
 done = lambda name, page=None: row(name, page).locator(".tick").get_attribute("aria-pressed") == "true"
 pg.goto(BASE + "?backend=mock&today=2027-01-02&tab=daily"); pg.wait_for_selector(".progress")
 historical = [{"item_id": OLD, "log_date": "2026-12-28"}, {"item_id": OLD, "log_date": "2027-01-01"}]
 pg.evaluate("""a => {
   const d=JSON.parse(localStorage.getItem('pc.mock.v1'));
   d.personal_care_daily_items=a.items; d.personal_care_daily_logs=a.logs;
   localStorage.setItem('pc.mock.v1',JSON.stringify(d));
 }""", {"items": ITEMS, "logs": historical})
 def load(walks, day="2027-01-02"):
   pg.evaluate("w => localStorage.setItem('pc.mock.art.v1',JSON.stringify(w))", walks)
   pg.goto(BASE + f"?backend=mock&today={day}&tab=daily"); pg.wait_for_selector(".progress"); pg.wait_for_timeout(200)
 def logs(): return pg.evaluate("JSON.parse(localStorage.getItem('pc.mock.v1')).personal_care_daily_logs")

 load([])
 evening = pg.evaluate("""() => {
   const h=[...document.querySelectorAll('#view h2.sec')].find(e=>e.textContent.includes('Evening'));
   return [...h.nextElementSibling.querySelectorAll('.item .name')].map(e=>e.textContent);
 }""")
 ok("two evening checks adjacent, original retired", evening == ["End-of-day eating check", "End-of-day exercise check", "Evening finished on time"])
 ok("criteria shown", "lunch + a proper evening meal" in row("End-of-day eating check").inner_text() and "still planned and protected" in row("End-of-day exercise check").inner_text())
 ok("retired item excluded from progress", "0/4" in pg.inner_text(".progress"))

 load([walk("Derek")])
 ok("Derek longer walk ticks exercise", done("End-of-day exercise check") and not done("End-of-day eating check"))
 ok("walk note and progress", "Longer walk with Art ✓" in row("End-of-day exercise check").inner_text() and "1/4" in pg.inner_text(".progress"))
 ok("automatic tick not copied to logs", logs() == historical)
 row("End-of-day exercise check").locator(".tick").tap(); pg.wait_for_timeout(150)
 ok("tapping automatic tick explains source", done("End-of-day exercise check") and "longer walk with Art" in pg.inner_text("#toast") and logs() == historical)
 pg.screenshot(path="/tmp/personal-care-walks.png", full_page=True)
 ok("no horizontal scroll", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))

 load([walk(None, item=EVENING)])
 ok("unspecified person evening walk counts", done("End-of-day exercise check"))
 pg.evaluate("""() => { localStorage.setItem('pc.mock.art.v1','[]'); document.dispatchEvent(new Event('visibilitychange')); }""")
 pg.wait_for_timeout(300)
 ok("removed walk clears automatic tick", not done("End-of-day exercise check"))

 for name, w in [
   ("Peter excluded", walk("Peter")),
   ("normal walk excluded", walk("Derek", False)),
   ("legacy null walk excluded", walk("Derek", None)),
   ("yesterday excluded", walk("Derek", True, "2027-01-01")),
   ("tomorrow excluded", walk("Derek", True, "2027-01-03")),
   ("non-walk excluded", walk("Derek", True, item="33333333-3333-4333-8333-333333333333")),
 ]:
   load([w]); ok(name, not done("End-of-day exercise check"))

 load([walk("Peter", item=MORNING), walk("Derek", item=EVENING)])
 ok("Derek walk counts alongside Peter's", done("End-of-day exercise check"))
 load([])
 row("End-of-day exercise check").locator(".tick").tap(); pg.wait_for_timeout(200)
 ok("manual gym tick saved", done("End-of-day exercise check") and any(l["item_id"] == EX and l["log_date"] == "2027-01-02" for l in logs()))
 load([walk()])
 ok("manual and automatic count once", "1/4" in pg.inner_text(".progress"))
 load([])
 ok("manual tick remains after walk removed", done("End-of-day exercise check"))
 row("End-of-day exercise check").locator(".tick").tap(); pg.wait_for_timeout(200)
 ok("manual tick can be removed", not done("End-of-day exercise check") and logs() == historical)
 row("End-of-day eating check").locator(".tick").tap(); pg.wait_for_timeout(200)
 ok("eating ticks independently", done("End-of-day eating check") and not done("End-of-day exercise check"))

 pg.click("[data-daily-history]"); pg.wait_for_selector("#history-sheet[open] .history-day")
 hist = pg.inner_text("#history-sheet")
 ok("history shows original combined checks", hist.count("End-of-day eating & exercise check") == 2 and "28/12/2026" in hist and "01/01/2027" in hist and "original" not in hist.lower())
 ok("history shows new check", "End-of-day eating check" in hist)
 pg.click("#history-sheet [data-close]")
 load([], "2027-01-01")
 ok("split day retains today's original completion", done("End-of-day eating check") and done("End-of-day exercise check"))
 row("End-of-day eating check").locator(".tick").tap(); pg.wait_for_timeout(150)
 ok("original logs remain unchanged", all(l in logs() for l in historical))
 load([], "2027-01-03")
 ok("following day starts fresh", "0/4" in pg.inner_text(".progress"))
 ok("mock: no console errors", not errors)
 if errors: print(errors)
 ctx.close()

 # Actual Supabase code path, with all database requests stubbed.
 ctx = b.new_context(**opts)
 b64 = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
 exp = int(time.time()) + 36000
 token = b64({"alg": "HS256", "typ": "JWT"}) + "." + b64({"sub": UID, "exp": exp, "role": "authenticated"}) + ".x"
 session = {"access_token": token, "refresh_token": "r", "expires_at": exp, "expires_in": 36000, "token_type": "bearer", "user": {"id": UID, "email": "test@example.com"}}
 ctx.add_init_script(f"if (!localStorage.getItem('personal-care-auth')) localStorage.setItem('personal-care-auth', {json.dumps(json.dumps(session))});")
 db = {"personal_care_daily_items": copy.deepcopy(ITEMS), "personal_care_daily_logs": copy.deepcopy(historical),
       "personal_care_grooming_jobs": [{"id": "job", "title": "Beard", "interval_days": 7, "sort_order": 0}],
       "personal_care_verruca_state": [{"id": "v", "stage": "Healing"}], "personal_care_verruca_logs": [],
       "personal_care_checkups": [{"id": "c", "title": "Dentist", "interval_months": 6, "sort_order": 0}]}
 state = {"fail": False, "walks": [walk(None, day="2027-01-02")]}
 calls = []
 def route(r):
   req = r.request; u = urlparse(req.url); table = u.path.split("/")[-1]; q = parse_qs(u.query)
   calls.append((req.method, table, q))
   if table == "art_ticks":
     if state["fail"]:
       return r.fulfill(status=403, content_type="application/json", body=json.dumps({"code": "42501", "message": "permission denied"}))
     ws = state["walks"]
     if "done_on" in q: ws = [w for w in ws if "eq." + w["done_on"] == q["done_on"][0]]
     return r.fulfill(status=200, content_type="application/json", body=json.dumps(ws))
   if req.method == "GET":
     data = db.get(table, [])
     if table == "personal_care_daily_logs" and "log_date" in q:
       data = [l for l in data if "eq." + l["log_date"] == q["log_date"][0]]
     return r.fulfill(status=200, content_type="application/json", body=json.dumps(data))
   if table == "personal_care_daily_logs":
     if req.method == "POST":
       body = json.loads(req.post_data); db[table].append(body if isinstance(body, dict) else body[0])
     elif req.method == "DELETE":
       db[table] = [l for l in db[table] if not ("eq." + l["item_id"] == q.get("item_id", [""])[0] and "eq." + l["log_date"] == q.get("log_date", [""])[0])]
     return r.fulfill(status=201, content_type="application/json", body="[]")
   return r.fulfill(status=200, content_type="application/json", body="[]")
 ctx.route("**/rest/v1/**", route)
 ctx.route("**/realtime/**", lambda r: r.abort())
 pg2 = ctx.new_page(); page_errors = []
 pg2.on("pageerror", lambda e: page_errors.append(str(e)))
 pg2.clock.set_fixed_time("2027-01-02T00:30:00Z")  # Los Angeles: still 01/01; Dublin: 02/01
 pg2.goto(BASE + "?tab=daily"); pg2.wait_for_selector(".walk-note", timeout=15000)
 ok("Dublin date used for automatic tick", done("End-of-day exercise check", pg2) and "02/01/2027" in pg2.inner_text("#today"))
 reads = [q for m, t, q in calls if t == "art_ticks"]
 ok("Art read filters today's longer walks", any(q.get("done_on") == ["eq.2027-01-02"] and q.get("longer_walk") == ["eq.true"] and "art_items" in q.get("select", [""])[0] for q in reads))
 ok("automatic tick sends no writes", all(m == "GET" for m, t, q in calls))
 cache = pg2.evaluate("JSON.parse(Object.entries(localStorage).find(([k])=>k.startsWith('pc.cache.'))[1])")
 ok("Art walks not stored in Personal Care cache", "art_ticks" not in json.dumps(cache) and "walk-" not in json.dumps(cache))

 pg2.click("[data-daily-history]"); pg2.wait_for_selector("#history-sheet[open] .history-day")
 hist = pg2.inner_text("#history-sheet")
 ok("Supabase history includes old and automatic entries", "28/12/2026" in hist and "End-of-day eating & exercise check" in hist and "Longer walk with Art ✓" in hist)
 pg2.click("#history-sheet [data-close]")

 state["fail"] = True
 pg2.reload(); pg2.wait_for_selector(".progress"); pg2.wait_for_timeout(500)
 ok("failed Art read leaves app usable", pg2.locator(".item.daily").count() == 4 and pg2.locator(".banner.conn").count() == 0 and not done("End-of-day exercise check", pg2))
 row("End-of-day exercise check", pg2).locator(".tick").tap(); pg2.wait_for_timeout(300)
 ok("manual exercise works when Art fails", done("End-of-day exercise check", pg2))

 state["fail"] = False
 pg2.reload(); pg2.wait_for_selector(".walk-note")
 ctx.set_offline(True); pg2.evaluate("window.dispatchEvent(new Event('offline'))"); pg2.wait_for_timeout(200)
 ok("offline keeps showing Personal Care", pg2.locator(".item.daily").count() == 4)
 pg2.click("[data-daily-history]"); pg2.wait_for_selector("#history-sheet[open] #history-body p")
 pg2.wait_for_timeout(200)
 ok("offline history responds", "Couldn’t load all history" in pg2.inner_text("#history-sheet"))
 ok("stubbed Supabase: no page errors", not page_errors)
 if page_errors: print(page_errors)
 ctx.close()
 b.close()
print(f"{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
