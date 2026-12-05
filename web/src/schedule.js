// "Program": weekly lessons of the academy.
//  - classes: a group lesson or a private lesson that repeats every week (day, time, place, coaches, students)
//  - sessions: one particular day of a class (created when attendance / a note / a cancellation is entered)
//    or a one-off lesson (class_id empty: make-up lesson, extra private lesson)
//  - attendance: geldi / gelmedi / mazeretli per student and session
// Coaches see and edit everything in the academy; students see their own lessons, cancellations and notes.
import { supa } from './supa.js';
import { h, clear, modal, toast, fmtDate } from '../../src/renderer/core/dom.js';
import { academyStudents, academyCoaches, meta, syncReports } from './coach.js';
import { students as reports } from '../../src/renderer/core/assign.js';
import { PuzzleSolver } from '../../src/renderer/modules/puzzles/solver.js';
import { themeName } from '../../src/renderer/modules/puzzles/themes.js';
import { notify } from './push.js';
import { finishDialog, shareDialog, makeupStatus, openStudentReport } from './lessonReport.js';
import { suggestedMarks } from './today-core.js';

const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const DAYS_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const ATT = [['geldi', 'Geldi', '✓'], ['gelmedi', 'Gelmedi', '✗'], ['mazeretli', 'Mazeretli', 'M']];

// ---------- dates (local time) ----------
const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); };
const hm = (t) => String(t || '').slice(0, 5);
const endTime = (t, min) => { const [hh, mm] = hm(t).split(':').map(Number); const e = hh * 60 + mm + (min || 60); return `${pad(Math.floor(e / 60) % 24)}:${pad(e % 60)}`; };
const fmtDay = (d) => `${d.getDate()} ${['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'][d.getMonth()]}`;

// Weekly times of a class: classes.slots [{wd 1=Pzt, start 'HH:MM', dur}], older rows only weekday/start_time/duration_min.
export function slotsOf(c) {
  const sl = Array.isArray(c.slots) && c.slots.length ? c.slots : [{ wd: c.weekday, start: c.start_time, dur: c.duration_min }];
  // coaches: who teaches THAT day (empty = all the class's coaches)
  return sl.map((x) => ({ wd: +x.wd, start: hm(x.start), dur: +x.dur || 60, coaches: Array.isArray(x.coaches) ? x.coaches.filter(Boolean) : [] })).sort((a, b) => a.wd - b.wd || a.start.localeCompare(b.start));
}
export const slotsText = (c) => slotsOf(c).map((x) => `${DAYS_SHORT[x.wd - 1]} ${x.start}–${endTime(x.start, x.dur)}` + (x.coaches.length ? ` (${coachShort(x.coaches)})` : '')).join(', ');

// All lessons between two dates: recurring classes expanded, merged with stored sessions and one-off lessons.
export function expandLessons(classes, sessions, from, days) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i), key = dateKey(d), wd = ((d.getDay() + 6) % 7) + 1;
    for (const c of classes) {
      const slot = slotsOf(c).find((x) => x.wd === wd);
      if (!slot) continue;
      if (c.created_at && dateKey(new Date(c.created_at)) > key) continue; // not before the class existed
      const s = sessions.find((x) => x.class_id === c.id && x.date === key);
      out.push({ key: c.id + '|' + key, date: key, cls: c, session: s || null, name: c.name, kind: c.kind, start: hm(s ? s.start_time : slot.start),
        duration: s ? s.duration_min : slot.dur, location: (s && s.location) || c.location, coach_ids: slot.coaches.length ? slot.coaches : c.coach_ids, student_ids: (c.class_members || []).map((m) => m.student_id),
        cancelled: !!(s && s.status === 'cancelled'), note: s ? s.note : null });
    }
    for (const s of sessions.filter((x) => !x.class_id && x.date === key)) {
      out.push({ key: s.id, date: key, cls: null, session: s, name: s.title || (s.makeup ? 'Telafi dersi' : 'Ders'), kind: 'tek', makeup: s.makeup, start: hm(s.start_time),
        duration: s.duration_min, location: s.location, coach_ids: s.coach_ids, student_ids: s.student_ids, cancelled: s.status === 'cancelled', note: s.note });
    }
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

async function loadAll(from, to) {
  const [{ data: classes, error: e1 }, { data: sessions, error: e2 }] = await Promise.all([
    supa.from('classes').select('*, class_members(student_id)').order('weekday').order('start_time'),
    supa.from('sessions').select('*').gte('date', dateKey(from)).lte('date', dateKey(to)),
  ]);
  if (e1 || e2) throw e1 || e2;
  const ids = sessions.map((s) => s.id);
  let attendance = [];
  if (ids.length) {
    const { data } = await supa.from('attendance').select('*').in('session_id', ids);
    attendance = data || [];
  }
  return { classes, sessions, attendance };
}

const coachShort = (ids) => (ids || []).map((id) => (meta.coaches[id] ? meta.coaches[id].display_name.split(' ')[0] : null)).filter(Boolean).join(', ');
const studentName = (id) => (meta.students[id] ? meta.students[id].display_name : 'Öğrenci');

export default {
  id: 'program',
  title: 'Program',
  icon: '📅',
  description: 'Ders saatleri, gruplar ve özel dersler; yoklama ve ders notları.',
  ready: true,
  homeInfo: async () => {
    try { const n = await nextLessons(1); return n[0] ? `Sonraki: ${n[0].dayLabel} ${n[0].start}` : ''; } catch (e) { return ''; }
  },
  async mount(root) {
    const me = window.__me || {};
    const body = h('div.module-body');
    clear(root).append(h('div.module', h('div.module-head', h('h2', this.title)), body));
    if (me.role === 'coach') await coachView(body, me); else await studentView(body);
    return { unmount() {} };
  },
};

