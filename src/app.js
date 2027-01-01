import { PERIODS, dublinToday, fmtDate, daysBetween, relDays, agoDays, dailyView, noteSteps, freqLabel, groomNext, groomView, DAYS,
  checkView, checkNext, intervalLabel, vlogSorted, derivedDaily, countingWalks, SPLIT } from './logic.js?v=3';
import { makeBackend, seedIfEmpty, isMissingTable, T } from './data.js?v=3';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);
const localToday = () => params.get('today') || dublinToday();   // YYYY-MM-DD, Europe/Dublin
const PROJECT = 'rwbiizjwvyssdyxjuqan';
const DASH = 'https://supabase.com/dashboard/project/' + PROJECT;
const TABS = ['daily', 'weekly', 'health'];
const LS = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('pc.' + k) || 'null'); localStorage.setItem('pc.' + k, JSON.stringify(v)); } catch { return null; } };

const be = makeBackend();
const state = { tab: TABS.includes(params.get('tab')) ? params.get('tab') : (LS('tab') || 'daily'), db: null, conn: '', seeded: false, day: localToday() };

// ---------- loading, offline cache, connection problems
let loadSeq = 0;
async function refresh() {
  const n = ++loadSeq; let db; const today = localToday(); state.day = today;
  try {
    if (be.kind !== 'mock' && !navigator.onLine) throw new Error('offline');
    db = await withTimeout(be.load(today));
    if (!state.seeded) { state.seeded = true; if (await seedIfEmpty(be, db)) db = await withTimeout(be.load(today)); }
  } catch (err) {
    if (n === loadSeq) {
      if (isMissingTable(err)) { state.conn = ''; renderSetup(); throw err; }
      state.conn = connProblem(err); if (state.db) render(); else renderUnreachable();
    }
    throw err;
  }
  if (n !== loadSeq) return;
  state.db = db; state.conn = ''; saveCache(db); render();
  refreshWalks(today);   // independent: a failed Art read never blocks Personal Care
}
let walkSeq = 0;
async function readWalks(day) {
  if (be.kind !== 'mock' && !navigator.onLine) throw new Error('offline');
  let timer;
  try {
    return await Promise.race([be.loadWalks(day), new Promise((_, ko) => { timer = setTimeout(() => ko(new Error('Timed out reading Art walks')), 5000); })]);
  } finally { clearTimeout(timer); }
}
async function refreshWalks(day) {
  const n = ++walkSeq;
  let walks = [];
  try {
    if (rows(T.items).some((i) => i.id === SPLIT.exercise && !i.retired_on)) walks = await readWalks(day);
  } catch { /* optional data: keep showing and ticking Personal Care normally */ }
  if (n !== walkSeq) return;
  state.walks = { day, walks };
  render();
}
const todaysWalks = (today) => (state.walks?.day === today ? state.walks.walks : []);
const withTimeout = (p) => Promise.race([p, new Promise((_, ko) => setTimeout(() => ko(new Error('Timed out reaching the database')), 15000))]);
const isNetErr = (err) => !navigator.onLine || /failed to fetch|networkerror|load failed|network|offline|fetch/i.test(String(err?.message || err));
const connProblem = (err) => (!navigator.onLine ? 'offline' : /jwt|token|not authenticated|auth session/i.test(String(err?.message || err)) ? 'auth' : 'unreachable');
const errMsg = (err) => (isNetErr(err) ? 'You’re offline or the database can’t be reached – not saved. Try again later.' : 'Couldn’t save – ' + (err?.message || err));
const offlineNow = () => be.kind !== 'mock' && !navigator.onLine;
function connMessage() {
  if (state.conn === 'offline') return '<b>You’re offline</b> – showing what was saved on this phone. Changes can’t be saved until you’re back online.';
  if (state.conn === 'auth') return '<b>Your sign-in has expired.</b> <button type="button" class="link" data-relogin>Sign in again</button>';
  return '<b>Can’t reach the database</b> – it may be paused (the free plan pauses after a week unused). Restore it at <a href="' + DASH + '" target="_blank" rel="noopener">supabase.com</a>, then tap Retry.';
}
const connBanner = () => (state.conn && state.conn !== 'updating' ? '<div class="banner conn" role="alert"><span>' + connMessage() + '</span><button type="button" class="ghost" data-retry>Retry</button></div>' : '');
function renderUnreachable() {
  if (!state.conn || state.conn === 'updating') state.conn = navigator.onLine ? 'unreachable' : 'offline';
  header();
  $('#view').innerHTML = '<div class="card conn-card" role="alert"><p>' + connMessage() + '</p><button type="button" class="primary wide" data-retry>Retry</button></div>';
}
function renderSetup() {
  header();
  $('#view').innerHTML = '<div class="card setup"><h2>One-time setup</h2>' +
    '<p>The personal care tables aren’t in the database yet. This takes about a minute and only touches new <code>personal_care_</code> tables.</p>' +
    '<ol><li><button type="button" class="ghost" data-copy-sql>📋 Copy setup SQL</button> <a href="supabase/setup.sql" target="_blank" rel="noopener">(or open it)</a></li>' +
    '<li>Open the <a href="' + DASH + '/sql/new" target="_blank" rel="noopener">Supabase SQL Editor</a>, paste it and tap <b>Run</b>.</li>' +
    '<li>Come back here and tap <b>Retry</b> – your starting items fill in automatically.</li></ol>' +
    '<button type="button" class="primary wide" data-retry>Retry</button></div>';
}
const cacheKey = () => (be.kind === 'supabase' && be.user?.id ? 'pc.cache.v1.' + be.user.id : null);
function saveCache(db) { const k = cacheKey(); if (k) try { localStorage.setItem(k, JSON.stringify({ saved_at: new Date().toISOString(), db })); } catch { /* full */ } }
function readCache() { const k = cacheKey(); try { return k ? JSON.parse(localStorage.getItem(k) || 'null') : null; } catch { return null; } }
const clearCaches = () => Object.keys(localStorage).filter((k) => k.startsWith('pc.cache.')).forEach((k) => localStorage.removeItem(k));
async function retry() {
  if (!be.ready) return location.reload();
  state.conn = 'updating'; if (state.db) render(); else $('#view').innerHTML = '<p class="empty">Loading…</p>';
  refresh().catch(console.error);
}
const fail = (err) => { console.error(err); toast(errMsg(err)); refresh().catch(() => {}); };
const rows = (t) => state.db?.[t] || [];
const find = (t, id) => rows(t).find((x) => x.id === id);

