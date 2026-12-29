import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheers, studyStreak, themeGrowth, suffix } from '../web/src/cheer-core.js';
import { addDays } from '../web/src/race-core.js';

const run = (from, n, d = { puzzles: 12 }) => Object.fromEntries(Array.from({ length: n }, (_, i) => [addDays(from, i), d]));
const ids = (p) => cheers({ name: 'Ayşe Yılmaz', ...p }).map((c) => c.id);

test('Otomatik not: sayı ekleri', () => {
  assert.deepEqual([1900, 2000, 1500, 1600, 2300].map((n) => `${n}'${suffix(n)}`), ["1900'ü", "2000'i", "1500'ü", "1600'ü", "2300'ü"]);
  assert.deepEqual([30, 33, 40, 25, 66, 7, 10, 50, 0].map((n) => suffix(n, 'abl')), ['dan', 'ten', 'tan', 'ten', 'dan', 'den', 'dan', 'den', 'dan']);
  assert.deepEqual([55, 62, 70, 86, 90, 100, 47, 60, 80].map((n) => suffix(n, 'dat')), ['e', 'ye', 'e', 'ya', 'a', 'e', 'ye', 'a', 'e']);
});

test('Otomatik not: seri; bugün çalışılmadıysa dünden sayılır, ara günde not çıkmaz', () => {
  const w = '2027-01-06'; // Wednesday: no weekly note
  assert.equal(studyStreak(run('2026-12-30', 7), w).n, 7);
  assert.ok(ids({ days: run('2026-12-30', 7), today: w }).includes('seri-7-2026-12-30'));
  assert.ok(ids({ days: run('2026-12-31', 7), today: w }).includes('seri-7-2026-12-31'));
  assert.equal(ids({ days: run('2027-01-01', 6), today: w }).length, 0); // 6 is not a milestone
});

test('Otomatik not: 4 gün ve daha uzun aradan dönene hoş geldin; hiç çalışmamışa not yok', () => {
  const back = cheers({ name: 'Ayşe Yılmaz', days: run('2026-12-20', 3), today: '2027-01-06' });
  assert.equal(back[0].id, 'donus-2026-12-22'); assert.match(back[0].title, /Tekrar hoş geldin Ayşe/); assert.ok(back[0].action);
  assert.ok(!ids({ days: run('2027-01-01', 2), today: '2027-01-05' }).some((x) => x.startsWith('donus')));
  assert.deepEqual(ids({ days: {}, today: '2027-01-06' }), []);
});

test('Otomatik not: hafta özeti yalnız pazartesi–salı, abartmadan', () => {
  const days = { ...run('2026-12-21', 2), ...run('2026-12-28', 4) };
  const c = cheers({ name: 'Ayşe', days, today: '2027-01-04' }).find((x) => x.id === 'hafta-2027-01-04');
  assert.equal(c.title, 'Geçen hafta 4 gün çalıştın'); assert.match(c.text, /48 bulmaca çözdün\. Önceki haftadan 2 gün fazla/);
  assert.ok(!ids({ days, today: '2027-01-06' }).some((x) => x.startsWith('hafta')));
  const less = cheers({ name: 'Ayşe', days: { ...run('2026-12-21', 6), ...run('2026-12-28', 2) }, today: '2027-01-04' }).find((x) => x.id.startsWith('hafta'));
  assert.match(less.text, /Bu haftanın hedefi: 3 gün/);
});

test('Otomatik not: puan rekoru, tema gelişimi ve dün', () => {
  const T = (k, i = 0) => Date.parse(k) + 3600e3 * i, today = '2027-01-06', days = { '2027-01-05': { okPuzzles: 16, puzzles: 20 } };
  const old = Array.from({ length: 30 }, (_, i) => [T('2026-12-20', i), 1850 + (i % 5) * 10]);
  assert.ok(ids({ days, today, ratings: [...old, [T('2027-01-05'), 1912]] }).includes('puan-1900'));
  assert.ok(!ids({ days, today, ratings: [...old, [T('2026-12-28'), 1920], [T('2027-01-05'), 1912]] }).some((x) => x.startsWith('puan')));
  const h = (k, ok, n) => Array.from({ length: n }, (_, i) => ({ t: T(k, i), ok: i < ok, themes: ['fork', 'short'] }));
  assert.deepEqual(themeGrowth([...h('2026-12-01', 3, 10), ...h('2027-01-04', 6, 10)], today, new Set(['short'])), { theme: 'fork', from: 30, to: 60 });
  assert.equal(themeGrowth([...h('2026-12-01', 3, 10), ...h('2027-01-04', 4, 10)], today), null);
  assert.ok(ids({ days, today }).includes('dun-2027-01-05'));
  assert.ok(!ids({ days: { '2027-01-05': { puzzles: 40 } }, today }).some((x) => x.startsWith('dun'))); // wrong answers do not count
});
