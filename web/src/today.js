// Coach home "📅 Bugün": today's lessons with one-tap attendance (pre-filled from the students' "Derse katıl" taps),
// recent lessons still without attendance, and which students finished today's plan ("Bugünkü antrenmanın").
// Rules in today-core.js.
import { h, clear } from '../../src/renderer/core/dom.js';
import { students as reports } from '../../src/renderer/core/assign.js';
import { academyStudents, meta } from './coach.js';
import { lessonsBetween, openLesson, editClassOf, lessonJoins, lessonLink } from './schedule.js';
import { lessonState, missingAttendance, planStatus, keyOf } from './today-core.js';

const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const pad = (n) => String(n).padStart(2, '0');
const endOf = (start, dur) => { const [hh, mm] = start.split(':').map(Number); const e = hh * 60 + mm + (dur || 60); return `${pad(Math.floor(e / 60) % 24)}:${pad(e % 60)}`; };
const dayLabel = (key) => { const [y, m, d] = key.split('-').map(Number); const x = new Date(y, m - 1, d); return `${DAYS[x.getDay()].slice(0, 3)} ${d} ${MONTHS[m - 1].slice(0, 3)}`; };
let scope = null; // academy owner: 'all' | 'mine'

export function coachToday(me, go) {
  const host = h('div');
  const isHead = !me.coach_id;
  if (scope == null) scope = isHead ? 'all' : 'mine';
  async function draw() {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3);
    const today = keyOf(now);
    let data, list;
    try { [data, list] = await Promise.all([lessonsBetween(from, 4), academyStudents()]); } catch (e) { return; }
    let lessons = data.lessons;
    // other coaches only see the lessons they teach (like Program)
    if (!isHead || scope === 'mine') lessons = lessons.filter((l) => (l.coach_ids || []).includes(me.id));
    const todays = lessons.filter((l) => l.date === today);
    const joins = await lessonJoins(todays.map((l) => l.key)).catch(() => []);
    const missing = missingAttendance(lessons.filter((l) => l.date < today || todays.includes(l)), data.attendance, Date.now(), 3);
    const pool = scope === 'mine' ? list.filter((st) => (st.coaches || []).includes(me.id)) : list;
    const reps = Object.fromEntries(Object.entries(reports.map).map(([id, x]) => [id, x.last]));
    const ps = planStatus(pool, reps, today);
    const name = (sid) => (meta.students[sid] ? meta.students[sid].display_name.split(' ')[0] : 'Öğrenci');

    const lessonRow = (l) => {
      const s = lessonState(l, data.attendance, joins);
      const link = lessonLink(l.location);
      return h('div.td-lesson' + (l.cancelled ? '.cancelled' : '') + (s.phase === 'live' ? '.live' : ''), { onclick: () => openLesson(l, me, draw) },
        h('div.td-time', l.start, h('span.muted.small', '–' + endOf(l.start, l.duration))),
        h('div.td-main', h('b', l.name), h('div.td-chips',
          l.cancelled ? h('span.chip.warn', 'İptal')
            : s.phase === 'live' ? h('span.chip.live', '● Şimdi') : null,
          l.cancelled ? null : s.attTaken ? h('span.chip.ok', `Yoklama ${s.came}/${s.total}`) : s.phase === 'upcoming' ? h('span.muted.small', `${s.total} öğrenci`) : h('span.chip.warn', 'Yoklama bekliyor'),
          s.joined ? h('span.chip', `🎥 ${s.joined} katıldı`) : null,
          s.reported ? h('span.chip.ok', '📋 rapor') : null,
          !link && !l.cancelled && l.cls ? h('button.chip.link-missing', { title: 'Grubun ders bağlantısını ekle', onclick: (e) => { e.stopPropagation(); editClassOf(l, me, draw); } }, '🔗 Bağlantı ekle') : null)),
        h('span.td-go', l.cancelled ? '' : s.attTaken ? '▸' : 'Yoklama ▸'));
    };
    const scopeSel = isHead ? h('select.filter-sel', { onchange: (e) => { scope = e.target.value; draw(); } },
      h('option', { value: 'all', selected: scope === 'all' }, 'Bütün akademi'), h('option', { value: 'mine', selected: scope === 'mine' }, 'Benim derslerim')) : null;
    const chip = (sid, cls) => h('span.td-st' + cls, name(sid));
    clear(host).append(h('div.panel.today-panel',
      h('div.panel-title', `📅 Bugün · ${now.getDate()} ${MONTHS[now.getMonth()]} ${DAYS[now.getDay()]}`, h('span.spacer'), scopeSel),
      h('div.td-sec', 'Dersler'),
      todays.length ? h('div.td-lessons', todays.map(lessonRow)) : h('div.muted.small', 'Bugün dersin yok.'),
      todays.some((l) => !l.cancelled && !lessonLink(l.location) && l.cls)
        ? h('div.muted.small.td-hint', 'Ders bağlantısı (Zoom/Meet) girilirse öğrenciler "🎥 Derse katıl"a basar; tıklayanlar yoklamada kendiliğinden "geldi" gelir.') : null,
      missing.filter((l) => l.date < today).length ? h('div.td-missing',
        h('div.td-sec', 'Yoklaması alınmamış dersler (son 3 gün)'),
        missing.filter((l) => l.date < today).slice(-5).reverse().map((l) => h('button.td-miss-row', { onclick: () => openLesson(l, me, draw) },
          h('span', dayLabel(l.date), ' ', l.start), h('b', l.name), h('span.spacer'), h('span.td-go', 'Yoklama al ▸')))) : null,
      pool.length ? h('div.td-plan',
        h('div.td-sec', 'Bugünkü antrenmanını bitirenler', h('span.chip' + (ps.done.length ? '.ok' : ''), `${ps.done.length}/${pool.length}`)),
        h('div.td-students', ps.done.map((sid) => chip(sid, '.done')), ps.started.map((sid) => chip(sid, '.started')), ps.none.length ? h('span.muted.small', ` +${ps.none.length} henüz başlamadı`) : null),
        h('div.muted.small', 'Her öğrenciye her gün kendi verisinden ≈25 dk\'lık plan çıkar (tekrar, zayıf temalar, oyunsonu, strateji, Tahmin Et). ✓ bitirdi, ⏳ başladı.')) : null));
  }
  draw().catch((e) => { console.warn('Bugün kartı', e); });
  return host;
}