// optimistic local change, then save; on failure reload from the database
async function save(t, id, patch, { quiet = true } = {}) {
  if (offlineNow()) return fail(new Error('offline'));
  const r = find(t, id); if (r) Object.assign(r, patch); render();
  try { await be.update(t, id, patch); saveCache(state.db); } catch (err) { return fail(err); }
  if (!quiet) toast('Saved');
}
async function act(fn, msg) {
  if (offlineNow()) return fail(new Error('offline'));
  try { await fn(); await refresh(); if (msg) toast(msg); return true; } catch (err) { fail(err); return false; }
}

let toastTimer;
function toast(msg, undo) {
  const t = $('#toast'); clearTimeout(toastTimer);
  t.innerHTML = '<span>' + esc(msg) + '</span>' + (undo ? '<button id="undo">Undo</button>' : '');
  t.hidden = false;
  if (undo) $('#undo').onclick = async () => { t.hidden = true; try { await undo(); } catch (err) { fail(err); } };
  toastTimer = setTimeout(() => (t.hidden = true), 6000);
}

// ---------- rendering helpers
const bar = (n, of) => '<div class="bar" aria-hidden="true"><i style="width:' + (of ? Math.round((100 * n) / of) : 0) + '%"></i></div>';
function header() {
  $('#today').textContent = fmtDate(localToday(), { long: true }) + (be.kind === 'mock' ? ' · local mock' : '') + (state.conn === 'updating' ? ' · updating…' : '');
  $('#account').textContent = '⚙';
}
const notesHtml = (note) => {
  const steps = noteSteps(note);
  return steps ? '<ol class="steps" aria-label="In this order">' + steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' : note ? '<div class="note">' + esc(note) + '</div>' : '';
};

