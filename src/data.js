// Data layer: MockBackend (localStorage, this device only) and SupabaseBackend (vendored supabase-js, email code / link, RLS).
// Both expose: init(), user, signIn(email), verifyCode(email, code), signOut(), load(today) -> { [table]: rows },
//              insert(table, row), update(table, id, patch), remove(table, id), seed(table, rows), setLog(itemId, date, on), onChange(cb)
import { SEED } from './seed.js?v=3';
export const T = {
  items: 'personal_care_daily_items', logs: 'personal_care_daily_logs', jobs: 'personal_care_grooming_jobs',
  vstate: 'personal_care_verruca_state', vlogs: 'personal_care_verruca_logs', checks: 'personal_care_checkups',
};
export const TABLES = Object.values(T);
export const isMissingTable = (err) => err?.code === 'PGRST205' || err?.code === '42P01' || /could not find the table|does not exist/i.test(String(err?.message || ''));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));
const AUTH_KEY = 'personal-care-auth';
const now = () => new Date().toISOString();
// column defaults the database fills in (mock only)
const DEFAULTS = {
  [T.items]: { note: null, sort_order: 0, period: 'morning' }, [T.jobs]: { interval_days: 7, weekday: null, last_done: null, note: null, sort_order: 0 },
  [T.vstate]: { stage: '', next_steps: null }, [T.vlogs]: { note: '' }, [T.checks]: { interval_months: null, last_date: null, due_on: null, note: null, sort_order: 0 },
};
const ORDER = { [T.items]: 'sort_order', [T.jobs]: 'sort_order', [T.checks]: 'sort_order', [T.vstate]: 'created_at', [T.vlogs]: 'log_date', [T.logs]: 'created_at' };

// First sign-in on a new account: add the starting items. Fixed ids, so two phones can't double them. The singleton verruca
// status is added if it's missing; the lists only if the account has none of them yet (so deleting an item never brings it back).
export async function seedIfEmpty(be, db) {
  let added = false;
  if (db[T.vstate] && !db[T.vstate].length) { await be.seed(T.vstate, SEED.vstate); added = true; }
  if (![T.items, T.jobs, T.checks].every((t) => db[t] && !db[t].length)) return added;
  await be.seed(T.items, SEED.daily_items); await be.seed(T.jobs, SEED.jobs); await be.seed(T.checks, SEED.checks);
  return true;
}

export class MockBackend {
  constructor(key = 'pc.mock.v1') { this.key = key; this.kind = 'mock'; this.user = { email: 'local mock (this device only)' }; this.cbs = []; }
  async init() {
    try { this.db = JSON.parse(localStorage.getItem(this.key) || 'null'); } catch { this.db = null; }
    this.db ||= Object.fromEntries(TABLES.map((t) => [t, []]));
    this.save();
    window.addEventListener('storage', (e) => { if (e.key === this.key && e.newValue) { this.db = JSON.parse(e.newValue); this.cbs.forEach((f) => f()); } });
    return true;
  }
  save() { localStorage.setItem(this.key, JSON.stringify(this.db)); }
  async signIn() {} async verifyCode() {} async signOut() {}
  async load(today) { const db = structuredClone(this.db); db[T.logs] = db[T.logs].filter((l) => l.log_date === today); return db; }
  async insert(t, row) { const r = { id: uid(), created_at: now(), updated_at: now(), ...(DEFAULTS[t] || {}), ...row }; this.db[t].push(r); this.save(); return structuredClone(r); }
  async update(t, id, patch) { const r = this.db[t].find((x) => x.id === id); if (!r) throw new Error('Not found'); Object.assign(r, patch, { updated_at: now() }); this.save(); return structuredClone(r); }
  async remove(t, id) {
    this.db[t] = this.db[t].filter((x) => x.id !== id);
    if (t === T.items) this.db[T.logs] = this.db[T.logs].filter((l) => l.item_id !== id);   // like the database's on delete cascade
    this.save();
  }
  async seed(t, rows) { for (const r of rows) if (!this.db[t].some((x) => x.id === r.id)) this.db[t].push({ created_at: now(), updated_at: now(), ...structuredClone(r) }); this.save(); }
  async loadDailyHistory() { return structuredClone(this.db[T.logs]); }
  async loadWalks(day = null) {
    const rows = JSON.parse(localStorage.getItem('pc.mock.art.v1') || '[]');
    return day ? rows.filter((w) => w.done_on === day) : rows;
  }
  async setLog(itemId, date, on) {
    const L = this.db[T.logs], i = L.findIndex((l) => l.item_id === itemId && l.log_date === date);
    if (on && i < 0) L.push({ item_id: itemId, log_date: date, created_at: now(), updated_at: now() });
    if (!on && i >= 0) L.splice(i, 1);
    this.save();
  }
  onChange(cb) { this.cbs.push(cb); }
  reset() { localStorage.removeItem(this.key); }
}

