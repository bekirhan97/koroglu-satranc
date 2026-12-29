import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, planProgress, pickNext, startLevel, minutesLeft, planReport } from '../web/src/plan-core.js';

const chapters = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const items = [
  { id: 'a1', ch: 'a', level: 1 }, { id: 'a2', ch: 'a', level: 2 }, { id: 'a3', ch: 'a', level: 3 }, { id: 'a4', ch: 'a', level: 3 },
  { id: 'b1', ch: 'b', level: 3 }, { id: 'b2', ch: 'b', level: 3 }, { id: 'c1', ch: 'c', level: 4 },
];
const none = () => false;

test('Başlangıç seviyesi bulmaca puanından, en çok Orta', () => {
  assert.equal(startLevel(1100), 1);
  assert.equal(startLevel(1500), 2);
  assert.equal(startLevel(1900), 3);
  assert.equal(startLevel(2400), 3);
});

test('Sıradaki konumlar: seviyede kalır, bölüm her gün değişir, bitenler atlanır', () => {
  assert.deepEqual(pickNext(items, chapters, none, { n: 2, minLevel: 3, day: 0 }), ['a3', 'a4']);
  assert.deepEqual(pickNext(items, chapters, none, { n: 2, minLevel: 3, day: 1 }), ['b1', 'b2']);
  assert.deepEqual(pickNext(items, chapters, none, { n: 3, minLevel: 3, day: 1 }), ['b1', 'b2', 'a3']);
  const done = new Set(['a3', 'a4', 'b1', 'b2']);
  assert.deepEqual(pickNext(items, chapters, (x) => done.has(x.id), { n: 2, minLevel: 3, day: 0 }), ['c1'], 'seviye bitince bir üste geçer');
  assert.deepEqual(pickNext(items, chapters, (x) => x.level >= 3, { n: 2, minLevel: 3, day: 0 }), ['a2'], 'üstte bir şey kalmayınca en yüksek kalan seviye');
  assert.deepEqual(pickNext(items, chapters, () => true, { n: 2 }), []);
});

test('Plan: tekrar, zayıf temalar, oyunsonu, strateji; Tahmin Et gün aşırı', () => {
  const eg = { items, chapters, isDone: none };
  const st = { items: [{ id: 's1', ch: 'a', level: 3 }, { id: 's2', ch: 'a', level: 3 }, { id: 's3', ch: 'a', level: 3 }, { id: 's4', ch: 'a', level: 3 }], chapters, isDone: none };
  const p = buildPlan({ date: '2026-12-06', rating: 2000, due: 28, weak: ['fork', 'pin'], endgame: eg, strategy: st, gtm: { next: 'g1' } });
  const ks = p.items.map((i) => i.k);
  assert.deepEqual(ks.slice(0, 4), ['reviews', 'puzzles', 'endgames', 'strategy']);
  assert.equal(p.items[0].target, 10, 'tekrar en çok 10');
  assert.deepEqual(p.items[1].weak, ['fork', 'pin']);
  assert.equal(p.items[2].ids.length, 2);
  assert.deepEqual(p.items[3].ids, ['s1', 's2', 's3']);
  const p2 = buildPlan({ date: '2026-12-07', rating: 2000, due: 0, endgame: eg, strategy: st, gtm: { next: 'g1' } });
  assert.equal(ks.includes('gtm') !== p2.items.some((i) => i.k === 'gtm'), true, 'Tahmin Et bir gün var bir gün yok');
  assert.ok(!p2.items.some((i) => i.k === 'reviews'), 'bekleyen tekrar yoksa tekrar maddesi yok');
});

test('Plan: antrenörün günlük hedefi plana girer', () => {
  const p = buildPlan({ date: '2026-12-07', goal: { puzzles: 25, gtmGames: 1, openings: 8, playGames: 1, from: 'teacher' }, gtm: { next: null }, openings: { due: 0 } });
  const by = Object.fromEntries(p.items.map((i) => [i.k, i.target]));
  assert.equal(by.puzzles, 25);
  assert.equal(by.gtm, 1, 'hedefte Tahmin Et varsa her gün');
  assert.equal(by.openings, 8);
  assert.equal(by.play, 1);
  const q = buildPlan({ date: '2026-12-07', openings: null });
  assert.ok(!q.items.some((i) => i.k === 'openings'), 'repertuvarı olmayana açılış maddesi yok');
});