// ---------- Daily tab
function renderDaily() {
  const today = localToday(), derived = derivedDaily(rows(T.items), rows(T.logs), todaysWalks(today), today);
  const v = dailyView(rows(T.items), rows(T.logs), today, derived);
  const all = v.n > 0 && v.d === v.n;
  let h = '<div class="card progress ' + (all ? 'all-done' : '') + '"><div><b>' + v.d + '/' + v.n + '</b><span>done today</span></div>' + bar(v.d, v.n) +
    '<p class="muted small">' + (all ? 'All done for today. 🎉' : 'Resets every day (Irish time). Tap an item to tick it.') + '</p></div>';
  for (const g of v.groups) {
    h += '<h2 class="sec">' + g.ico + ' ' + g.label + ' <small>' + g.items.filter((i) => v.done.has(i.id)).length + '/' + g.items.length + '</small></h2><div class="list">';
    h += g.items.map((it) => {
      const on = v.done.has(it.id);
      return '<div class="item daily ' + (on ? 'is-on' : '') + '" data-id="' + esc(it.id) + '">' +
        '<button type="button" class="tick ' + (on ? 'done' : '') + '" data-daily-tick aria-pressed="' + on + '" aria-label="' + esc(it.title) + (on ? ' – done' : ' – not done') + '">✓</button>' +
        '<div class="body" role="button" tabindex="0" data-daily-tick><div class="name">' + esc(it.title) + '</div>' + notesHtml(it.note) + (derived.has(it.id) ? '<div class="note walk-note">' + esc(derived.get(it.id)) + '</div>' : '') + '</div>' +
        '<button type="button" class="edit-btn" data-edit-daily aria-label="Edit ' + esc(it.title) + '">✎</button></div>';
    }).join('') + '</div>';
  }
  if (!v.n) h += '<p class="calm">No items yet.</p>';
  return h + '<button type="button" class="ghost wide add" data-add-daily>+ Add item</button>' +
    '<button type="button" class="ghost wide add" data-daily-history>Daily history</button>';
}
async function tickDaily(id) {
  const day = localToday();
  const derived = derivedDaily(rows(T.items), rows(T.logs), todaysWalks(day), day);
  if (derived.has(id)) {
    const manual = rows(T.logs).some((l) => l.item_id === id && l.log_date === day);
    if (!manual) {
      const walk = id === SPLIT.exercise && countingWalks(todaysWalks(day)).some((w) => w.done_on === day);
      toast(walk ? 'Ticked by your longer walk with Art. Change the walk in Art’s app to remove this tick.' : 'You completed the original eating & exercise check today. It’s saved in Daily history.');
      return;
    }
  }
  if (offlineNow()) return fail(new Error('offline'));
  const today = localToday(), logs = rows(T.logs), on = logs.some((l) => l.item_id === id && l.log_date === today);
  if (on) state.db[T.logs] = logs.filter((l) => !(l.item_id === id && l.log_date === today)); else logs.push({ item_id: id, log_date: today });
  render();
  try { await be.setLog(id, today, !on); saveCache(state.db); } catch (err) { fail(err); }
}
function openDaily(it) {
  const isNew = !it; it ||= { title: '', period: state.lastPeriod || 'morning', note: '' };
  const d = sheet(head(isNew ? 'Add item' : 'Edit item') +
    '<label class="field">Item <input id="e-title" required maxlength="200" value="' + esc(it.title) + '"></label>' +
    '<label class="field">When <select id="e-period">' + PERIODS.map((p) => '<option value="' + p.key + '" ' + (p.key === it.period ? 'selected' : '') + '>' + p.label + '</option>').join('') + '</select></label>' +
    '<label class="field">Note <small class="muted">optional – e.g. what is in it, or steps separated by →</small><textarea id="e-note" rows="3" maxlength="500">' + esc(it.note || '') + '</textarea></label>' +
    btns(!isNew), async (d) => {
    const title = $('#e-title', d).value.trim(); if (!title) { $('#e-err', d).textContent = 'Give it a name.'; return false; }
    const patch = { title, period: $('#e-period', d).value, note: $('#e-note', d).value.trim() || null };
    state.lastPeriod = patch.period;
    if (isNew) { patch.sort_order = Math.max(0, ...rows(T.items).filter((x) => x.period === patch.period).map((x) => x.sort_order || 0)) + 10; await be.insert(T.items, patch); return 'Added'; }
    if (patch.period !== it.period) patch.sort_order = Math.max(0, ...rows(T.items).filter((x) => x.period === patch.period).map((x) => x.sort_order || 0)) + 10;
    await be.update(T.items, it.id, patch); return 'Saved';
  });
  wireDelete(d, T.items, it, it.title, 'Today’s tick for this item is deleted too.');
  if (isNew) $('#e-title', d).focus();
}

