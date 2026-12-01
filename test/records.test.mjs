import { test } from 'node:test';
import assert from 'node:assert/strict';
import { podium, MODES, modesFor, SKILLS, isSkillKind } from '../web/src/records-core.js';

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
  assert.deepEqual(MODES.flatMap((m) => m[2].map((v) => v[0])), ['rating', 'storm3', 'storm5', 'rush3', 'rush5', 'survival', 'streak']);
});

test('Rekortmenler: bulmaca puanı yalnız Köroğlu Rekortmenleri\'nde (aylık sayı değil)', () => {
  assert.deepEqual(modesFor('month').map((m) => m[0]), ['storm', 'rush', 'streak']);
  assert.deepEqual(modesFor('all').map((m) => m[0]), ['rating', 'storm', 'rush', 'streak']);
});

test('Rekortmenler: kesinleşmemiş bulmaca puanı podyuma çıkmaz', () => {
  const { top, me } = podium([{ name: 'Ali K.', value: 1700, is_me: false }, { name: 'Ben', value: 1900, is_me: true, provisional: true }]);
  assert.deepEqual(top.map((r) => r.name), ['Ali K.']);
  assert.ok(me.provisional);
});

test('Rekortmenler: Oyunsonu / Strateji / Tahmin Et türleri', () => {
  assert.deepEqual(Object.keys(SKILLS), ['endgame', 'strategy', 'gtm']);
  assert.ok(isSkillKind('skill:endgame') && isSkillKind('skill:gtm'));
  // leaderboard2's 'strategy' (how many questions) is not a skill kind; unknown kinds are rejected
  assert.ok(!isSkillKind('strategy') && !isSkillKind('skill:storm3') && !isSkillKind(null));
  assert.equal(SKILLS.endgame.unit, 'yıldız');
  assert.equal(SKILLS.gtm.unit, 'puan');
  assert.ok(SKILLS.gtm.provisional.includes('oyun'));
});