export class SupabaseBackend {
  constructor(url, anonKey) { this.url = url; this.anonKey = anonKey; this.kind = 'supabase'; this.user = null; }
  async init() {
    const { createClient } = await loadSupabase();
    // own storage key, so signing in or out here doesn't affect the other apps on the same site
    this.sb = createClient(this.url, this.anonKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: AUTH_KEY } });
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('access_token') && h.get('refresh_token')) {
      await this.sb.auth.setSession({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token') });
      history.replaceState(null, '', location.pathname + location.search);
    }
    const { data, error } = await this.sb.auth.getSession();
    this.user = data.session?.user || null;
    if (!this.user && error) this.user = savedSessionUser();
    this.sb.auth.onAuthStateChange((_e, s) => { const was = !!this.user; this.user = s?.user || null; if (was !== !!this.user) location.reload(); });
    return !!this.user;
  }
  async signIn(email) {
    const { error } = await this.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } });
    if (error) throw error;
  }
  async verifyCode(email, token) { const { error } = await this.sb.auth.verifyOtp({ email, token, type: 'email' }); if (error) throw error; }
  async signOut() { await this.sb.auth.signOut(); }
  async q(p) { const { data, error } = await p; if (error) throw error; return data; }
  async load(today) {
    const get = (t) => {
      let q = this.sb.from(t).select('*');
      if (t === T.logs) q = q.eq('log_date', today);                      // only today's ticks: tomorrow starts fresh
      return this.q(q.order(ORDER[t], { ascending: t !== T.vlogs }));
    };
    const rows = await Promise.all(TABLES.map(get));
    return Object.fromEntries(TABLES.map((t, i) => [t, rows[i]]));
  }
  async insert(t, row) { return this.q(this.sb.from(t).insert({ id: uid(), owner_id: this.user?.id, ...row }).select().single()); }
  async update(t, id, patch) { return this.q(this.sb.from(t).update(patch).eq('id', id).select().single()); }
  async remove(t, id) { await this.q(this.sb.from(t).delete().eq('id', id)); }
  async seed(t, rows) { await this.q(this.sb.from(t).upsert(rows.map((r) => ({ ...r, owner_id: this.user?.id })), { onConflict: 'id', ignoreDuplicates: true })); }
  async pages(make) {
    const all = [], size = 1000;
    for (let from = 0; ; from += size) {
      const data = await this.q(make().range(from, from + size - 1));
      all.push(...data);
      if (data.length < size) return all;
    }
  }
  async loadDailyHistory() {
    return this.pages(() => this.sb.from(T.logs).select('item_id,log_date').order('log_date', { ascending: false }).order('item_id'));
  }
  // Read Art's walks directly; never copied into Personal Care.
  async loadWalks(day = null) {
    return this.pages(() => {
      let q = this.sb.from('art_ticks').select('id,item_id,done_on,who,longer_walk,art_items!inner(name)')
        .eq('longer_walk', true).or('who.is.null,who.eq.Derek').order('done_on', { ascending: false }).order('id');
      if (day) q = q.eq('done_on', day);
      return q;
    });
  }
  // one row per (owner, item, day): ticking twice (two phones) can't double up
  async setLog(itemId, date, on) {
    if (on) await this.q(this.sb.from(T.logs).upsert({ owner_id: this.user?.id, item_id: itemId, log_date: date }, { onConflict: 'owner_id,item_id,log_date', ignoreDuplicates: true }));
    else await this.q(this.sb.from(T.logs).delete().eq('item_id', itemId).eq('log_date', date));
  }
  onChange(cb) {
    const ch = this.sb.channel('personal-care');
    TABLES.forEach((table) => ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => cb()));
    ['art_items', 'art_ticks'].forEach((table) => ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => cb()));
    ch.subscribe();
  }
}

function loadSupabase() {
  if (window.supabase?.createClient) return Promise.resolve(window.supabase);
  return new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = new URL('../vendor/supabase.js?v=3', import.meta.url).href;
    s.onload = () => (window.supabase?.createClient ? ok(window.supabase) : ko(new Error('supabase-js did not load')));
    s.onerror = () => ko(new Error('Could not load supabase-js (offline?)'));
    document.head.appendChild(s);
  });
}
function savedSessionUser() {
  try { const v = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); return v?.user || v?.currentSession?.user || null; } catch { return null; }
}

export function makeBackend(cfg = window.PC_CONFIG || {}) {
  const filled = cfg.supabaseUrl && !cfg.supabaseUrl.includes('YOUR-') && cfg.supabaseAnonKey && !cfg.supabaseAnonKey.includes('YOUR-');
  const mode = new URLSearchParams(location.search).get('backend') || cfg.backend || 'auto';
  if (mode === 'supabase' || (mode === 'auto' && filled)) return new SupabaseBackend(cfg.supabaseUrl, cfg.supabaseAnonKey);
  return new MockBackend();
}
