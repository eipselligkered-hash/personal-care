"""Afternoon section test, phone-sized viewport, mock data only.
usage: /workspace/.venv-pw/bin/python tests/afternoon_ui.py [base_url]
"""
import sys, json
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8771/"
errors, results = [], []
def ok(name, cond): results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="en-IE", timezone_id="Europe/Dublin", service_workers="block")
    pg = ctx.new_page()
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(BASE + "?backend=mock&today=2026-12-12&tab=daily"); pg.wait_for_selector(".progress")
    def row(name): return pg.locator(".item.daily").filter(has=pg.get_by_text(name, exact=True))
    sections = lambda: [next((n for n in ["Morning", "Afternoon", "Evening"] if n in h), h) for h in pg.locator("#view h2.sec").all_inner_texts()]
    counts = lambda: pg.locator("#view h2.sec small").all_inner_texts()
    def section_items(name):
        return pg.evaluate("""name => {
          const h = [...document.querySelectorAll('#view h2.sec')].find(e => e.textContent.includes(name));
          return h ? [...h.nextElementSibling.querySelectorAll('.item .name')].map(e => e.textContent) : [];
        }""", name)
    row("Water").locator(".tick").tap()
    pg.wait_for_timeout(200)
    before = pg.evaluate("JSON.parse(localStorage.getItem('pc.mock.v1')).personal_care_daily_logs")
    pg.goto(BASE + "?backend=mock&today=2027-01-01&tab=daily"); pg.wait_for_selector(".progress")
    row("Water").locator(".tick").tap(); pg.wait_for_timeout(200)
    row("Water").locator("[data-edit-daily]").tap()
    ok("add/edit options in order", pg.locator("#e-period option").evaluate_all("els => els.map(e => e.value)") == ["morning", "afternoon", "evening"])
    pg.select_option("#e-period", "afternoon"); pg.click("#edit-form .primary")
    pg.wait_for_function("document.querySelectorAll('#view h2.sec').length === 3")
    ok("sections: Morning, Afternoon, Evening", sections() == ["Morning", "Afternoon", "Evening"])
    ok("moved item is in Afternoon", section_items("Afternoon") == ["Water"] and "Water" not in section_items("Morning"))
    ok("moved item keeps today's tick", "1/6" in pg.inner_text(".progress") and counts() == ["0/2", "1/1", "0/3"])
    stored = pg.evaluate("JSON.parse(localStorage.getItem('pc.mock.v1'))")
    ok("all logs retained", len(stored["personal_care_daily_logs"]) == 2 and all(l in stored["personal_care_daily_logs"] for l in before))
    styles = pg.locator("#view h2.sec").evaluate_all("""els => els.map(e => {
      const s = getComputedStyle(e); return [e.className,s.fontSize,s.color,s.margin,e.nextElementSibling.className].join('|');
    })""")
    ok("same style as other sections", len(set(styles)) == 1)
    pg.click("[data-add-daily]"); pg.fill("#e-title", "Afternoon tea")
    ok("new item defaults to last used period", pg.input_value("#e-period") == "afternoon")
    pg.select_option("#e-period", "evening"); pg.select_option("#e-period", "afternoon")
    pg.click("#edit-form .primary"); pg.wait_for_selector(".item.daily:has-text('Afternoon tea')")
    ok("new afternoon item appended", section_items("Afternoon") == ["Water", "Afternoon tea"])
    ok("progress includes new item", "1/7" in pg.inner_text(".progress") and counts() == ["0/2", "1/2", "0/3"])
    row("Afternoon tea").locator(".tick").tap(); pg.wait_for_timeout(200)
    ok("afternoon tick counts", "2/7" in pg.inner_text(".progress") and counts() == ["0/2", "2/2", "0/3"])
    pg.reload(); pg.wait_for_selector(".progress")
    ok("afternoon persists after reload", sections() == ["Morning", "Afternoon", "Evening"] and counts() == ["0/2", "2/2", "0/3"])
    row("Afternoon tea").locator(".tick").tap(); pg.wait_for_timeout(200)
    ok("afternoon untick counts", "1/7" in pg.inner_text(".progress") and counts()[1] == "1/2")
    pg.screenshot(path="/tmp/personal-care-afternoon.png", full_page=True)
    ok("no horizontal scroll", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
    row("Afternoon tea").locator("[data-edit-daily]").tap(); pg.select_option("#e-period", "evening"); pg.click("#edit-form .primary")
    pg.wait_for_timeout(300)
    ok("move to evening at end", section_items("Evening")[-1:] == ["Afternoon tea"] and section_items("Afternoon") == ["Water"])
    pg.goto(BASE + "?backend=mock&today=2026-12-12&tab=daily"); pg.wait_for_selector(".progress")
    ok("previous day tick still shown", row("Water").locator(".tick").get_attribute("aria-pressed") == "true")
    ok("no console errors", not errors)
    if errors: print(errors)
    b.close()
print(f"{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