// ======================= coach =======================
async function coachView(body, me) {
  let week = mondayOf(new Date());
  // only the academy owner sees the whole programme; every other coach sees just the lessons they teach
  const isHead = !me.coach_id;
  let mine = !isHead;
  await Promise.all([academyStudents().catch(() => []), academyCoaches().catch(() => [])]);
  async function draw() {
    clear(body).append(h('div.empty', 'Yükleniyor…'));
    let data;
    try { data = await loadAll(week, addDays(week, 6)); } catch (e) { clear(body).append(h('div.empty', 'Program alınamadı: ' + e.message)); return; }
    if (!isHead) { data.classes = data.classes.filter((c) => (c.coach_ids || []).includes(me.id)); data.sessions = data.sessions.filter((s) => s.class_id ? data.classes.some((c) => c.id === s.class_id) : (s.coach_ids || []).includes(me.id)); }
    let lessons = expandLessons(data.classes, data.sessions, week, 7);
    if (mine) lessons = lessons.filter((l) => (l.coach_ids || []).includes(me.id));
    const attOf = (l) => (l.session ? data.attendance.filter((a) => a.session_id === l.session.id) : []);
    const today = dateKey(new Date());
    const card = (l) => {
      const att = attOf(l);
      const came = att.filter((a) => a.status === 'geldi').length;
      return h('button.lesson' + (l.cancelled ? '.cancelled' : '') + (l.kind === 'ozel' ? '.ozel' : '') + (l.kind === 'tek' ? '.tek' : ''), { onclick: () => openLesson(l, me, draw) },
        h('div.lesson-time', `${l.start}–${endTime(l.start, l.duration)}`),
        h('div.lesson-name', l.name),
        h('div.lesson-meta', [coachShort(l.coach_ids), `${l.student_ids.length} öğr.`, placeText(l.location)].filter(Boolean).join(' · ')),
        l.cancelled ? h('span.chip.warn', 'İptal') : att.length ? h('span.chip.ok', `Yoklama ${came}/${l.student_ids.length}`) : null,
        l.makeup ? h('span.chip', 'Telafi') : null,
        l.session && l.session.finished_at ? h('span.chip.ok', '📋 rapor') : l.note ? h('span.chip', '📝 not') : null);
    };
    clear(body).append(h('div.schedule',
      h('div.toolbar',
        h('button.btn.small', { onclick: () => { week = addDays(week, -7); draw(); } }, '◂'),
        h('b', `${fmtDay(week)} – ${fmtDay(addDays(week, 6))} ${addDays(week, 6).getFullYear()}`),
        h('button.btn.small', { onclick: () => { week = addDays(week, 7); draw(); } }, '▸'),
        h('button.btn.small.ghost', { onclick: () => { week = mondayOf(new Date()); draw(); } }, 'Bu hafta'),
        isHead ? h('select.filter-sel', { onchange: (e) => { mine = e.target.value === 'mine'; draw(); } }, h('option', { value: 'all', selected: !mine }, 'Bütün akademi'), h('option', { value: 'mine', selected: mine }, 'Benim derslerim')) : h('span.muted.small', 'Derslerim'),
        h('span.spacer'),
        h('button.btn', { onclick: () => classesDialog(data.classes, me, draw) }, 'Gruplar ve özel dersler'),
        h('button.btn.primary', { onclick: () => oneOffDialog(me, draw) }, '+ Tek seferlik ders')),
      data.classes.length || lessons.length ? h('div.week-grid', DAYS.map((dn, i) => {
        const d = addDays(week, i), key = dateKey(d);
        const ls = lessons.filter((l) => l.date === key);
        return h('div.day-col' + (key === today ? '.today' : ''), h('div.day-head', h('b', DAYS_SHORT[i]), ' ', fmtDay(d)), ls.length ? ls.map(card) : h('div.muted.small.day-empty', '—'));
      })) : h('div.empty', h('div.big-icon', '📅'), h('h3', 'Henüz ders programı yok'),
        h('p', '"Gruplar ve özel dersler"den her grubun ve özel dersin gününü, saatini, hocasını ve öğrencilerini girin. Program her hafta kendiliğinden tekrarlanır.'),
        h('button.btn.primary', { onclick: () => classEditDialog(null, me, draw) }, '+ İlk grubu ekle'))));
  }
  draw();
}

// Save (or create) the session row of a lesson day and return it.
async function ensureSession(l, me) {
  if (l.session) return l.session;
  const row = { academy_id: me.coach_id || me.id, class_id: l.cls.id, date: l.date, start_time: l.start, duration_min: l.duration, location: l.cls.location, coach_ids: l.coach_ids };
  const { data, error } = await supa.from('sessions').upsert(row, { onConflict: 'class_id,date' }).select().single();
  if (error) throw error;
  l.session = data;
  return data;
}

function lessonRef(l) { return l.cls ? { class_id: l.cls.id, date: l.date } : { session_id: l.session && l.session.id, date: l.date }; }
const sameLesson = (a, b) => !!a && !!b && a.date === b.date && (a.class_id ? a.class_id === b.class_id : !!a.session_id && a.session_id === b.session_id);

// Homework linked to a lesson: given in this lesson, the make-up package, and the previous lesson's homework.
async function linkedHomework(l) {
  const ref = lessonRef(l);
  const { data, error } = await supa.from('assignments').select('id, title, package, created_at, assignment_targets(student_id)').order('created_at');
  if (error) throw error;
  const linked = data.filter((a) => a.package && a.package.lesson);
  const sid = l.session && l.session.id;
  const here = linked.filter((a) => !a.package.makeup && sameLesson(a.package.lesson, ref));
  const makeup = linked.filter((a) => a.package.makeup && sid && a.package.lesson.session_id === sid);
  let prev = [];
  if (l.cls) {
    const before = linked.filter((a) => !a.package.makeup && a.package.lesson.class_id === l.cls.id && a.package.lesson.date < l.date);
    const last = before.reduce((m, a) => (a.package.lesson.date > m ? a.package.lesson.date : m), '');
    prev = before.filter((a) => a.package.lesson.date === last);
  }
  return { ref, here, makeup, prev };
}

