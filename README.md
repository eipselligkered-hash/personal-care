# Personal care – daily routine, grooming and check-ups

A small phone-first web app. Plain HTML/CSS/JS, no build step.
Same setup as the Chores and Car apps: **Supabase** (same project, same email sign-in) + **GitHub Pages** (free).

Live: <https://eipselligkered-hash.github.io/personal-care/> · Repo: <https://github.com/eipselligkered-hash/personal-care>

## Tabs
* **Daily** – simple tick boxes, split into **Morning** (skincare routine, supplements, water), **Afternoon** (mid-afternoon checks) and **Evening** (skincare routine, foot cream,
  dental routine with its steps in order). A progress count (e.g. 4/6) sits at the top. Ticks are saved per day (Irish date), so they
  stay in step across phones and **start fresh each morning**. Tap an item (or its circle) to tick it; ✎ edits it (name, morning/afternoon/evening, note);
  **+ Add item** adds more; delete has an Undo.
* **Weekly** – grooming jobs: Beard trim (every 7 days), Saturday bath (weekly, on Saturdays), Kiehl's face mask (every 21 days).
  Tap **✓ Done** to log today's date; the next due date is worked out (Undo for a few seconds). Flags: **Overdue** / **Due now** (never logged)
  in red, **Due soon** in amber (1 day for weekly jobs, 2 for set-weekday jobs, 3 for 2–3 weekly ones, 7 for monthly), **OK** in green.
  Tap a job's name to edit it (name, repeat every N days, optional day of the week, last done date, note) or delete it; **+ Add item**
  for other products or grooming jobs. A job with a set weekday (the bath) is due on that day: the first such day on or after
  *last done + (interval − 3 days)*, so a bath on any day next falls due on the following Saturday. Never logged: it shows the coming Saturday.
* **Health**
  * **Plantar verruca** – current stage and next steps (✎ to update) plus a weekly progress log (date + note, newest first;
    **+ Log progress** defaults to today; tap an entry to edit or delete).
  * **Check-ups** – Flu vaccine, Work health check, Dentist, GP check-up. Each shows last date, next due (last + repeat, or a date you set),
    and a red / amber / green flag. **Log** records today (or a date you pick, with an optional note) and works out the next one, with Undo.
    Tap the name to edit (repeat 3 months – 5 years, last done, optional next due date, note) or delete; **+ Add check-up**.
* ⚙ – backup download (JSON), sign out, how to add to the home screen.

Dates are dd/mm/yyyy. "Today" is always the Dublin date, whatever time zone the phone is in. Works offline for viewing
(last data cached on the phone); changes need a connection.

## Data (Supabase project `rwbiizjwvyssdyxjuqan`, same as Chores)
| Table | What |
|---|---|
| `personal_care_daily_items` | daily items: period (morning/afternoon/evening), title, note, sort order |
| `personal_care_daily_logs` | one row per tick: primary key `(owner_id, item_id, log_date)` – untick deletes it |
| `personal_care_grooming_jobs` | weekly/grooming jobs: interval_days, optional weekday (0 Sun – 6 Sat), last_done, note |
| `personal_care_verruca_state` | the verruca stage and next steps (one row per user) |
| `personal_care_verruca_logs` | the weekly progress log: log_date, note |
| `personal_care_checkups` | check-ups: interval_months, last_date, optional due_on, note |

Row-level security is on for every table: only the signed-in owner can read or write their rows (`owner_id = (select auth.uid())`),
and `anon` (logged out) has no access at all – same policies as the other apps. Each table has an owner index and an `updated_at` trigger.
The page only contains the anon key; the service key is never in the app.

## Setup / deploy
* `supabase/schema.sql` = tables, indexes, RLS, triggers. `supabase/seed.sql` = the starting rows for existing users.
  `supabase/setup.sql` = both together (idempotent – safe to run again; this is what was applied as the `personal_care_setup` migration).
  The app also adds the starting items on first sign-in if the account has none, so a new account needs no SQL for that.
* `python3 scripts/make_seed.py` regenerates `src/seed.js` and `supabase/*.sql` from one list.
* GitHub Pages serves the repo root (branch `main`). Bump `VERSION` in `sw.js` when you deploy changes.
* Tests: `npm test` (logic, node) · `python3 -m http.server 8771` then `tests/smoke_ui.py` (phone-sized browser, mock data;
  add a live URL as the first argument to run it against the deployed page, still with mock data) · `tests/live_check.py` (live sign-in screen, logged-out database access).
* Add `?backend=mock` to the address to try the app with local, throw-away data; `&today=2026-12-14` pretends it is another day.

## Sign-in
Email code (type the 6-digit code) or the link in the same email. If the link opens another app (Chores) instead, add
`https://eipselligkered-hash.github.io/personal-care/` to Supabase → Authentication → URL Configuration → Redirect URLs; typing the code always works.

## Eating, exercise and history
The evening list has separate eating and exercise checks. The original combined check is retired (hidden, not deleted), and its ticks remain unchanged.
**Daily history** at the bottom of the Daily tab shows all saved daily ticks, including the original check.
Today's longer walks are read directly from Art's app. A longer Morning walk or Evening walk by Derek (or with no person recorded) shows the exercise check as done,
without writing a tick to Personal Care. Exercise can still be ticked by hand, for example after the gym.
