"""Runs the real Supabase code path with a fake signed-in session and a stubbed database (no real data touched), and checks
the requests the app sends: today's tick = upsert on (owner_id,item_id,log_date); untick = delete for that item + day;
the daily logs query only asks for today. usage: /workspace/.venv-pw/bin/python tests/rest_shape.py [base_url]"""
import sys, json, base64, time, re
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
sys.path.insert(0, __file__.rsplit('/', 2)[0])
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8771/"
res = []
def ok(n, c): res.append(bool(c)); print(("PASS " if c else "FAIL ") + n)
UID = "00000000-0000-0000-0000-000000000001"
ITEMS = [{"id": "11111111-1111-4111-8111-111111111111", "owner_id": UID, "period": "morning", "title": "Morning skincare routine", "note": None, "sort_order": 10},
         {"id": "22222222-2222-4222-8222-222222222222", "owner_id": UID, "period": "evening", "title": "Foot cream", "note": None, "sort_order": 20}]
TABLE = {"personal_care_daily_items": ITEMS, "personal_care_daily_logs": [], "personal_care_grooming_jobs": [{"id": "33333333-3333-4333-8333-333333333333", "owner_id": UID, "title": "Beard trim", "interval_days": 7, "weekday": None, "last_done": None, "note": None, "sort_order": 10}],
         "personal_care_verruca_state": [{"id": "44444444-4444-4444-8444-444444444444", "owner_id": UID, "stage": "x", "next_steps": None, "created_at": "2026-12-13T00:00:00Z", "updated_at": "2026-12-13T00:00:00Z"}],
         "personal_care_verruca_logs": [], "personal_care_checkups": [{"id": "55555555-5555-4555-8555-555555555555", "owner_id": UID, "title": "Dentist", "interval_months": 6, "last_date": None, "due_on": None, "note": None, "sort_order": 10}]}
log = []
def route(r):
    req = r.request; u = urlparse(req.url); tbl = u.path.split("/")[-1]; q = parse_qs(u.query)
    log.append((req.method, tbl, q, req.headers.get("prefer", ""), req.post_data))
    if req.method == "GET": return r.fulfill(status=200, content_type="application/json", body=json.dumps(TABLE.get(tbl, [])))
    if req.method == "POST": return r.fulfill(status=201, content_type="application/json", body="[]")
    return r.fulfill(status=204, body="")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="en-IE", service_workers="block")
    b64 = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
    exp = int(time.time()) + 36000
    tok = b64({"alg": "HS256", "typ": "JWT"}) + "." + b64({"sub": UID, "role": "authenticated", "exp": exp}) + ".x"
    sess = {"access_token": tok, "refresh_token": "r", "expires_at": exp, "expires_in": 36000, "token_type": "bearer", "user": {"id": UID, "email": "test@example.com"}}
    ctx.add_init_script(f"localStorage.setItem('personal-care-auth', {json.dumps(json.dumps(sess))})")
    ctx.route("**/rest/v1/**", route); ctx.route("**/realtime/**", lambda r: r.abort())
    pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE + "?today=2026-12-13&tab=daily"); pg.wait_for_selector(".progress")
    ok("signed-in: daily tab shows items from the database", "Morning skincare routine" in pg.inner_text("#view") and "0/2" in pg.inner_text(".progress"))
    gets = [l for l in log if l[0] == "GET" and l[1] == "personal_care_daily_logs"]
    ok("logs query is only today's date", gets and gets[0][2].get("log_date") == ["eq.2026-12-13"])
    ok("existing account: nothing re-seeded", not [l for l in log if l[0] == "POST"])
    log.clear()
    pg.locator(".item.daily", has_text="Foot cream").locator(".tick").tap(); pg.wait_for_timeout(500)
    posts = [l for l in log if l[0] == "POST" and l[1] == "personal_care_daily_logs"]
    ok("tick = upsert on (owner_id,item_id,log_date), ignore duplicates", posts and posts[0][2].get("on_conflict") == ["owner_id,item_id,log_date"] and "ignore-duplicates" in posts[0][3])
    body = json.loads(posts[0][4]) if posts else {}
    body = body[0] if isinstance(body, list) else body
    ok("tick body has owner, item and today's date", body.get("owner_id") == UID and body.get("item_id") == "22222222-2222-4222-8222-222222222222" and body.get("log_date") == "2026-12-13")
    log.clear()
    pg.locator(".item.daily", has_text="Foot cream").locator(".tick").tap(); pg.wait_for_timeout(500)
    dels = [l for l in log if l[0] == "DELETE" and l[1] == "personal_care_daily_logs"]
    ok("untick = delete for that item and day", dels and dels[0][2].get("item_id") == ["eq.22222222-2222-4222-8222-222222222222"] and dels[0][2].get("log_date") == ["eq.2026-12-13"])
    log.clear()
    pg.click("[data-tab=weekly]"); pg.locator(".item.job").locator("[data-job-done]").tap(); pg.wait_for_timeout(500)
    pats = [l for l in log if l[0] == "PATCH" and l[1] == "personal_care_grooming_jobs"]
    ok("Done = PATCH last_done today on that row", pats and json.loads(pats[0][4]) == {"last_done": "2026-12-13"} and pats[0][2].get("id") == ["eq.33333333-3333-4333-8333-333333333333"])
    ok("no page errors", not errs)
    # brand-new account: empty tables -> client seeds starting items
    for k in ("personal_care_daily_items", "personal_care_grooming_jobs", "personal_care_verruca_state", "personal_care_checkups"): TABLE[k] = []
    log.clear(); pg.goto(BASE + "?today=2026-12-13&tab=daily"); pg.wait_for_timeout(1500)
    seeded = sorted({l[1] for l in log if l[0] == "POST"})
    ok("empty account is seeded on first load", seeded == ["personal_care_checkups", "personal_care_daily_items", "personal_care_grooming_jobs", "personal_care_verruca_state"])
    b.close()
print(f"{sum(res)}/{len(res)} passed"); sys.exit(0 if all(res) else 1)