async function lessonHomework(l, host, close, me) {
  const giveBtn = h('button.btn.small.primary', { onclick: async () => {
    const ref = lessonRef(l);
    // make sure the lesson exists as a session row, so students see the homework under their past lessons
    try { const s = await ensureSession(l, me); if (!l.cls) ref.session_id = s.id; } catch (e) { /* the link still works for coaches */ }
    window.__lessonCtx = { ref, studentIds: l.student_ids.slice(), label: `${l.name} · ${fmtDate(parseKey(l.date))}` };
    close(); window.goTo('teacher');
  } }, '📚 Bu dersten ödev ver');
  clear(host).append(h('div.form-l', 'Ödev', h('span.spacer'), giveBtn), h('div.muted.small', 'Yükleniyor…'));
  let hw;
  try { hw = await linkedHomework(l); } catch (e) { clear(host).append(h('div.form-l', 'Ödev', h('span.spacer'), giveBtn), h('div.muted.small', 'Ödevler alınamadı.')); return; }
  l._hw = hw;
  const { here, prev } = hw;
  await syncReports().catch(() => 0);
  const weak = groupWeakThemes(l.student_ids);
  clear(host).append(...[h('div.form-l', 'Ödev', h('span.spacer'), giveBtn),
    weak.length ? h('div.hw-summary', h('div', h('b', 'Grubun zayıf temaları: '), weak.map((w) => `${themeName(w.theme)} (${w.n} öğrenci)`).join(', ')),
      h('div.muted.small', 'Öğrencilerin bulmaca sonuçlarından. Derste ya da ödevde bu temalara ağırlık verebilirsin.')) : null,
    here.length ? h('div.muted.small', 'Bu derste verilen: ', here.map((a) => a.title).join(', ')) : null,
    ...prev.map((a) => homeworkSummary(a)),
    !here.length && !prev.length ? h('div.muted.small', 'Bu derse bağlı ödev yok. Verdiğin ödevin sonucu bir sonraki dersin kartında özetlenir.') : null].filter(Boolean));
}

// Themes most often among the students' weakest (from their latest reports).
function groupWeakThemes(ids) {
  const n = new Map();
  for (const sid of ids) {
    const rep = reports.map[sid] && reports.map[sid].last;
    for (const t of (rep && rep.puzzles && rep.puzzles.weakest) || []) n.set(t, (n.get(t) || 0) + 1);
  }
  const min = ids.length > 2 ? 2 : 1;
  return [...n.entries()].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([theme, c]) => ({ theme, n: c }));
}

function homeworkSummary(a) {
  const targets = (a.assignment_targets || []).map((t) => t.student_id);
  let done = 0, started = 0;
  const miss = new Map();
  for (const sid of targets) {
    const rep = reports.map[sid] && reports.map[sid].last;
    const pr = rep && rep.assignments ? rep.assignments.find((x) => x.id === a.id) : null;
    if (!pr) continue;
    if (pr.pct >= 1) done++; else if (pr.pct > 0) started++;
    for (const part of pr.parts || []) for (const [si, pi] of part.miss || []) {
      const k = si + ':' + pi;
      miss.set(k, (miss.get(k) || 0) + 1);
    }
  }
  const sets = a.package.sets || [];
  const top = [...miss.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, n]) => {
    const [si, pi] = k.split(':').map(Number);
    const set = sets[si];
    return set && set.puzzles[pi] ? { set, pi, n, puzzle: set.puzzles[pi] } : null;
  }).filter(Boolean);
  const when = a.package.lesson.date ? fmtDate(parseKey(a.package.lesson.date)) : '';
  return h('div.hw-summary',
    h('div', h('b', `Önceki dersin ödevi (${when}): `), a.title),
    h('div', `Bitiren: ${done}/${targets.length} öğrenci`, started ? ` · ${started} yarıda` : '', targets.length - done - started ? ` · ${targets.length - done - started} başlamadı` : ''),
    top.length ? h('div.hw-miss', h('div.muted.small', 'En çok hata yapılan sorular:'),
      top.map((t) => h('div.hw-miss-row', h('span', `${sets.length > 1 ? t.set.name + ' · ' : ''}${t.pi + 1}. soru — ${t.n} öğrenci yanlış`),
        h('button.btn.small', { onclick: () => showPuzzle(t.puzzle, `${t.pi + 1}. soru`) }, 'Tahtada aç'))))
      : sets.length ? h('div.muted.small', 'Bulmacalarda hata kaydı yok.') : null);
}

function showPuzzle(p, title) {
  const host = h('div.hw-board');
  let v = null;
  modal({ title, wide: true, body: host, actions: [{ label: 'Kapat' }], onClose: () => v && v.destroy && v.destroy() });
  v = new PuzzleSolver(host, p, { rated: false, onFinish: () => 0, onNext: null, nextLabel: 'Kapat' });
  v.mount();
}

