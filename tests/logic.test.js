import test from 'node:test';
import assert from 'node:assert/strict';
import { dublinToday, fmtDate, addDays, addMonths, daysBetween, groomNext, groomStatus, groomView, checkNext, checkStatus, checkView, dailyView, freqLabel, noteSteps, nextWeekdayOnOrAfter, vlogSorted, relDays } from '../src/logic.js';
import { SEED } from '../src/seed.js';

test('dates are dd/mm/yyyy', () => {
  assert.equal(fmtDate('2026-12-13'), '13/12/2026');
  assert.equal(fmtDate('2026-12-13', { long: true }), 'Sunday 13/12/2026');
});
test('Dublin date, not the device zone', () => {
  assert.equal(dublinToday(new Date('2026-07-01T23:30:00Z')), '2026-07-02');   // BST = UTC+1
  assert.equal(dublinToday(new Date('2026-12-13T23:59:00Z')), '2026-12-13');   // winter = UTC
  assert.equal(dublinToday(new Date('2026-12-14T00:00:00Z')), '2026-12-14');
});
test('date maths', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2026-10-01', 12), '2027-10-01');
  assert.equal(daysBetween('2026-12-13', '2026-12-19'), 6);
  assert.equal(nextWeekdayOnOrAfter('2026-12-13', 6), '2026-12-19');   // Sunday -> Saturday
  assert.equal(nextWeekdayOnOrAfter('2026-12-19', 6), '2026-12-19');
});
const T = '2026-12-13'; // Sunday
const beard = { interval_days: 7, weekday: null, last_done: null };
const bath = { interval_days: 7, weekday: 6, last_done: null };
const mask = { interval_days: 21, weekday: null, last_done: '2026-09-13' };
test('beard trim every 7 days', () => {
  assert.equal(groomStatus(beard, T).state, 'duenow');
  assert.equal(groomNext({ ...beard, last_done: '2026-12-13' }, T), '2026-12-20');
  assert.equal(groomStatus({ ...beard, last_done: '2026-12-13' }, T).state, 'ok');
  assert.equal(groomStatus({ ...beard, last_done: '2026-12-07' }, T).state, 'soon');       // due tomorrow
  assert.equal(groomStatus({ ...beard, last_done: '2026-12-06' }, T).state, 'soon');       // due today
  assert.equal(groomStatus({ ...beard, last_done: '2026-12-05' }, T).state, 'overdue');
});
test("Kiehl's mask is overdue (seed)", () => {
  const s = groomStatus(mask, T);
  assert.equal(s.next, '2026-10-04'); assert.equal(s.state, 'overdue'); assert.equal(s.days, -70);
});
test('Saturday bath: next due is the upcoming Saturday', () => {
  assert.equal(groomNext(bath, T), '2026-12-19');                       // never logged, today Sunday
  assert.equal(groomStatus(bath, T).state, 'ok'); assert.equal(groomStatus(bath, T).unlogged, true);
  assert.equal(groomStatus(bath, '2026-12-17').state, 'soon');            // Thursday: 2 days
  assert.equal(groomStatus(bath, '2026-12-19').days, 0);                  // Saturday: due today
  for (const [done, next] of [['2026-12-12', '2026-12-19'], ['2026-12-13', '2026-12-19'], ['2026-12-14', '2026-12-19'], ['2026-12-18', '2026-12-26'], ['2026-12-19', '2026-12-26']])
    assert.equal(groomNext({ ...bath, last_done: done }, T), next, 'done ' + done);
  assert.equal(groomStatus({ ...bath, last_done: '2026-12-05' }, T).state, 'overdue');   // missed last Saturday (12/12)
  assert.equal(groomStatus({ ...bath, last_done: '2026-12-12' }, '2026-12-19').state, 'soon');
});
test('view groups', () => {
  const v = groomView([beard, bath, mask].map((j, i) => ({ ...j, id: i, sort_order: i })), T);
  assert.deepEqual(v.now.map((r) => r.job.id), [2, 0]); assert.equal(v.ok.length, 1);
});
test('labels', () => {
  assert.equal(freqLabel(bath), 'Weekly on Saturdays'); assert.equal(freqLabel(beard), 'Weekly'); assert.equal(freqLabel(mask), 'Every 21 days');
  assert.equal(relDays(-70), '70 days overdue'); assert.equal(relDays(0), 'due today'); assert.equal(relDays(1), 'due tomorrow');
});
test('check-ups', () => {
  const work = { interval_months: 12, last_date: '2026-10-01', due_on: null };
  assert.equal(checkNext(work), '2027-10-01'); assert.equal(checkStatus(work, T).state, 'ok');
  assert.equal(checkStatus({ interval_months: 12, last_date: null, due_on: null }, T).state, 'unlogged');
  assert.equal(checkStatus({ interval_months: 6, last_date: '2026-06-01', due_on: null }, T).state, 'overdue');   // due 01/12
  assert.equal(checkStatus({ interval_months: 6, last_date: '2026-06-20', due_on: null }, T).state, 'soon');     // due 20/12
  assert.equal(checkNext({ interval_months: 12, last_date: '2026-12-13', due_on: '2027-10-15' }), '2027-10-15');   // manual date wins
  assert.equal(checkNext({ interval_months: 12, last_date: '2027-11-01', due_on: '2027-10-15' }), '2028-11-01');   // stale manual date ignored
  assert.equal(checkNext({ interval_months: null, last_date: '2026-10-01', due_on: null }), null);
  const v = checkView([{ id: 1, interval_months: 12, last_date: '2026-10-01' }, { id: 2, interval_months: 12, last_date: null }, { id: 3, interval_months: 6, last_date: '2026-06-01' }], T);
  assert.deepEqual(v.map((r) => r.check.id), [3, 2, 1]);
});
test('daily ticks reset with the date', () => {
  const items = SEED.daily_items, logs = [{ item_id: items[0].id, log_date: '2026-12-13' }, { item_id: items[1].id, log_date: '2026-12-12' }];
  const v = dailyView(items, logs, '2026-12-13'); assert.equal(v.n, 6); assert.equal(v.d, 1);
  assert.equal(dailyView(items, logs, '2026-12-14').d, 0);
  assert.deepEqual(v.groups.map((g) => [g.key, g.items.length]), [['morning', 3], ['evening', 3]]);
});
test('dental steps are shown in order', () => {
  const dental = SEED.daily_items.find((i) => i.title === 'Dental routine');
  assert.deepEqual(noteSteps(dental.note), ['1. Floss', '2. Water pick', '3. Mouthwash', "4. Brush 2 min, spit don't rinse"]);
  assert.equal(noteSteps('2.5 to 3 L across the day'), null);
});
test('seed matches the brief', () => {
  assert.equal(SEED.daily_items.length, 6); assert.equal(SEED.jobs.length, 3); assert.equal(SEED.checks.length, 4); assert.equal(SEED.vstate.length, 1);
  assert.equal(SEED.vstate[0].stage, 'Bazuka gel — not started yet');
  assert.equal(SEED.jobs.find((j) => j.title === "Kiehl's face mask").last_done, '2026-09-13');
  assert.equal(new Set([...SEED.daily_items, ...SEED.jobs, ...SEED.checks].map((r) => r.id)).size, 13);
});
test('verruca log newest first', () => {
  assert.deepEqual(vlogSorted([{ log_date: '2026-12-01' }, { log_date: '2026-12-13' }, { log_date: '2026-12-06' }]).map((l) => l.log_date), ['2026-12-13', '2026-12-06', '2026-12-01']);
});

test('daily: afternoon sits between morning and evening and counts towards progress', async () => {
  const { PERIODS } = await import('../src/logic.js');
  assert.deepEqual(PERIODS.map((p) => p.key), ['morning', 'afternoon', 'evening']);
  const items = [
    { id: 'e', period: 'evening', title: 'E', sort_order: 10 },
    { id: 'a2', period: 'afternoon', title: 'A2', sort_order: 20 },
    { id: 'm', period: 'morning', title: 'M', sort_order: 10 },
    { id: 'a1', period: 'afternoon', title: 'A1', sort_order: 10 }
  ];
  const v = dailyView(items, [{ item_id: 'a1', log_date: '2027-01-01' }, { item_id: 'a2', log_date: '2026-12-31' }], '2027-01-01');
  assert.deepEqual(v.groups.map((g) => g.key), ['morning', 'afternoon', 'evening']);
  assert.deepEqual(v.groups[1].items.map((i) => i.id), ['a1', 'a2']);
  assert.equal(v.n, 4);
  assert.equal(v.d, 1);
});