// ---------- Weekly & grooming tab
const JOB_CHIP = { overdue: ['c-over', 'Overdue'], duenow: ['c-over', 'Due now'], soon: ['c-amber', 'Due soon'], ok: ['c-done', 'OK'] };
function jobWhen(r) {
  if (r.state === 'duenow') return 'Not logged yet';
  const when = fmtDate(r.next, { long: r.job.weekday != null });
  return 'Next ' + when + ' · ' + relDays(r.days);
}
function jobRow(r) {
  const j = r.job, [cls, label0] = JOB_CHIP[r.state], label = r.state === 'soon' && r.days === 0 ? 'Due today' : label0;
  return '<div class="item job s-' + r.state + '" data-id="' + esc(j.id) + '">' +
    '<div class="body" role="button" tabindex="0" data-edit-job><div class="name">' + esc(j.title) + '</div>' +
    '<div class="meta"><span class="chip ' + cls + '">' + label + '</span><span>' + esc(freqLabel(j)) + '</span></div>' +
    '<div class="note">' + esc(jobWhen(r)) + '</div>' +
    (r.state === 'duenow' ? '' : '<div class="note">' + (j.last_done ? 'Last done ' + fmtDate(j.last_done) : 'No date logged yet') + '</div>') +
    (j.note && j.note !== 'Saturdays' ? '<div class="note">' + esc(j.note) + '</div>' : '') + '</div>' +
    '<button type="button" class="done-btn" data-job-done aria-label="Done today: ' + esc(j.title) + '">✓<span>Done</span></button></div>';
}
function renderWeekly() {
  const jobs = rows(T.jobs), v = groomView(jobs, localToday());
  const sec = (title, list) => (list.length ? '<h2 class="sec">' + title + ' <small>' + list.length + '</small></h2><div class="list">' + list.map(jobRow).join('') + '</div>' : '');
  let h = '<p class="muted small hint">Tap <b>✓ Done</b> when you’ve done one – it saves today’s date and works out the next one. Red = needs doing, amber = due soon, green = fine.</p>';
  h += sec('Needs doing', v.now) + sec('Due soon', v.soon) + sec('All good', v.ok);
  if (!jobs.length) h += '<p class="calm">No jobs yet.</p>';
  else if (!v.now.length && !v.soon.length) h += '<p class="calm">Nothing due – all good. 👍</p>';
  return h + '<button type="button" class="ghost wide add" data-add-job>+ Add item</button>';
}
async function jobDone(id) {
  const j = find(T.jobs, id); if (!j) return;
  const prev = j.last_done, today = localToday();
  if (prev === today) return toast('Already done today');
  await save(T.jobs, id, { last_done: today });
  const nd = groomNext({ ...j, last_done: today }, today);
  toast('Done ' + fmtDate(today) + ' – next ' + fmtDate(nd, { long: j.weekday != null }), async () => { await be.update(T.jobs, id, { last_done: prev }); await refresh(); });
}
function openJob(it) {
  const isNew = !it; it ||= { title: '', interval_days: 7, weekday: null, last_done: null, note: '' };
  const d = sheet(head(isNew ? 'Add item' : 'Edit item') +
    '<label class="field">What <input id="e-title" required maxlength="200" value="' + esc(it.title) + '" placeholder="e.g. Exfoliate, nail trim"></label>' +
    '<label class="field">Repeat every (days) <small class="muted">7 = weekly, 14 = every 2 weeks, 30 = about monthly</small><input id="e-days" type="number" inputmode="numeric" min="1" max="366" required value="' + esc(it.interval_days) + '"></label>' +
    '<label class="field">On a set day of the week? <select id="e-wd"><option value="">Any day</option>' + DAYS.map((n, i) => '<option value="' + i + '" ' + (it.weekday === i ? 'selected' : '') + '>' + n + 's</option>').join('') + '</select></label>' +
    '<label class="field">Last done <small class="muted">leave empty if not logged yet</small><input type="date" id="e-last" max="' + localToday() + '" value="' + esc(it.last_done || '') + '"></label>' +
    '<p class="muted small" id="e-next"></p>' +
    '<label class="field">Note <textarea id="e-note" rows="2" maxlength="500">' + esc(it.note || '') + '</textarea></label>' + btns(!isNew), async (d) => {
    const title = $('#e-title', d).value.trim(); if (!title) { $('#e-err', d).textContent = 'Give it a name.'; return false; }
    const days = Math.round(Number($('#e-days', d).value)); if (!(days >= 1 && days <= 366)) { $('#e-err', d).textContent = 'Repeat every 1 to 366 days.'; return false; }
    const last = $('#e-last', d).value || null;
    if (last && last > localToday()) { $('#e-err', d).textContent = 'Last done can’t be in the future.'; return false; }
    const wd = $('#e-wd', d).value, patch = { title, interval_days: days, weekday: wd === '' ? null : Number(wd), last_done: last, note: $('#e-note', d).value.trim() || null };
    if (isNew) { patch.sort_order = Math.max(0, ...rows(T.jobs).map((x) => x.sort_order || 0)) + 10; await be.insert(T.jobs, patch); return 'Added'; }
    await be.update(T.jobs, it.id, patch); return 'Saved';
  });
  const upd = () => {
    const wd = $('#e-wd', d).value, j = { interval_days: Number($('#e-days', d).value) || 7, weekday: wd === '' ? null : Number(wd), last_done: $('#e-last', d).value || null };
    const n = groomNext(j, localToday());
    $('#e-next', d).textContent = n ? 'Next due ' + fmtDate(n, { long: true }) : 'Not logged yet – shows as Due now.';
  };
  ['e-days', 'e-wd', 'e-last'].forEach((i) => { $('#' + i, d).oninput = upd; $('#' + i, d).onchange = upd; }); upd();
  wireDelete(d, T.jobs, it, it.title);
  if (isNew) $('#e-title', d).focus();
}