function lessonDialog(l, att, me, done, joins = []) {
  const hwHost = h('div.lesson-hw');
  const repHost = h('div.lesson-hw');
  const marks = Object.fromEntries(att.map((a) => [a.student_id, a.status]));
  // nothing marked yet: students who tapped "Derse katıl" are suggested as "geldi"
  const suggested = suggestedMarks(l, att, joins);
  Object.assign(marks, suggested);
  const joinedAt = Object.fromEntries(joins.filter((j) => j.lesson_key === l.key).map((j) => { const t = j.joined_at ? new Date(j.joined_at) : null; return [j.student_id, t && !isNaN(t) ? t.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '']; }));
  const note = h('textarea.paste', { rows: 3, placeholder: 'Bu derste ne işlendi? (örn. Çatal 2. bölüm, ödev: 10 bulmaca)' }, l.note || '');
  const rows = l.student_ids.map((sid) => {
    const btns = ATT.map(([k, label, icon]) => h('button.att-btn.' + k + (marks[sid] === k ? '.on' : ''), { title: label, onclick: (e) => {
      marks[sid] = marks[sid] === k ? null : k;
      [...e.target.parentNode.children].forEach((b) => b.classList.remove('on'));
      if (marks[sid]) e.target.classList.add('on');
    } }, icon));
    return h('div.att-row', h('span', studentName(sid), sid in joinedAt ? h('span.muted.small', ` · 🎥 katıldı${joinedAt[sid] ? ' ' + joinedAt[sid] : ''}`) : null), h('span.att-btns', btns));
  });
  const allCame = h('button.btn.small', { onclick: () => { for (const sid of l.student_ids) marks[sid] = 'geldi'; body.querySelectorAll('.att-btn').forEach((b) => b.classList.toggle('on', b.classList.contains('geldi'))); } }, 'Hepsi geldi');
  const body = h('div.form-col',
    h('div.muted', `${DAYS[(parseKey(l.date).getDay() + 6) % 7]} ${fmtDate(parseKey(l.date))} · ${l.start}–${endTime(l.start, l.duration)}`, l.location ? ` · ${placeText(l.location)}` : '', l.coach_ids.length ? ` · ${coachShort(l.coach_ids)}` : '', l.cancelled ? '' : joinBtn(l.location, '.ml') || ''),
    l.cancelled ? h('div.chip.warn', 'Bu ders iptal edildi') : null,
    h('div.form-l', 'Yoklama', h('span.spacer'), l.student_ids.length ? allCame : null),
    Object.keys(suggested).length ? h('div.att-hint', `🎥 Bağlantıya tıklayan ${Object.keys(suggested).length} öğrenci "geldi" olarak işaretlendi. Kontrol edip diğerlerini işaretle, sonra Kaydet.`) : null,
    l.student_ids.length ? h('div.att-list', rows) : h('div.muted.small', 'Bu derse kayıtlı öğrenci yok.'),
    h('div.form-l', 'Ders notu'), note,
    hwHost, repHost);
  const save = async (status, quiet) => {
    try {
      const s = await ensureSession(l, me);
      const patch = { note: note.value.trim() || null, updated_at: new Date().toISOString() };
      if (status) patch.status = status;
      const { error } = await supa.from('sessions').update(patch).eq('id', s.id);
      if (error) throw error;
      const up = Object.entries(marks).filter(([, v]) => v).map(([sid, v]) => ({ session_id: s.id, student_id: sid, status: v }));
      const off = Object.entries(marks).filter(([, v]) => !v).map(([sid]) => sid);
      if (up.length) { const { error: e2 } = await supa.from('attendance').upsert(up, { onConflict: 'session_id,student_id' }); if (e2) throw e2; }
      if (off.length) await supa.from('attendance').delete().eq('session_id', s.id).in('student_id', off);
      if (!quiet) toast(status === 'cancelled' ? 'Ders iptal edildi' : status === 'planned' ? 'İptal geri alındı' : 'Kaydedildi', 'ok');
      if (status === 'cancelled') notify(l.student_ids, 'Ders iptal edildi', `${l.name} · ${fmtDate(parseKey(l.date))} ${l.start}`, '#program', 'ders-' + s.id);
      if (status === 'planned') notify(l.student_ids, 'Ders yapılacak ✓', `${l.name} · ${fmtDate(parseKey(l.date))} ${l.start} dersi iptal edilmedi, görüşmek üzere.`, '#program', 'ders-' + s.id);
      s.note = patch.note;
      done();
      return s;
    } catch (e) { toast('Kaydedilemedi: ' + e.message, 'error'); return null; }
  };
  const reportOpts = async (s) => {
    const hw = l._hw || (l._hw = await linkedHomework(l).catch(() => ({ here: [], makeup: [], prev: [], ref: lessonRef(l) })));
    return { session: s, lessonName: l.name, studentIds: l.student_ids, kind: l.kind, marks: { ...marks }, studentName, me, ref: hw.ref,
      hwTitles: hw.here.map((a) => a.title), hadSets: hw.here.some((a) => (a.package.sets || []).length), makeupExists: hw.makeup.length > 0, onSaved: done };
  };
  const finish = async () => {
    const s = await save(null, true);
    if (!s) return;
    finishDialog(await reportOpts(s));
  };
  if (l.session && l.session.finished_at) {
    const absent = l.student_ids.filter((sid) => marks[sid] === 'gelmedi' || marks[sid] === 'mazeretli');
    clear(repHost).append(h('div.form-l', '📋 Ders raporu', h('span.spacer'),
      h('button.btn.small', { onclick: async () => {
        const o = await reportOpts(l.session);
        const { data } = await supa.from('session_notes').select('student_id, note').eq('session_id', l.session.id);
        const hw = l._hw;
        shareDialog({ ...o, notes: Object.fromEntries((data || []).map((r) => [r.student_id, r.note])),
          makeupFor: hw.makeup.length ? hw.makeup[0].assignment_targets.map((t) => t.student_id) : [], makeupTitle: hw.makeup.length ? hw.makeup[0].title : null });
      } }, 'Raporu gör / paylaş')),
    h('div.muted.small', [l.session.topic, l.session.finished_at ? 'kaydedildi ' + fmtDate(l.session.finished_at) : ''].filter(Boolean).join(' · ')));
    if (absent.length) makeupStatus(l.session, absent, studentName).then((el) => el && repHost.append(el)).catch(() => {});
  }
  const actions = [{ label: 'Vazgeç' }];
  if (l.kind === 'tek') actions.push({ label: 'Dersi sil', onClick: () => { supa.from('sessions').delete().eq('id', l.session.id).then(({ error }) => { if (error) toast(error.message, 'error'); else { toast('Ders silindi', 'ok'); done(); } }); } });
  actions.push(l.cancelled ? { label: 'İptali geri al', onClick: () => { save('planned'); } } : { label: 'Dersi iptal et', onClick: () => { save('cancelled'); } });
  actions.push({ label: 'Kaydet', primary: true, onClick: () => { save(null); } });
  if (!l.cancelled) actions.push({ label: l.session && l.session.finished_at ? 'Raporu düzenle ▸' : 'Dersi bitir ▸', primary: true, onClick: () => { finish(); } });
  const m = modal({ title: l.name, wide: true, body, actions });
  lessonHomework(l, hwHost, () => m.close(), me);
}

