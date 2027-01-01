// Pure helpers (no DOM) - tested in tests/logic.test.js
export const TZ = 'Europe/Dublin';
export const PERIODS = [
  { key: 'morning', label: 'Morning', ico: '🌤️' },
  { key: 'afternoon', label: 'Afternoon', ico: '☀️' },
  { key: 'evening', label: 'Evening', ico: '🌙' },
];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n) => String(n).padStart(2, '0');
const parse = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = (d) => d.toISOString().slice(0, 10);
// today's date (YYYY-MM-DD) in Ireland, whatever the phone's own time zone is set to
export function dublinToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function fmtDate(isoStr, { long = false } = {}) {
  if (!isoStr) return '';
  const d = parse(isoStr), s = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  return long ? `${DAYS[d.getUTCDay()]} ${s}` : s;
}
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
export function addDays(s, n) { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
export function addMonths(s, n) {   // calendar months; 31/08 + 6 months = 28/02 (or 29/02)
  const d = parse(s), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); return iso(d);
}
export const weekdayOf = (s) => parse(s).getUTCDay();
export const nextWeekdayOnOrAfter = (s, wd) => addDays(s, (wd - weekdayOf(s) + 7) % 7);
export function relDays(days) {   // 'due in 3 days' style wording
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `due in ${days} days`;
}
export function agoDays(days) {
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// ---- daily
export const SPLIT = {
  original: '8734186d-6d54-4046-ad53-986e3e66af1d',
  eating: 'ce6eddbf-da2f-5e5e-8aea-95da283df1c8',
  exercise: '32bea369-2b41-5537-a271-c5896edf3fab'
};
// A longer walk counts when done by Derek (or with nobody recorded) on Morning walk or Evening walk.
export function countingWalks(walks) {
  return (walks || []).filter((w) => {
    const name = String(w.art_items?.name ?? w.item_name ?? '').trim().toLowerCase();
    const isWalk = ['f35ffd76-0ff1-4a3a-bd8b-11e9a5bdb3f5', '33dd412a-5388-42b3-8f9b-9457aa69eb6b'].includes(w.item_id) || name === 'morning walk' || name === 'evening walk';
    return isWalk && w.longer_walk === true && w.who !== 'Peter' && (w.who == null || w.who === 'Derek');
  });
}
// Computed only for display: nothing here is written to personal_care_daily_logs.
export function derivedDaily(items, logs, walks, today) {
  const walk = countingWalks(walks).some((w) => w.done_on === today);
  const legacy = items.some((i) => i.id === SPLIT.original && i.retired_on) && logs.some((l) => l.item_id === SPLIT.original && l.log_date === today);
  const out = new Map();
  for (const i of items) {
    if (i.id === SPLIT.exercise && walk) out.set(i.id, 'Longer walk with Art ✓');
    else if ((i.id === SPLIT.eating || i.id === SPLIT.exercise) && legacy) out.set(i.id, 'Ticked today in the original eating & exercise check ✓');
  }
  return out;
}

const bySort = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.title).localeCompare(String(b.title));
export function dailyView(items, logs, today, derived = new Map()) {
  const done = new Set([...logs.filter((l) => l.log_date === today).map((l) => l.item_id), ...derived.keys()]);
  const groups = PERIODS.map((p) => ({ ...p, items: items.filter((i) => !i.retired_on && i.period === p.key).sort(bySort) })).filter((g) => g.items.length);
  const n = groups.reduce((a, g) => a + g.items.length, 0);
  const d = groups.reduce((a, g) => a + g.items.filter((i) => done.has(i.id)).length, 0);
  return { groups, done, n, d };
}
export const noteSteps = (note) => (note && note.includes('→') ? note.split('→').map((s) => s.trim()).filter(Boolean) : null);

// ---- weekly & grooming: next due = last done + every N days (or the next set weekday)
export function freqLabel(j) {
  if (j.weekday != null) return j.interval_days === 7 ? `Weekly on ${DAYS[j.weekday]}s` : `Every ${j.interval_days} days, on ${DAYS[j.weekday]}s`;
  if (j.interval_days === 7) return 'Weekly';
  if (j.interval_days === 14) return 'Every 2 weeks';
  if (j.interval_days === 1) return 'Daily';
  return `Every ${j.interval_days} days`;
}
// With a weekday set, the job is due on that day: the first one on or after (last done + interval - 3 days),
// so a weekly Saturday job done on any day of the week is next due on the following Saturday (or the one after if done on Fri).
export function groomNext(j, today) {
  if (j.weekday != null) {
    return j.last_done ? nextWeekdayOnOrAfter(addDays(j.last_done, Math.max(1, j.interval_days - 3)), j.weekday) : nextWeekdayOnOrAfter(today, j.weekday);
  }
  return j.last_done ? addDays(j.last_done, j.interval_days) : null;
}
const soonWindow = (j) => (j.weekday != null ? 2 : j.interval_days <= 7 ? 1 : j.interval_days <= 21 ? 3 : j.interval_days <= 60 ? 7 : 14);
// state: 'duenow' (never done, no fixed day) | 'overdue' | 'soon' | 'ok'
export function groomStatus(j, today) {
  const next = groomNext(j, today);
  if (!next) return { job: j, state: 'duenow', next: null, days: null, unlogged: true };
  const days = daysBetween(today, next);
  return { job: j, state: days < 0 ? 'overdue' : days <= soonWindow(j) ? 'soon' : 'ok', next, days, unlogged: !j.last_done };
}
const RANK = { overdue: 0, duenow: 1, soon: 2, ok: 3 };
export function groomView(jobs, today) {
  const rows = jobs.map((j) => groomStatus(j, today)).sort((a, b) => RANK[a.state] - RANK[b.state] || (a.days ?? -1e6) - (b.days ?? -1e6) || (a.job.sort_order ?? 0) - (b.job.sort_order ?? 0));
  return { now: rows.filter((r) => r.state === 'overdue' || r.state === 'duenow'), soon: rows.filter((r) => r.state === 'soon'), ok: rows.filter((r) => r.state === 'ok') };
}

// ---- check-ups
export function checkNext(c) {
  if (c.due_on && (!c.last_date || c.due_on > c.last_date)) return c.due_on;
  return c.last_date && c.interval_months ? addMonths(c.last_date, c.interval_months) : null;
}
// state: 'unlogged' | 'overdue' | 'soon' (within 30 days) | 'ok'
export function checkStatus(c, today) {
  const next = checkNext(c);
  if (!next) return { check: c, state: c.last_date ? 'ok' : 'unlogged', next: null, days: null };
  const days = daysBetween(today, next);
  return { check: c, state: days < 0 ? 'overdue' : days <= 30 ? 'soon' : 'ok', next, days };
}
const CRANK = { overdue: 0, unlogged: 1, soon: 2, ok: 3 };
export const checkView = (checks, today) => checks.map((c) => checkStatus(c, today))
  .sort((a, b) => CRANK[a.state] - CRANK[b.state] || (a.days ?? 1e6) - (b.days ?? 1e6) || (a.check.sort_order ?? 0) - (b.check.sort_order ?? 0));
export const intervalLabel = (m) => (!m ? 'No repeat' : m === 12 ? 'Every year' : m === 6 ? 'Every 6 months' : m % 12 === 0 ? `Every ${m / 12} years` : `Every ${m} months`);

// ---- verruca log (newest first)
export const vlogSorted = (logs) => logs.slice().sort((a, b) => b.log_date.localeCompare(a.log_date) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