// ---------- Health tab
const CHK_CHIP = { overdue: ['c-over', 'Overdue'], unlogged: ['c-amber', 'Not logged yet'], soon: ['c-amber', 'Due soon'], ok: ['c-done', 'OK'] };
const vstate = () => rows(T.vstate)[0] || null;
const dayOf = (ts) => (ts ? dublinToday(new Date(ts)) : '');
function renderHealth() {
  const today = localToday(), vs = vstate(), logs = vlogSorted(rows(T.vlogs));
  let h = '<h2 class="sec">Plantar verruca</h2><div class="card vcard">' +
    '<div class="lbl">Current stage</div><div class="stage">' + (vs?.stage ? esc(vs.stage) : 'Not set') + '</div>' +
    '<div class="lbl">Next steps</div><div class="next">' + (vs?.next_steps ? esc(vs.next_steps) : '–') + '</div>' +
    '<p class="muted small">' + (vs?.updated_at && vs.updated_at !== vs.created_at ? 'Updated ' + fmtDate(dayOf(vs.updated_at)) : '') + '</p>' +
    '<button type="button" class="ghost wide" data-edit-vstate>✎ Update stage / next steps</button></div>';
  const last = logs[0], gap = last ? daysBetween(last.log_date, today) : null;
  h += '<div class="sec-row"><h2>Weekly progress log<small>' + logs.length + '</small></h2><button type="button" class="ghost" data-add-vlog>+ Log progress</button></div>';
  h += logs.length ? '<div class="list">' + logs.map((l) => '<div class="vrow" role="button" tabindex="0" data-id="' + esc(l.id) + '" data-edit-vlog><span class="d">' + fmtDate(l.log_date) + '</span>' +
    '<span class="n ' + (l.note ? '' : 'none') + '">' + (l.note ? esc(l.note) : 'No note') + '</span></div>').join('') + '</div>'
    : '<p class="calm">Nothing logged yet. Add a short note once a week – e.g. “applied gel, looks the same”.</p>';
  if (last) h += '<p class="muted small hint">Last entry ' + agoDays(gap) + (gap > 7 ? ' – due a new one.' : '.') + '</p>';
  const cv = checkView(rows(T.checks), today);
  h += '<h2 class="sec">Check-ups <small>' + cv.length + '</small></h2>';
  h += cv.length ? '<div class="list">' + cv.map(checkRow).join('') + '</div>' : '<p class="calm">No check-ups yet.</p>';
  return h + '<button type="button" class="ghost wide add" data-add-check>+ Add check-up</button>';
}
function checkRow(r) {
  const c = r.check, [cls, label] = CHK_CHIP[r.state];
  return '<div class="item chk s-' + r.state + '" data-id="' + esc(c.id) + '">' +
    '<div class="body" role="button" tabindex="0" data-edit-check><div class="name">' + esc(c.title) + '</div>' +
    '<div class="meta"><span class="chip ' + cls + '">' + label + '</span><span>' + intervalLabel(c.interval_months) + '</span></div>' +
    '<div class="note">' + (c.last_date ? 'Last ' + fmtDate(c.last_date) : 'Last: Not logged yet') + '</div>' +
    '<div class="note">' + (r.next ? 'Next ' + fmtDate(r.next) + ' · ' + relDays(r.days) : 'Next: set when you log it') + '</div>' +
    (c.note ? '<div class="note">' + esc(c.note) + '</div>' : '') + '</div>' +
    '<button type="button" class="log-btn" data-check-log aria-label="Log ' + esc(c.title) + '">Log</button></div>';
}
function openVstate() {
  const vs = vstate() || { stage: '', next_steps: '' };
  sheet(head('Plantar verruca') +
    '<label class="field">Current stage <input id="e-stage" maxlength="300" value="' + esc(vs.stage) + '" placeholder="e.g. Bazuka gel – week 2"></label>' +
    '<label class="field">Next steps <textarea id="e-next" rows="3" maxlength="1000">' + esc(vs.next_steps || '') + '</textarea></label>' + btns(false), async (d) => {
    const patch = { stage: $('#e-stage', d).value.trim(), next_steps: $('#e-next', d).value.trim() || null };
    if (vstate()) await be.update(T.vstate, vstate().id, patch); else await be.insert(T.vstate, patch);
    return 'Saved';
  });
  $('#e-stage').focus();
}
function openVlog(it) {
  const isNew = !it; it ||= { log_date: localToday(), note: '' };
  const d = sheet(head(isNew ? 'Log progress' : 'Edit entry') +
    '<label class="field">Date <input type="date" id="e-date" required max="' + localToday() + '" value="' + esc(it.log_date) + '"></label>' +
    '<label class="field">Note <textarea id="e-note" rows="4" maxlength="1000" placeholder="e.g. Applied gel. Smaller / same / sore?">' + esc(it.note || '') + '</textarea></label>' + btns(!isNew), async (d) => {
    const log_date = $('#e-date', d).value; if (!log_date) { $('#e-err', d).textContent = 'Pick a date.'; return false; }
    if (log_date > localToday()) { $('#e-err', d).textContent = 'The date can’t be in the future.'; return false; }
    const patch = { log_date, note: $('#e-note', d).value.trim() };
    if (isNew) await be.insert(T.vlogs, patch); else await be.update(T.vlogs, it.id, patch);
    return isNew ? 'Logged' : 'Saved';
  });
  wireDelete(d, T.vlogs, it, 'entry of ' + fmtDate(it.log_date));
}
function openCheck(it) {
  const isNew = !it; it ||= { title: '', interval_months: 12, last_date: null, due_on: null, note: '' };
  const opts = [[0, 'No repeat'], [3, 'Every 3 months'], [6, 'Every 6 months'], [12, 'Every year'], [24, 'Every 2 years'], [36, 'Every 3 years'], [60, 'Every 5 years']];
  if (it.interval_months && !opts.some((o) => o[0] === it.interval_months)) opts.push([it.interval_months, intervalLabel(it.interval_months)]);
  const d = sheet(head(isNew ? 'Add check-up' : 'Edit check-up') +
    '<label class="field">Check-up <input id="e-title" required maxlength="200" value="' + esc(it.title) + '" placeholder="e.g. Eye test"></label>' +
    '<label class="field">Repeat <select id="e-int">' + opts.map(([m, l]) => '<option value="' + m + '" ' + ((it.interval_months || 0) === m ? 'selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<label class="field">Last done <small class="muted">leave empty if not logged yet</small><input type="date" id="e-last" max="' + localToday() + '" value="' + esc(it.last_date || '') + '"></label>' +
    '<label class="field">Next due date <small class="muted">optional – use it to override the repeat, e.g. 01/10/2027 for next year’s flu jab</small><input type="date" id="e-due" value="' + esc(it.due_on || '') + '"></label>' +
    '<p class="muted small" id="e-nextinfo"></p>' +
    '<label class="field">Note <textarea id="e-note" rows="2" maxlength="500">' + esc(it.note || '') + '</textarea></label>' + btns(!isNew), async (d) => {
    const title = $('#e-title', d).value.trim(); if (!title) { $('#e-err', d).textContent = 'Give it a name.'; return false; }
    const last = $('#e-last', d).value || null;
    if (last && last > localToday()) { $('#e-err', d).textContent = 'Last done can’t be in the future.'; return false; }
    const patch = { title, interval_months: Number($('#e-int', d).value) || null, last_date: last, due_on: $('#e-due', d).value || null, note: $('#e-note', d).value.trim() || null };
    if (isNew) { patch.sort_order = Math.max(0, ...rows(T.checks).map((x) => x.sort_order || 0)) + 10; await be.insert(T.checks, patch); return 'Added'; }
    await be.update(T.checks, it.id, patch); return 'Saved';
  });
  const upd = () => { const n = checkNext({ interval_months: Number($('#e-int', d).value) || null, last_date: $('#e-last', d).value || null, due_on: $('#e-due', d).value || null });
    $('#e-nextinfo', d).textContent = n ? 'Next due ' + fmtDate(n) : 'No next date yet – it’s worked out when you log a visit.'; };
  ['e-int', 'e-last', 'e-due'].forEach((i) => { $('#' + i, d).oninput = upd; $('#' + i, d).onchange = upd; }); upd();
  wireDelete(d, T.checks, it, it.title);
  if (isNew) $('#e-title', d).focus();
}
function openCheckLog(c) {
  const d = sheet(head('Log ' + esc(c.title)) +
    '<label class="field">Date <small class="muted">defaults to today – change it if it was earlier</small><input type="date" id="e-date" required max="' + localToday() + '" value="' + localToday() + '"></label>' +
    '<label class="field">Note <small class="muted">optional – replaces the old note</small><textarea id="e-note" rows="2" maxlength="500"></textarea></label>' +
    '<p class="muted small" id="e-nextinfo"></p>' +
    '<div class="row-btns"><button type="button" class="ghost" data-close>Cancel</button><button class="primary">Save</button></div>', async (d) => {
    const date = $('#e-date', d).value; if (!date) { $('#e-err', d).textContent = 'Pick a date.'; return false; }
    if (date > localToday()) { $('#e-err', d).textContent = 'The date can’t be in the future.'; return false; }
    const prev = { last_date: c.last_date, note: c.note }, note = $('#e-note', d).value.trim() || null;
    await be.update(T.checks, c.id, { last_date: date, note });
    const n = checkNext({ ...c, last_date: date });
    return { msg: 'Logged ' + fmtDate(date) + (n ? ' – next ' + fmtDate(n) : ''), undo: async () => { await be.update(T.checks, c.id, prev); await refresh(); } };
  });
  const upd = () => { const n = checkNext({ ...c, last_date: $('#e-date', d).value || null }); $('#e-nextinfo', d).textContent = n ? 'Next due ' + fmtDate(n) : ''; };
  $('#e-date', d).oninput = upd; $('#e-date', d).onchange = upd; upd();
}

// ---------- daily history, including retired items
let historySeq = 0;
async function openDailyHistory() {
  const d = $('#history-sheet'), n = ++historySeq;
  d.innerHTML = head('Daily history') + '<div id="history-body"><p class="muted">Loading…</p></div>';
  d.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => d.close()));
  if (!d.open) d.showModal();
  let logs = null, offline = false;
  if (be.kind === 'mock' || navigator.onLine) {
    try { logs = await withTimeout(be.loadDailyHistory()); } catch { /* fall back to what's on the phone */ }
  }
  if (!logs) { logs = rows(T.logs); offline = true; }
  let walks = [], walksFailed = false;
  if (rows(T.items).some((i) => i.id === SPLIT.exercise)) {
    try { walks = countingWalks(await readWalks(null)); } catch { walksFailed = true; walks = countingWalks(todaysWalks(localToday())); }
  }
  if (n !== historySeq || !d.open) return;
  const items = new Map(rows(T.items).map((i) => [i.id, i]));
  const days = new Map();
  const add = (day, text) => { if (!days.has(day)) days.set(day, []); days.get(day).push(text); };
  for (const l of logs) {
    const it = items.get(l.item_id);
    add(l.log_date, (it ? it.title : 'Previous daily item') + (it?.retired_on ? ' (previous check)' : ''));
  }
  for (const day of new Set(walks.map((w) => w.done_on))) {
    const ex = items.get(SPLIT.exercise);
    if (ex) add(day, ex.title + ' – Longer walk with Art ✓');
  }
  const sorted = [...days.keys()].sort().reverse();
  let shown = 30;
  const body = $('#history-body', d);
  const draw = () => {
    body.innerHTML = (offline ? '<p class="muted small">Couldn’t load all history. Showing only the ticks saved on this phone.</p>' : '') +
      (walksFailed ? '<p class="muted small">Couldn’t load all walks from Art’s app.</p>' : '') +
      (sorted.length ? sorted.slice(0, shown).map((day) => '<div class="history-day"><h3>' + esc(fmtDate(day, { long: true })) + '</h3><ul>' +
        days.get(day).map((t) => '<li>✓ ' + esc(t) + '</li>').join('') + '</ul></div>').join('') : '<p class="muted">No daily ticks yet.</p>') +
      (sorted.length > shown ? '<button type="button" class="ghost wide" id="history-more">Show earlier days</button>' : '');
    const more = $('#history-more', d); if (more) more.onclick = () => { shown += 30; draw(); };
  };
  draw();
}

