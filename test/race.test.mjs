import { test } from 'node:test';
import assert from 'node:assert/strict';
import { raceCount, raceCalc, countedIn, myWeek, weekPoints, mondayOf, addDays, pctOf, RACE_START } from '../web/src/race-core.js';

const T = (n) => ({ okPuzzles: n });
// n days with c correct from the Monday of a week
const fill = (mon, n, c) => Object.fromEntries(Array.from({ length: n }, (_, i) => [addDays(mon, i), T(c)]));
const row = (rows, w, id) => rows.find((r) => r.week === w && r.id === id);

test('Yarış: bir günün doğru sayısı; Storm/Rush en çok 5, yanlışlar ve bozuk değerler sayılmaz', () => {
  assert.equal(raceCount({ puzzles: 40, okPuzzles: 6, okReviews: 3 }), 9);
  assert.equal(raceCount({ okPuzzles: 5, okFast: 30 }), 10);
  assert.equal(raceCount({ okFast: 30 }), 5);
  assert.equal(raceCount({ puzzles: 50 }), 0);
  assert.equal(raceCount({ okPuzzles: '99', okReviews: -4 }), 0);
  assert.equal(raceCount(undefined), 0);
});

test('Yarış: hafta Pazartesi başlar, haftada en çok 5 puan, 15 doğru yıldız', () => {
  assert.equal(mondayOf('2027-01-10'), '2027-01-04'); assert.equal(mondayOf('2027-01-04'), '2027-01-04');
  const w = myWeek({ ...fill('2027-01-04', 6, 10), '2027-01-10': T(15) }, 10, '2027-01-10');
  assert.equal(weekPoints(w), 5); assert.equal(w.filter((d) => d.star).length, 1); assert.equal(w[6].today, true);
  assert.equal(myWeek({}, 10, '2027-01-05').filter((d) => d.future).length, 5);
});

test('Yarış: grup yüzdesi; hiç girmeyen sayılmaz, hafta ortasından sonra başlayan gelecek hafta katılır', () => {
  const w = RACE_START;
  const rows = raceCalc([
    { id: 'a', team: 'G', days: { '2026-12-01': T(1), ...fill(w, 5, 10) } },
    { id: 'b', team: 'G', days: { '2026-12-01': T(1), ...fill(w, 2, 15) } },
    { id: 'c', team: 'G', days: {} },
    { id: 'd', team: 'G', days: { [addDays(w, 3)]: T(20) } },
  ], addDays(w, 7));
  const r = row(rows, w, 'a');
  assert.equal(r.n, 2); assert.equal(r.team_pts, 7); assert.equal(pctOf(r.team_pts, r.n), 70);
  assert.equal(row(rows, w, 'b').stars, 2); assert.equal(row(rows, w, 'c').counted, false); assert.equal(row(rows, w, 'd').counted, false);
  assert.equal(row(rows, addDays(w, 7), 'd').counted, true); assert.equal(row(rows, addDays(w, 7), 'a').n, 3);
});

test('Yarış: 10 günden uzun ara veren sayılmaz; çarşambaya kadar dönen o hafta, sonra dönen gelecek hafta sayılır', () => {
  const w = RACE_START, on = (...ks) => Object.fromEntries(ks.map((k) => [k, { strategy: 1 }])); // any study counts as being active
  assert.equal(countedIn(on(addDays(w, -10)), w), true);
  assert.equal(countedIn(on(addDays(w, -11)), w), false);
  assert.equal(countedIn(on('2026-11-30', addDays(w, 2)), w), true);
  assert.equal(countedIn(on('2026-11-30', addDays(w, 3)), w), false);
  assert.equal(countedIn(on('2026-11-30', addDays(w, 3)), addDays(w, 7)), true);
  // two on a break: the two who study can still reach the goal
  const rows = raceCalc([{ id: 'a', team: 'K', days: fill(w, 5, 10) }, { id: 'o', team: 'K', days: fill(w, 4, 10) }, { id: 'd', team: 'K', days: on('2026-12-07') }, { id: 'm', team: 'K', days: on('2026-12-19') }], addDays(w, 6));
  assert.equal(row(rows, w, 'a').n, 2); assert.equal(pctOf(row(rows, w, 'a').team_pts, 2), 90);
});

test('Yarış: iki hafta üst üste %70 → hedef 15 ve öyle kalır; ısınma haftası sayılmaz', () => {
  const w = RACE_START, days = { ...fill(addDays(w, -7), 5, 10), ...fill(w, 5, 10), ...fill(addDays(w, 7), 4, 10), ...fill(addDays(w, 14), 5, 10) };
  const rows = raceCalc([{ id: 'a', team: 'G', days }], addDays(w, 21));
  assert.deepEqual(rows.map((r) => r.target), [10, 10, 10, 15, 15]);
  assert.equal(rows[3].pts, 0); // 10 correct is no longer a point
  const gap = raceCalc([{ id: 'a', team: 'G', days: { ...fill(w, 5, 10), ...fill(addDays(w, 7), 3, 10), ...fill(addDays(w, 14), 5, 10) } }], addDays(w, 21));
  assert.equal(gap[4].target, 10); // %60 in between breaks the run
});
