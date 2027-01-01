import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenOf, weekOf, attendance, homeworkState, inviteText } from '../web/src/parent-core.js';

test('Veli sayfası: link okunur; bozuk link ile veli linki olmayan adres ayrılır', () => {
  const t = 'ab'.repeat(16);
  assert.equal(tokenOf('#veli=' + t), t); assert.equal(tokenOf('#veli=' + t.toUpperCase() + ' '), t);
  assert.equal(tokenOf('#veli=' + t.slice(2)), ''); assert.equal(tokenOf('#veli=<script>'), ''); assert.equal(tokenOf('#program'), null); assert.equal(tokenOf(''), null);
});

test('Veli sayfası: hafta pazartesiden başlar, gelecek günler boş', () => {
  const days = [{ key: '2026-12-27', active: true, solved: 9 }, { key: '2026-12-28', active: true, solved: 12 }, { key: '2026-12-31', active: true, solved: 0 }];
  const w = weekOf(days, '2027-01-01');
  assert.deepEqual([w.active, w.solved, w.days.length, w.days[0].key], [2, 12, 7, '2026-12-28']); assert.equal(w.days[6].future, true); assert.equal(w.days[4].future, false);
  assert.deepEqual([weekOf(days, '2027-01-01', 1).active, weekOf(days, '2027-01-01', 1).solved], [1, 9]);
});

test('Veli sayfası: yoklama özeti ve ödev durumu', () => {
  assert.deepEqual(attendance([{ att: 'geldi' }, { att: 'gelmedi' }, { att: null }, { att: 'mazeretli' }]), { came: 1, total: 3 });
  assert.equal(homeworkState({ pct: 1, due: 5 }, 10).text, 'Tamamlandı ✓'); assert.equal(homeworkState({ pct: 0.42, due: 20 }, 10).text, '%42 tamam');
  assert.equal(homeworkState({ pct: null, due: 20 }, 10).text, 'Henüz başlamadı'); assert.equal(homeworkState({ pct: 0.5, due: 5 }, 10).cls, 'warn');
  assert.match(inviteText('Deniz', 'https://x/#veli=1'), /Deniz için .*\nhttps:\/\/x\/#veli=1\n/);
});