// ---------- classes (repeating lessons) ----------
function classesDialog(classes, me, done) {
  const list = h('div.class-list', classes.length ? classes.map((c) => h('div.class-row',
    h('div', h('b', c.name), ' ', c.kind === 'ozel' ? h('span.chip.ozel', 'Özel ders') : null,
      h('div.muted.small', [slotsText(c), placeText(c.location), coachShort(c.coach_ids), `${(c.class_members || []).length} öğrenci`].filter(Boolean).join(' · '))),
    h('button.btn.small', { onclick: () => { m.close(); classEditDialog(c, me, done); } }, 'Düzenle')))
    : h('div.muted', 'Henüz grup ya da özel ders yok.'));
  const m = modal({ title: 'Gruplar ve özel dersler', wide: true, body: h('div', h('p.muted.small', 'Her satır her hafta tekrarlanan bir grup ya da özel derstir; bir derse haftada birden çok gün/saat eklenebilir. Bir öğrenci birden çok gruba ve özel derse katılabilir. Grup dersinin adı duyurularda, sıralamada ve filtrelerde grup olarak kullanılır.'), list),
    actions: [{ label: 'Kapat' }, { label: '+ Yeni grup / özel ders', primary: true, onClick: () => { classEditDialog(null, me, done); } }] });
}

function field(label, input, hint) { return h('label.form-row', h('span.form-l', label), input, hint ? h('span.muted.small', hint) : null); }

// "Yer" can hold a lesson link (Zoom/Meet/Lichess…): show it as a join button instead of raw text.
export function lessonLink(loc) {
  const t = (loc || '').trim();
  if (!t || /\s/.test(t)) return null;
  const u = /^https?:\/\//i.test(t) ? t : /^[\w-]+(\.[\w-]+)+\/\S*$/.test(t) ? 'https://' + t : null;
  try { return u && /^https?:$/.test(new URL(u).protocol) ? u : null; } catch { return null; }
}
const placeText = (loc) => (lessonLink(loc) ? 'Online' : loc);
const joinBtn = (loc, cls = '', l = null) => {
  const u = lessonLink(loc);
  return u ? h('a.btn.small.join-btn' + cls, { href: u, target: '_blank', rel: 'noopener noreferrer', onclick: (e) => { e.stopPropagation(); recordJoin(l); } }, '🎥 Derse katıl') : null;
};

// A student taps "Derse katıl" from 30 min before the lesson until its end: remembered (lesson_joins) and offered
// to the coach as the attendance ("geldi") — the coach only confirms.
function recordJoin(l) {
  const me = window.__me;
  if (!me || me.role !== 'student' || !l || !l.key) return;
  const [y, m, d] = l.date.split('-').map(Number);
  const [hh, mm] = String(l.start || '00:00').split(':').map(Number);
  const start = new Date(y, m - 1, d, hh, mm).getTime();
  const t = Date.now();
  if (t < start - 30 * 60e3 || t > start + (l.duration || 60) * 60e3) return;
  supa.from('lesson_joins').upsert({ student_id: me.id, lesson_key: l.key, academy_id: me.coach_id || me.id, date: l.date }, { onConflict: 'student_id,lesson_key', ignoreDuplicates: true })
    .then(({ error }) => { if (error) console.warn('Derse katıl kaydı:', error.message); });
}
export async function lessonJoins(keys) {
  if (!keys.length) return [];
  const { data } = await supa.from('lesson_joins').select('student_id, lesson_key, joined_at').in('lesson_key', keys);
  return data || [];
}

// For the coach home (today.js): lessons between two days with their attendance, and opening one.
export async function lessonsBetween(from, days) {
  await Promise.all([academyStudents().catch(() => []), academyCoaches().catch(() => [])]);
  const data = await loadAll(from, addDays(from, days - 1));
  return { ...data, lessons: expandLessons(data.classes, data.sessions, from, days) };
}
export async function openLesson(l, me, done) {
  await Promise.all([academyStudents().catch(() => []), academyCoaches().catch(() => [])]);
  const [{ data: att }, joins] = await Promise.all([
    l.session ? supa.from('attendance').select('*').eq('session_id', l.session.id) : Promise.resolve({ data: [] }),
    lessonJoins([l.key]).catch(() => []),
  ]);
  lessonDialog(l, att || [], me, done, joins);
}
export function editClassOf(l, me, done) { if (l.cls) classEditDialog(l.cls, me, done); }