// ---------- main render
function render() {
  header();
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === state.tab));
  const fn = { daily: renderDaily, weekly: renderWeekly, health: renderHealth }[state.tab];
  $('#view').innerHTML = connBanner() + fn();
}

// ---------- sign-in (email code, or the link in the same email)
function renderLogin(msg = '', sentTo = '') {
  header(); $('#account').textContent = '';
  $('#view').innerHTML = '<div class="card login"><h2>Sign in</h2><p class="muted">Same account as the Chores app. We’ll email you a sign-in code – no password needed.</p>' +
    '<form id="login"><input type="email" id="email" required placeholder="you@example.com" autocomplete="email" value="' + esc(sentTo) + '"><button class="' + (sentTo ? 'ghost wide' : 'primary') + '">' + (sentTo ? 'Send again' : 'Send sign-in email') + '</button></form>' +
    (sentTo ? '<form id="code-form"><label class="field">Code from the email <input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" required placeholder="6-digit code"></label>' +
      '<button class="primary wide">Sign in</button></form><p class="muted small">Or open the link in the email on this phone.</p>' : '') +
    '<p class="' + (/Could not|wrong|expired|invalid/i.test(msg) ? 'err' : '') + '">' + esc(msg) + '</p></div>';
  $('#login').onsubmit = async (e) => {
    e.preventDefault(); const email = $('#email').value.trim();
    try { await be.signIn(email); renderLogin('Email sent to ' + email + '.', email); $('#code')?.focus(); } catch (err) { renderLogin('Could not send: ' + err.message, sentTo); }
  };
  const cf = $('#code-form');
  if (cf) cf.onsubmit = async (e) => {
    e.preventDefault(); const code = $('#code').value.replace(/\s+/g, '');
    try { await be.verifyCode(sentTo, code); location.reload(); }
    catch (err) { renderLogin(/expired|invalid/i.test(err.message) ? 'That code is wrong or has expired – check the latest email, or send a new one.' : 'Could not sign in: ' + err.message, sentTo); }
  };
}