test('İlerleme günün sayaçlarından; tamamlanma ve kalan süre', () => {
  const plan = { items: [{ k: 'reviews', target: 5 }, { k: 'puzzles', target: 10 }, { k: 'endgames', target: 2, ids: ['x', 'y'] }] };
  let pr = planProgress(plan, { reviews: 2, puzzles: 14 });
  assert.equal(pr.met, 1);
  assert.equal(pr.complete, false);
  assert.equal(pr.items[1].done, 10);
  assert.equal(minutesLeft(pr), 10); // 3 tekrar + 2 oyunsonu ≈ 7,5 dk
  pr = planProgress(plan, { reviews: 5, puzzles: 10, endgames: 3 });
  assert.equal(pr.complete, true);
  assert.equal(minutesLeft(pr), 0);
  assert.equal(planProgress({ items: [] }, {}).complete, false);
});

test('Rapor: son 14 plan, [biten, toplam]', () => {
  const plans = {};
  for (let d = 1; d <= 16; d++) plans[`2026-12-${String(d).padStart(2, '0')}`] = { items: [{ k: 'puzzles', target: 10 }, { k: 'strategy', target: 3 }] };
  const r = planReport(plans, { '2026-12-16': { puzzles: 12, strategy: 3 }, '2026-12-15': { puzzles: 3 } });
  assert.equal(Object.keys(r.days).length, 14);
  assert.deepEqual(r.days['2026-12-16'], [2, 2]);
  assert.deepEqual(r.days['2026-12-15'], [0, 2]);
  assert.ok(!r.days['2026-12-01']);
});

test('Seri: oyunsonu, strateji, video ve Lichess oyunu da çalışma sayılır', async () => {
  const { streak } = await import('../src/renderer/core/activity.js');
  const days = { '2026-12-03': { endgames: 2 }, '2026-12-04': { strategy: 1 }, '2026-12-05': { videos: 1, lichessGames: 1 } };
  assert.deepEqual(streak(days, null, '2026-12-05'), { current: 3, best: 3, todayDone: true });
});

test('Yüzde: her madde eşit ağırlıkta', () => {
  const pr = planProgress({ items: [{ k: 'puzzles', target: 10 }, { k: 'gtm', target: 1 }] }, { puzzles: 10 });
  assert.equal(pr.pct, 0.5);
});

test('Plan v2: bulmaca maddesi yarış gibi yalnız doğruları sayar; eski planlar eskisi gibi', () => {
  const day = { puzzles: 30, okPuzzles: 6, okReviews: 3, okFast: 12 };
  assert.equal(planProgress({ v: 2, items: [{ k: 'puzzles', target: 10 }] }, day).items[0].raw, 14); // 6 + 3 + at most 5
  assert.equal(planProgress({ v: 2, items: [{ k: 'puzzles', target: 10 }] }, { puzzles: 30 }).met, 0);
  assert.equal(planProgress({ v: 1, items: [{ k: 'puzzles', target: 10 }] }, { puzzles: 30 }).met, 1);
  assert.equal(buildPlan({ date: '2027-01-20', target: 15 }).items[0].target, 15);
});

test('Plan: aradan dönene küçük ilk gün; Tahmin Et gününde diğerleri azalır, süre ≈ 20–30 dk', () => {
  const eg = { items, chapters, isDone: none }, st = { items, chapters, isDone: none };
  const l = buildPlan({ date: '2027-01-06', rating: 2000, due: 60, light: true, goal: { puzzles: 25, gtmGames: 1 }, endgame: eg, strategy: st, gtm: { next: 'g' }, openings: { due: 9 } });
  assert.deepEqual(l.items.map((i) => [i.k, i.target]), [['puzzles', 5], ['endgames', 1]]);
  for (const date of ['2027-01-06', '2027-01-07']) {
    const p = buildPlan({ date, rating: 2000, due: 60, endgame: eg, strategy: st, gtm: { next: 'g' } });
    const game = p.items.some((i) => i.k === 'gtm');
    assert.equal(p.items.find((i) => i.k === 'endgames').target, game ? 1 : 2);
    const m = minutesLeft(planProgress(p, {})); assert.ok(m >= 20 && m <= 30, `${date}: ${m} dk`);
  }
});