async function classEditDialog(c, me, done) {
  const students = Object.values(meta.students).sort((a, b) => a.display_name.localeCompare(b.display_name, 'tr'));
  const coaches = Object.values(meta.coaches);
  let kind = c ? c.kind : 'grup';
  const name = h('input', { value: c ? c.name : '', placeholder: 'Örn. Cumartesi 10:00 – Başlangıç' });
  const slots = c ? slotsOf(c) : [{ wd: 6, start: '10:00', dur: 60, coaches: [] }];
  const slotHost = h('div.slot-list');
  const drawSlots = () => clear(slotHost).append(...slots.map((sl, i) => h('div.slot-row',
    h('select', { onchange: (e) => { sl.wd = +e.target.value; } }, DAYS.map((d, k) => h('option', { value: k + 1, selected: sl.wd === k + 1 }, d))),
    h('input', { type: 'time', value: sl.start, onchange: (e) => { sl.start = e.target.value; } }),
    h('select', { onchange: (e) => { sl.dur = +e.target.value; } }, [45, 60, 75, 90, 120, 150, 180].map((m) => h('option', { value: m, selected: sl.dur === m }, `${m} dk`))),
    coaches.length > 1 ? h('select.slot-coach', { title: 'Bu güne giren hoca', onchange: (e) => { sl.coaches = e.target.value ? [e.target.value] : []; } },
      h('option', { value: '' }, 'Hoca: grubun hocaları'), coaches.map((co) => h('option', { value: co.id, selected: sl.coaches.length === 1 && sl.coaches[0] === co.id }, co.display_name))) : h('span'),
    slots.length > 1 ? h('button.icon-btn', { type: 'button', title: 'Bu saati kaldır', onclick: () => { slots.splice(i, 1); drawSlots(); } }, '✕') : h('span'))),
    h('button.btn.small', { type: 'button', onclick: () => { const last = slots[slots.length - 1]; slots.push({ wd: last.wd % 7 + 1, start: last.start, dur: last.dur, coaches: [] }); drawSlots(); } }, '+ Gün / saat ekle'));
  drawSlots();
  const loc = h('input', { value: c ? c.location || '' : '', placeholder: 'Zoom / Meet bağlantısını yapıştır (ya da Online)' });
  const coachSet = new Set(c ? c.coach_ids : [me.id]);
  const memberSet = new Set(c ? (c.class_members || []).map((x) => x.student_id) : []);
  const kindSeg = h('div.seg', [['grup', 'Grup dersi'], ['ozel', 'Özel ders']].map(([k, l]) => h('button' + (k === kind ? '.active' : ''), { type: 'button', onclick: (e) => { kind = k; [...e.target.parentNode.children].forEach((b) => b.classList.remove('active')); e.target.classList.add('active'); } }, l)));
  const search = h('input.search', { placeholder: 'Öğrenci ara…' });
  const stList = h('div.pick-list');
  const drawStudents = () => {
    const q = search.value.trim().toLocaleLowerCase('tr');
    clear(stList).append(...students.filter((s) => !q || s.display_name.toLocaleLowerCase('tr').includes(q)).map((s) => h('label.pick',
      h('input', { type: 'checkbox', checked: memberSet.has(s.id), onchange: (e) => { if (e.target.checked) memberSet.add(s.id); else memberSet.delete(s.id); } }),
      h('span', s.display_name), h('span.muted.small', s.label && s.label !== 'Grupsuz' ? ' · ' + s.label : ''))));
  };
  search.addEventListener('input', drawStudents); drawStudents();
  const attHost = h('div');
  if (c) attendanceSummary(c).then((el) => attHost.append(el)).catch(() => {});
  const save = async () => {
    if (slots.some((x) => !x.start)) { toast('Her gün için saat seçin', 'error'); return false; }
    if (new Set(slots.map((x) => x.wd)).size !== slots.length) { toast('Aynı güne iki saat eklenemez; o gün için süreyi uzatın ya da ayrı bir ders açın', 'error'); return false; }
    const sorted = slots.slice().sort((a, b) => a.wd - b.wd || a.start.localeCompare(b.start));
    const row = { name: name.value.trim(), kind, weekday: sorted[0].wd, start_time: sorted[0].start, duration_min: sorted[0].dur,
      // once one day has its own coach, the other days get the ticked coaches explicitly (otherwise the day's coach would count for them too)
      slots: sorted.map((x) => ({ wd: x.wd, start: x.start, dur: x.dur, ...(x.coaches.length ? { coaches: x.coaches } : sorted.some((y) => y.coaches.length) ? { coaches: [...coachSet] } : {}) })), location: loc.value.trim() || null,
      // the class's coaches = the ticked ones + whoever teaches one of its days (their programme and student list use this)
      coach_ids: [...new Set([...coachSet, ...sorted.flatMap((x) => x.coaches)])] };
    if (!row.name) { toast('Bir ad yazın', 'error'); return false; }
    (async () => {
      try {
        let id = c && c.id;
        if (c) { const { error } = await supa.from('classes').update(row).eq('id', id); if (error) throw error; }
        else { const { data, error } = await supa.from('classes').insert({ ...row, academy_id: me.coach_id || me.id }).select('id').single(); if (error) throw error; id = data.id; }
        const before = new Set(c ? (c.class_members || []).map((x) => x.student_id) : []);
        const add = [...memberSet].filter((x) => !before.has(x)), del = [...before].filter((x) => !memberSet.has(x));
        if (add.length) { const { error } = await supa.from('class_members').insert(add.map((sid) => ({ class_id: id, student_id: sid }))); if (error) throw error; }
        if (del.length) await supa.from('class_members').delete().eq('class_id', id).in('student_id', del);
        const oldName = c && (c.name !== row.name || c.kind !== row.kind || del.length) ? c.name : null;
        await supa.rpc('class_sync', { cid: id, old_name: oldName });
        toast('Kaydedildi', 'ok');
        await academyStudents().catch(() => {});
        done();
      } catch (e) { toast('Kaydedilemedi: ' + e.message, 'error'); }
    })();
  };
  const actions = [{ label: 'Vazgeç' }];
  if (c) actions.push({ label: 'Sil', onClick: () => {
    modal({ title: 'Silinsin mi?', body: h('p', `"${c.name}" programdan kalkacak; bu derse ait yoklama ve notlar da silinir. Öğrenci hesapları silinmez.`),
      actions: [{ label: 'Vazgeç' }, { label: 'Sil', primary: true, onClick: () => {
        supa.from('classes').delete().eq('id', c.id).then(async ({ error }) => { if (error) toast(error.message, 'error'); else { await supa.rpc('class_release', { old_name: c.name }); toast('Silindi', 'ok'); await academyStudents().catch(() => {}); done(); } });
      } }] });
  } });
  actions.push({ label: 'Kaydet', primary: true, onClick: save });
  modal({ title: c ? c.name : 'Yeni grup / özel ders', wide: true, actions,
    body: h('div.form-col',
      field('Tür', kindSeg), field('Ad', name, 'Grup dersinde öğrencilerin grup adı olur. Özel derste örn. "Özel – Ali Yılmaz".'),
      h('div.form-l', 'Haftalık gün ve saatler'), slotHost,
      field('Ders bağlantısı', loc),
      coaches.length ? field('Hocaları', h('div.coach-pick', coaches.map((co) => h('label.chk', h('input', { type: 'checkbox', checked: coachSet.has(co.id), onchange: (e) => { if (e.target.checked) coachSet.add(co.id); else coachSet.delete(co.id); } }), ' ', co.display_name))), 'Günlerde ayrıca hoca seçilmediyse bu hocalar o güne girer. Bir güne hoca seçerseniz o gün yalnızca o hoca girer ve o ders yalnızca onun programında görünür.') : null,
      h('div.form-l', 'Öğrenciler'), search, stList, attHost) });
}

