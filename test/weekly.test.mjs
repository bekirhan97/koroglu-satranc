import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftWeek, weekTitle, dueOf, weakThemes, makeDraft, lastStudy } from '../web/src/weekly-core.js';

const chapters = [{ id: 'a' }];
const lessons = [1, 2, 3, 4].map((i) => ({ id: 'e' + i, ch: 'a', level: 3 }));
const cur = { chapters, lessons, byId: new Map(lessons.map((l) => [l.id, l])) };
const T = (theme, ok, n, diff) => ({ theme, ok, n, diff });
const report = (o = {}) => ({ ratings: { puzzles: { r: 1900 } }, puzzles: { themes: [T('fork', 5, 17, -150), T('pin', 14, 25, -120), T('mateIn1', 8, 8, -600), T('smotheredMate', 23, 24, -500)], last7: 30, last7ok: 20, reviewDue: 0, ...o.puzzles },
  activity: { days: [{ key: '2027-01-02', puzzles: 12 }, { key: '2027-01-03' }] }, endgame: {}, assignments: [], ...o.top });
const draft = (o, extra) => makeDraft({ student: { id: 's', name: 'Ayşe Yılmaz' }, report: report(o), week: '2027-01-04', today: '2027-01-04', cur, ...extra });

test('Haftalık ödev: pazartesi–perşembe taslak, son gün pazar', () => {
  assert.equal(draftWeek('2027-01-04'), '2027-01-04'); assert.equal(draftWeek('2027-01-07'), '2027-01-04');
  assert.equal(draftWeek('2027-01-08'), null); assert.equal(draftWeek('2027-01-10'), null);
  assert.equal(weekTitle('2027-01-04'), 'Haftalık ödev · 4 Ocak');
  const d = new Date(dueOf('2027-01-04')); assert.equal(d.getDate(), 10); assert.equal(d.getHours(), 23);
});

test('Haftalık ödev: gerçekten yanlış yaptığı temalar; kolayda hepsini çözdüğü tema zayıf sayılmaz; son verilen tema bekler', () => {
  const th = report().puzzles.themes;
  assert.deepEqual(weakThemes(th).map((t) => t.theme), ['fork', 'pin']);
  assert.deepEqual(weakThemes(th, { recent: ['fork'], rating: 1900 }).map((t) => t.theme), ['pin', 'deflection']);
  assert.equal(weakThemes([], { rating: 1500 }).length, 2);
  assert.ok(!weakThemes([T('fork', 9, 9, 0)], { rating: 1500 }).some((t) => t.theme === 'fork')); // already good at it
});

test('Haftalık ödev: normal, ara veren, yarım bırakan ve tahminle çözen öğrenci', () => {
  const n = draft();
  assert.equal(n.kind, 'normal'); assert.equal(n.sets.length, 2); assert.equal(n.endgames.length, 2); assert.deepEqual([n.sets[0].min, n.sets[0].max], [1550, 1850]);
  assert.match(n.note, /^Merhaba Ayşe! Bu haftanın konusu: fork ve pin\./);
  const b = draft({ top: { activity: { days: [{ key: '2026-12-07', strategy: 3 }, { key: '2027-01-03' }] } } });
  assert.equal(b.kind, 'light'); assert.equal(b.sets.length, 1); assert.deepEqual(b.why, ['ara verdi']); assert.match(b.note, /özledik/);
  const given = [{ id: 'x', week: '2026-12-28', themes: ['fork'] }];
  assert.equal(draft({ top: { assignments: [{ id: 'x', pct: 0.2 }] } }, { given }).kind, 'light');
  const done = draft({ top: { assignments: [{ id: 'x', pct: 1 }] } }, { given });
  assert.equal(done.kind, 'normal'); assert.equal(done.sets[0].theme, 'pin');
  const h = draft({ puzzles: { last7: 172, last7ok: 45, reviewDue: 323 } });
  assert.equal(h.sets[0].max, 1650); assert.match(h.note, /Acele etme/); assert.match(h.note, /Tekrar/); assert.deepEqual(h.why, ['son hafta %26 doğru', '323 tekrar birikti']);
  assert.equal(lastStudy({ activity: { days: [{ key: '2027-01-03' }] } }), null);
});
