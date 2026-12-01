import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePage, pageLabel, onlineFor, lastSeenText, splitOnline } from '../web/src/online-core.js';

// 2 Aralık 2026 15:00 İstanbul (UTC+3)
const NOW = Date.parse('2026-12-02T12:00:00Z');
const ago = (min) => new Date(NOW - min * 60 * 1000).toISOString();

test('Çevrimiçi: sayfa kimliği sadeleşir', () => {
  assert.equal(normalizePage('exam:abc123'), 'exam');
  assert.equal(normalizePage('lichess:xyz'), 'lichess');
  assert.equal(normalizePage('puzzles:theme:fork'), 'puzzles');
  assert.equal(normalizePage('oyunsonu'), 'oyunsonu');
  assert.equal(normalizePage(null), 'home');
  assert.equal(pageLabel('puzzles', { puzzles: 'Bulmacalar' }), 'Bulmacalar');
  assert.equal(pageLabel('exam', {}), 'Sınav');
});

test('Çevrimiçi: ne kadardır içeride', () => {
  assert.equal(onlineFor(ago(0.5), NOW), 'yeni girdi');
  assert.equal(onlineFor(ago(12), NOW), '12 dk');
  assert.equal(onlineFor(ago(65), NOW), '1 sa 5 dk');
  assert.equal(onlineFor(ago(120), NOW), '2 sa');
});

test('Çevrimiçi: son görülme metni (İstanbul saati)', () => {
  assert.equal(lastSeenText(null, NOW), 'hiç girmedi');
  assert.equal(lastSeenText(ago(1), NOW), 'az önce');
  assert.equal(lastSeenText(ago(25), NOW), '25 dk önce');
  assert.equal(lastSeenText(ago(3 * 60), NOW), 'bugün 12:00');
  assert.equal(lastSeenText('2026-12-01T18:40:00Z', NOW), 'dün 21:40');
  assert.equal(lastSeenText('2026-11-29T10:00:00Z', NOW), '3 gün önce');
  assert.equal(lastSeenText('2026-11-18T10:00:00Z', NOW), '18 Kasım');
});

test('Çevrimiçi: sıralama', () => {
  const rows = [
    { name: 'Ali', username: 'ali', online: true, online_since: ago(5) },
    { name: 'Can', username: 'can', online: true, online_since: ago(30) },
    { name: 'Ece', username: 'ece', online: false, last_seen: ago(600) },
    { name: 'Deniz', username: 'deniz', online: false, last_seen: null },
    { name: 'Bora', username: 'bora', online: false, last_seen: ago(60) },
  ];
  const { online, offline } = splitOnline(rows);
  assert.deepEqual(online.map((r) => r.name), ['Can', 'Ali']);
  assert.deepEqual(offline.map((r) => r.name), ['Bora', 'Ece', 'Deniz']);
});