// Attendance rate per student of one class (all recorded lessons).
async function attendanceSummary(c) {
  const { data: ss } = await supa.from('sessions').select('id, date, status').eq('class_id', c.id).order('date', { ascending: false }).limit(60);
  const held = (ss || []).filter((s) => s.status !== 'cancelled');
  if (!held.length) return h('div');
  const { data: att } = await supa.from('attendance').select('*').in('session_id', held.map((s) => s.id));
  const by = {};
  for (const a of att || []) { by[a.student_id] = by[a.student_id] || { geldi: 0, n: 0 }; by[a.student_id].n++; if (a.status === 'geldi') by[a.student_id].geldi++; }
  return h('div.panel.att-summary', h('div.panel-title', `Devam (yoklama girilmiş ${held.length} ders)`),
    h('table.kv', (c.class_members || []).map((m) => { const r = by[m.student_id]; return h('tr', h('td', studentName(m.student_id)), h('td.num', r ? `%${Math.round((100 * r.geldi) / r.n)}` : '–'), h('td.muted.small', r ? `${r.geldi}/${r.n} ders` : 'kayıt yok')); })));
}

function oneOffDialog(me, done) {
  const students = Object.values(meta.students).sort((a, b) => a.display_name.localeCompare(b.display_name, 'tr'));
  const coaches = Object.values(meta.coaches);
  const title = h('input', { placeholder: 'Örn. Telafi – Cumartesi grubu / Özel ders – Ali' });
  const date = h('input', { type: 'date', value: dateKey(new Date()) });
  const time = h('input', { type: 'time', value: '10:00' });
  const dur = h('select', [45, 60, 75, 90, 120].map((m) => h('option', { value: m, selected: m === 60 }, `${m} dk`)));
  const loc = h('input', { placeholder: 'Zoom / Meet bağlantısı (isteğe bağlı)' });
  const makeup = h('input', { type: 'checkbox' });
  const coachSet = new Set([me.id]), memberSet = new Set();
  modal({ title: 'Tek seferlik ders', wide: true,
    body: h('div.form-col', field('Başlık', title), h('div.form-grid', field('Tarih', date), field('Saat', time), field('Süre', dur), field('Ders bağlantısı', loc)),
      h('label.chk', makeup, ' Telafi dersi'),
      coaches.length > 1 ? field('Hocaları', h('div.coach-pick', coaches.map((co) => h('label.chk', h('input', { type: 'checkbox', checked: coachSet.has(co.id), onchange: (e) => { if (e.target.checked) coachSet.add(co.id); else coachSet.delete(co.id); } }), ' ', co.display_name)))) : null,
      h('div.form-l', 'Öğrenciler'), h('div.pick-list', students.map((s) => h('label.pick', h('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) memberSet.add(s.id); else memberSet.delete(s.id); } }), h('span', s.display_name), h('span.muted.small', s.label && s.label !== 'Grupsuz' ? ' · ' + s.label : ''))))),
    actions: [{ label: 'Vazgeç' }, { label: 'Ekle', primary: true, onClick: () => {
      if (!date.value || !time.value) { toast('Tarih ve saat seçin', 'error'); return false; }
      supa.from('sessions').insert({ academy_id: me.coach_id || me.id, class_id: null, date: date.value, start_time: time.value, duration_min: +dur.value, title: title.value.trim() || null,
        location: loc.value.trim() || null, coach_ids: [...coachSet], student_ids: [...memberSet], makeup: makeup.checked })
        .then(({ error }) => { if (error) toast('Eklenemedi: ' + error.message, 'error'); else { toast('Ders eklendi', 'ok'); done(); } });
    } }] });
}

// ======================= student =======================
export async function nextLessons(limit = 5, days = 14) {
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const { classes, sessions } = await loadAll(from, addDays(from, days));
  const now = `${dateKey(new Date())} ${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
  return expandLessons(classes, sessions, from, days)
    .filter((l) => `${l.date} ${endTime(l.start, l.duration)}` >= now)
    .slice(0, limit)
    .map((l) => { const d = parseKey(l.date); const diff = Math.round((d - from) / 86400e3); return { ...l, dayLabel: diff === 0 ? 'Bugün' : diff === 1 ? 'Yarın' : `${DAYS[(d.getDay() + 6) % 7]} ${fmtDay(d)}` }; });
}

// Student: lessons with their reports. hw = homework linked to lessons (non-make-up) and make-up packages sent to me.
async function studentData() {
  const { data: as } = await supa.from('assignments').select('id, title, package');
  const hw = (as || []).filter((a) => a.package && a.package.lesson);
  const { data: ps } = await supa.from('sessions').select('*, classes(name)').order('date', { ascending: false }).limit(40);
  const { data: a } = await supa.from('attendance').select('*');
  const { data: rd } = await supa.from('session_reads').select('session_id');
  const today = dateKey(new Date());
  return { hw, past: (ps || []).filter((x) => x.date < today || x.finished_at).slice(0, 20), att: a || [], reads: new Set((rd || []).map((r) => r.session_id)) };
}
function reportCtx(s, d) {
  const ref = s.class_id ? { class_id: s.class_id, date: s.date } : { session_id: s.id, date: s.date };
  const hwTitles = d.hw.filter((x) => !x.package.makeup && sameLesson(x.package.lesson, ref)).map((x) => x.title);
  const mk = d.hw.find((x) => x.package.makeup && x.package.lesson.session_id === s.id);
  const a = d.att.find((x) => x.session_id === s.id);
  return { lessonName: (s.classes && s.classes.name) || s.title || 'Ders', hwTitles, attStatus: a ? a.status : null, makeup: mk ? `"${mk.title}" ödevin hazır.` : null };
}

async function studentView(body) {
  clear(body).append(h('div.empty', 'Yükleniyor…'));
  let next = [], d;
  try { [next, d] = await Promise.all([nextLessons(8, 21), studentData()]); } catch (e) { clear(body).append(h('div.empty', 'Program alınamadı: ' + e.message)); return; }
  const today = dateKey(new Date());
  const past = d.past.filter((s) => s.date < today || s.finished_at);
  const attLabel = { geldi: '✓ Geldin', gelmedi: '✗ Gelmedin', mazeretli: 'Mazeretli' };
  clear(body).append(h('div.schedule-student',
    h('div.panel', h('div.panel-title', 'Sonraki derslerin'),
      next.length ? next.map((l) => h('div.next-row' + (l.cancelled ? '.cancelled' : ''), h('b', l.dayLabel), h('span', `${l.start}–${endTime(l.start, l.duration)}`), h('span', l.name), l.location && !lessonLink(l.location) ? h('span.muted.small', l.location) : null, l.cancelled ? null : joinBtn(l.location, '', l),
        l.cancelled ? h('span.chip.warn', 'İptal') : null, l.makeup ? h('span.chip', 'Telafi') : null))
        : h('div.muted', 'Önümüzdeki günlerde dersin görünmüyor.')),
    h('div.panel', h('div.panel-title', 'Geçmiş dersler'),
      past.length ? past.map((s) => {
        const c = reportCtx(s, d);
        return h('div.past-row',
          h('div', h('b', fmtDate(parseKey(s.date))), ' ', c.lessonName, s.topic ? h('span.muted', ' · ' + s.topic) : null,
            s.status === 'cancelled' ? h('span.chip.warn', 'İptal') : c.attStatus ? h('span.chip' + (c.attStatus === 'geldi' ? '.ok' : ''), attLabel[c.attStatus]) : null),
          s.finished_at ? h('button.btn.small' + (d.reads.has(s.id) ? '' : '.primary'), { onclick: async () => { await openStudentReport(s, { ...c, go: window.goTo }); d.reads.add(s.id); } }, d.reads.has(s.id) ? '📋 Ders raporu' : '📋 Ders raporu (yeni)')
            : s.note ? h('div.past-note', s.note) : null,
          !s.finished_at ? c.hwTitles.map((t) => h('button.past-hw', { onclick: () => window.goTo('home') }, '📚 Ödev: ', t)) : null);
      })
        : h('div.muted', 'Henüz kayıtlı ders yok.'))));
}

// Home card for students: the newest lesson report not read yet (missed lessons first).
export function homeLessonReport(go) {
  const host = h('div');
  studentData().then((d) => {
    const from = dateKey(addDays(new Date(), -10));
    const unread = d.past.filter((s) => s.finished_at && s.date >= from && !d.reads.has(s.id));
    if (!unread.length) return;
    const pick = unread.find((s) => { const a = d.att.find((x) => x.session_id === s.id); return a && a.status !== 'geldi'; }) || unread[0];
    const c = reportCtx(pick, d);
    const missed = c.attStatus === 'gelmedi' || c.attStatus === 'mazeretli';
    host.append(h('button.continue-card.report-card', { onclick: async () => { await openStudentReport(pick, { ...c, go }); host.remove(); } },
      h('div', h('div.cc-k', missed ? 'Kaçırdığın dersin özeti' : 'Son dersinin raporu'), h('div.cc-title', c.lessonName + (pick.topic ? ' · ' + pick.topic : '')),
        h('div.muted.small', [longDateShort(pick.date), pick.critical ? 'kritik konum' : '', c.hwTitles.length ? 'ödev' : '', c.makeup ? 'telafi ödevi' : ''].filter(Boolean).join(' · '))),
      h('span.cc-go', 'Oku ▸')));
  }).catch(() => {});
  return host;
}
const longDateShort = (k) => { const x = parseKey(k); return `${x.getDate()} ${['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'][x.getMonth()]}`; };

// Home card for students: the next lesson (and a cancellation warning).
export function homeNextLesson(go) {
  const host = h('div');
  nextLessons(1).then(([l]) => {
    if (!l) return;
    host.append(h('div.panel.next-lesson' + (l.cancelled ? '.cancelled' : ''), { onclick: () => go('program') },
      h('div.nl-icon', '📅'), h('div', h('div.muted.small', l.cancelled ? 'Ders iptal edildi' : 'Sonraki dersin'), h('b', `${l.dayLabel} ${l.start}`), ' · ', l.name, l.location && !lessonLink(l.location) ? h('span.muted.small', ` · ${l.location}`) : null), l.cancelled ? null : joinBtn(l.location, '.big', l)));
  }).catch(() => {});
  return host;
}
