import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessonState, missingAttendance, planStatus, suggestedMarks } from '../web/src/today-core.js';

const now = new Date(2026, 11, 5, 18, 30).getTime(); // 5 Aralık 2026 18:30
const L = (o) => ({ key: o.key || 'c1|' + o.date, date: o.date, start: o.start, duration: o.duration || 90, cancelled: !!o.cancelled, session: o.session || null, student_ids: o.ids || ['a', 'b', 'c'] });

test('Ders durumu: sonra / şimdi / bitti, yoklama ve katılım', () => {
  const l = L({ date: '2026-12-05', start: '18:00', session: { id: 's1' } });
  const st = lessonState(l, [{ session_id: 's1', student_id: 'a', status: 'geldi' }, { session_id: 's1', student_id: 'b', status: 'gelmedi' }],
    [{ lesson_key: 'c1|2026-12-05', student_id: 'a' }, { lesson_key: 'c1|2026-12-05', student_id: 'zz' }, { lesson_key: 'başka', student_id: 'b' }], now);
  assert.equal(st.phase, 'live');
  assert.equal(st.attTaken, true);
  assert.equal(st.came, 1);
  assert.equal(st.joined, 1, 'dersin öğrencisi olmayan ve başka dersin tıklaması sayılmaz');
  assert.equal(lessonState(L({ date: '2026-12-05', start: '19:30' }), [], [], now).phase, 'upcoming');
  assert.equal(lessonState(L({ date: '2026-12-05', start: '16:00' }), [], [], now).phase, 'over');
});

test('Yoklaması eksik dersler: son 3 gün, iptal ve öğrencisiz hariç', () => {
  const ls = [
    L({ date: '2026-12-01', start: '18:00' }),                      // 4 gün önce: dışarıda
    L({ date: '2026-12-03', start: '18:00' }),                      // eksik
    L({ date: '2026-12-04', start: '18:00', cancelled: true }),     // iptal
    L({ date: '2026-12-04', start: '19:00', ids: [] }),             // öğrencisiz
    L({ date: '2026-12-04', start: '20:00', session: { id: 's2' } }), // yoklama alınmış
    L({ date: '2026-12-05', start: '18:00' }),                      // sürüyor
  ];
  const miss = missingAttendance(ls, [{ session_id: 's2', student_id: 'a', status: 'geldi' }], now);
  assert.deepEqual(miss.map((l) => l.date + ' ' + l.start), ['2026-12-03 18:00']);
});

test('Bugünkü plan durumu raporlardan', () => {
  const reps = { a: { plan: { days: { '2026-12-05': [4, 4] } } }, b: { plan: { days: { '2026-12-05': [1, 5], '2026-12-04': [5, 5] } } }, c: { plan: { days: { '2026-12-04': [5, 5] } } } };
  assert.deepEqual(planStatus([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], reps, '2026-12-05'), { done: ['a'], started: ['b'], none: ['c', 'd'] });
});

test('Yoklama önerisi: ders başladıysa ve henüz işaret yoksa, katılanlar "geldi"', () => {
  const l = L({ date: '2026-12-05', start: '18:00' });
  const joins = [{ lesson_key: l.key, student_id: 'a' }, { lesson_key: l.key, student_id: 'x' }];
  assert.deepEqual(suggestedMarks(l, [], joins, now), { a: 'geldi' });
  assert.deepEqual(suggestedMarks(l, [{ student_id: 'b', status: 'geldi' }], joins, now), {}, 'yoklama alınmışsa dokunma');
  assert.deepEqual(suggestedMarks(L({ date: '2026-12-05', start: '19:30' }), [], [{ lesson_key: 'c1|2026-12-05', student_id: 'a' }], now), {}, 'ders başlamadan öneri yok');
});
