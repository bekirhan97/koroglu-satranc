import { test } from 'node:test';
import assert from 'node:assert/strict';
import { podium, MODES } from '../web/src/records-core.js';

const row = (name, value, is_me = false) => ({ name, value, is_me, group_name: null });

test('Rekortmenler: ilk 3, eşit skor aynı sıra', () => {
  const { top, me } = podium([row('Can Ö.', 20), row('Ali K.', 31), row('Ece T.', 31), row('Deniz A.', 12), row('Ben', 9, true)]);
  assert.deepEqual(top.map((r) => [r.name, r.rank]), [['Ali K.', 1], ['Ece T.', 1], ['Can Ö.', 3]]);
  assert.equal(me.rank, 5);
  assert.equal(me.value, 9);
});

test('Rekortmenler: 0 skor podyuma çıkmaz, kendi satırım yine bulunur', () => {
  const { top, me } = podium([row('Ben', 0, true), row('Ali K.', 5)]);
  assert.deepEqual(top.map((r) => r.name), ['Ali K.']);
  assert.equal(me.value, 0);
});

test('Rekortmenler: çok eşitlikte en çok 5 satır', () => {
  const { top } = podium(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => row(n, 10)));
  assert.equal(top.length, 5);
  assert.ok(top.every((r) => r.rank === 1));
});

test('Rekortmenler: Storm/Rush/Streak skor türleri', () => {
  assert.deepEqual(MODES.flatMap((m) => m[2].map((v) => v[0])), ['storm3', 'storm5', 'rush3', 'rush5', 'survival', 'streak']);
});