// ---------- sheets: add / edit
function sheet(html, onSubmit) {
  const d = $('#edit-sheet');
  d.innerHTML = '<form id="edit-form" novalidate>' + html + '<p class="err" id="e-err"></p></form>';
  d.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => d.close()));
  $('#edit-form', d).onsubmit = async (e) => {
    e.preventDefault();
    if (offlineNow()) { $('#e-err', d).textContent = errMsg(new Error('offline')); return; }
    try { const res = await onSubmit(d); if (res === false) return; d.close(); await refresh().catch(() => {}); if (typeof res === 'string') toast(res); else if (res) toast(res.msg, res.undo); }
    catch (err) { $('#e-err', d).textContent = errMsg(err); }
  };
  if (!d.open) d.showModal();
  return d;
}
const head = (t) => '<div class="sheet-head"><h2>' + t + '</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>';
const btns = (canDelete) => '<div class="row-btns"><button type="button" class="ghost" data-close>Cancel</button><button class="primary">Save</button></div>' + (canDelete ? '<button type="button" class="ghost wide danger" data-delete>🗑 Delete</button>' : '');
function wireDelete(d, t, it, label, extra = '') {
  const b = $('[data-delete]', d); if (!b) return;
  b.onclick = async () => {
    if (!confirm('Delete “' + label + '”?' + (extra ? ' ' + extra : ''))) return;
    d.close();
    const { id, owner_id, created_at, updated_at, ...copy } = it;
    await act(() => be.remove(t, it.id));
    toast('Deleted – ' + label, async () => { await be.insert(t, copy); await refresh(); });
  };
}

