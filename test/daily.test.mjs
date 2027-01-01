import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lichessDays, indexRatings, dayOf, sumDays, daysBetween, mergeDays, startMs } from '../web/src/daily-core.js';

const at = (d, h) => new Date(2026, 11, d, h).getTime();
const game = (t, mine, diff, winner, o = {}) => JSON.stringify({ id: 'x' + t, rated: true, perf: 'rapid', speed: 'rapid', createdAt: t, status: 'mate', winner, players: { white: { user: { name: 'Ali', id: 'ali' }, rating: mine, ratingDiff: diff }, black: { user: { name: 'B', id: 'b' }, rating: 1500, ratingDiff: -diff } }, ...o });

test('Günlük takip: Lichess maçları güne göre; kazanılan ve kaybedilen puan, günün son puanı', () => {
  const text = [game(at(31, 20), 1510, -6, 'black'), game(at(31, 18), 1500, 10, 'white'), game(at(31, 21), 1504, 0, undefined), game(at(30, 23), 1492, 8, 'white'),
    game(at(31, 19), 1500, 0, 'white', { players: { white: { user: { id: 'ali' } }, black: { aiLevel: 3 } } }), game(at(31, 17), 1500, 0, undefined, { status: 'aborted' }), 'bozuk'].join('\n');
  const d = lichessDays(text, 'ALI');
  assert.deepEqual(d['2026-12-31'], { n: 3, w: 1, d: 1, l: 1, perfs: { rapid: { n: 3, up: 10, down: 6, end: 1504 } } });
  assert.equal(d['2026-12-30'].n, 1);
});

const rep = { activity: { days: [{ key: '2026-12-30' }, { key: '2026-12-31', puzzles: 40, reviews: 5, strategy: 3, lichessGames: 1 }] } };
const rows = [{ student_id: 's', area: 'puzzles', day: '2026-12-31', start_r: 2250, end_r: 2190, up: 134, down: 194, n_up: 14, n_down: 21 }, { student_id: 's', area: 'puzzles', day: '2027-01-01', start_r: 2190, end_r: 2187, up: 133, down: 137, n_up: 13, n_down: 14 }];

test('Günlük takip: bir öğrencinin günü; Lichess bilinmiyorsa sitedeki maç, biliniyorsa gerçek sayı', () => {
  const r = indexRatings(rows).s;
  const x = dayOf(rep, r, null, '2026-12-31');
  assert.equal(x.solved, 45); assert.equal(x.net, -60); assert.equal(x.games, 1); assert.equal(x.rated.bad, 21); assert.equal(x.any, true);
  assert.equal(dayOf(rep, r, {}, '2026-12-31').games, 0);
  assert.equal(dayOf(rep, r, null, '2026-12-30').any, false);
  assert.equal(dayOf(rep, r, null, '2027-01-01').solved, 27); // the report is older than the ratings
  assert.equal(dayOf(null, undefined, { '2026-12-31': { n: 2, w: 2, d: 0, l: 0, perfs: {} } }, '2026-12-31').any, true); // only played on Lichess
});

test('Günlük takip: dönem toplamı ve Lichess önbelleği', () => {
  const r = indexRatings(rows).s;
  const s = sumDays(daysBetween('2026-12-30', '2027-01-01').map((k) => dayOf(rep, r, null, k)));
  assert.deepEqual([s.active, s.solved, s.start, s.end, s.net, s.up, s.down], [2, 72, 2250, 2187, -63, 267, 331]);
  assert.deepEqual(mergeDays({ '2026-12-30': 1, '2026-12-31': 1 }, { '2026-12-31': 2 }, startMs('2026-12-31')), { '2026-12-30': 1, '2026-12-31': 2 });
});