// ---------- settings
async function downloadBackup() {
  let db = state.db, note = '';
  try { db = await be.load(localToday()); } catch { note = ' (from the copy on this phone – offline)'; }
  const data = { app: 'personal-care', format: 1, exported_at: new Date().toISOString(), account: be.user?.email || null, ...db };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = 'personal-care-backup-' + localToday() + '.json'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup saved: ' + a.download + note);
}
function openSettings() {
  const d = $('#settings');
  d.innerHTML = '<div class="sheet-head"><h2>Settings</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>' +
    '<h3>Backup</h3><p class="muted small">A file with your daily items, weekly jobs, verruca log and check-ups (today’s ticks only).</p>' +
    '<button type="button" class="ghost wide" id="backup" ' + (state.db ? '' : 'disabled') + '>⬇ Download backup</button>' +
    '<h3>Account</h3><p class="muted small">' + (be.kind === 'mock' ? 'Local mock data (this device only).' : 'Signed in as ' + esc(be.user?.email || '')) + '</p>' +
    '<button type="button" class="ghost wide" id="acct">' + (be.kind === 'mock' ? 'Reset mock data' : 'Sign out') + '</button>' +
    '<p class="muted small">Add to Home Screen: iPhone Safari → Share → Add to Home Screen; Android Chrome → ⋮ → Add to Home screen / Install app.</p>';
  $('[data-close]', d).onclick = () => d.close();
  $('#backup', d).onclick = downloadBackup;
  $('#acct', d).onclick = async () => {
    if (be.kind === 'mock') { if (confirm('Reset the local mock data?')) { be.reset(); location.reload(); } return; }
    if (confirm('Sign out on this phone?')) { clearCaches(); await be.signOut().catch(() => {}); location.reload(); }
  };
  if (!d.open) d.showModal();
}

// ---------- events
const view = $('#view');
view.addEventListener('click', async (e) => {
  const b = e.target.closest('button'), ds = b?.dataset || {};
  if (ds.retry !== undefined) return retry();
  if (ds.relogin !== undefined) { clearCaches(); await be.signOut().catch(() => {}); return location.reload(); }
  if (ds.copySql !== undefined) {
    try { const sql = await (await fetch('supabase/setup.sql', { cache: 'no-cache' })).text(); await navigator.clipboard.writeText(sql); toast('Copied – now paste it in the SQL Editor'); }
    catch { window.open('supabase/setup.sql', '_blank'); }
    return;
  }
  if (!state.db) return;
  const host = e.target.closest('[data-id]'), id = host?.dataset.id, has = (a) => e.target.closest('[' + a + ']');
  // daily
  if (has('data-edit-daily') && id) return openDaily(find(T.items, id));
  if (has('data-daily-tick') && id) return tickDaily(id);
  if (ds.addDaily !== undefined) return openDaily(null);
  if (ds.dailyHistory !== undefined) return openDailyHistory();
  // weekly
  if (ds.jobDone !== undefined && id) return jobDone(id);
  if (ds.addJob !== undefined) return openJob(null);
  if (has('data-edit-job') && id) return openJob(find(T.jobs, id));
  // health
  if (ds.editVstate !== undefined) return openVstate();
  if (ds.addVlog !== undefined) return openVlog(null);
  if (has('data-edit-vlog') && id) return openVlog(find(T.vlogs, id));
  if (ds.checkLog !== undefined && id) return openCheckLog(find(T.checks, id));
  if (ds.addCheck !== undefined) return openCheck(null);
  if (has('data-edit-check') && id) return openCheck(find(T.checks, id));
});
view.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); } });
function showTab(tab) { state.tab = tab; LS('tab', tab); $('#toast').hidden = true; if (state.db) render(); scrollTo(0, 0); }
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$('#account').onclick = () => openSettings();

(async () => {
  try {
    const ok = await be.init();
    be.ready = true;
    if (!ok) return renderLogin();
    const cached = readCache();
    if (cached?.db) { state.db = cached.db; state.conn = 'updating'; render(); }
    let rt; be.onChange(() => { clearTimeout(rt); rt = setTimeout(() => refresh().catch(console.error), 400); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && state.db) refresh().catch(console.error); });
    window.addEventListener('focus', () => { if (!document.hidden && state.db) refreshWalks(localToday()); });
    window.addEventListener('online', () => { if (state.conn) retry(); });
    window.addEventListener('offline', () => { if (state.db && be.kind !== 'mock') { state.conn = 'offline'; render(); } });
    // a new day starts while the app is open: reload so the daily ticks start fresh
    setInterval(() => { if (state.db && localToday() !== state.day && !$('dialog[open]')) refresh().catch(console.error); }, 30000);
    await refresh().catch(console.error);
  } catch (err) { console.error(err); state.conn = connProblem(err); renderUnreachable(); }
  finally {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
  }
})();
