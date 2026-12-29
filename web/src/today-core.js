// Coach home "📅 Bugün" — pure rules (tested in test/today.test.mjs); the card is today.js.
// lesson: an expandLessons() row { key, date, start, duration, cancelled, session, student_ids, location }
const pad = (n) => String(n).padStart(2, '0');
export const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (date, hm) => { const [y, m, d] = date.split('-').map(Number); const [hh, mm] = String(hm || '00:00').split(':').map(Number); return new Date(y, m - 1, d, hh, mm).getTime(); };

// upcoming | live | over, attendance taken or not, how many tapped "Derse katıl"
export function lessonState(l, attendance, joins, now = Date.now()) {
  const start = at(l.date, l.start), end = start + (l.duration || 60) * 60e3;
  const sid = l.session && l.session.id;
  const att = sid ? attendance.filter((a) => a.session_id === sid) : [];
  const ids = new Set(l.student_ids || []);
  const joined = new Set(joins.filter((j) => j.lesson_key === l.key && ids.has(j.student_id)).map((j) => j.student_id));
  return {
    phase: now < start ? 'upcoming' : now < end ? 'live' : 'over',
    attTaken: att.length > 0,
    came: att.filter((a) => a.status === 'geldi').length,
    total: ids.size,
    joined: joined.size,
    reported: !!(l.session && l.session.finished_at),
  };
}

// Lessons of the last `days` days (today included, once over) that were held but have no attendance yet.
export function missingAttendance(lessons, attendance, now = Date.now(), days = 3) {
  const from = keyOf(new Date(now - days * 86400e3));
  return lessons.filter((l) => l.date >= from && !l.cancelled && (l.student_ids || []).length
    && lessonState(l, attendance, [], now).phase === 'over' && !lessonState(l, attendance, [], now).attTaken);
}

// Today's plan of each student, from their latest report: done (all items), started, not yet.
export function planStatus(list, reps, today) {
  const out = { done: [], started: [], none: [] };
  for (const st of list) {
    const p = reps[st.id] && reps[st.id].plan && reps[st.id].plan.days ? reps[st.id].plan.days[today] : null;
    if (p && p[1] > 0 && p[0] >= p[1]) out.done.push(st.id);
    else if (p && p[0] > 0) out.started.push(st.id);
    else out.none.push(st.id);
  }
  return out;
}

// Attendance to suggest: students of the lesson who tapped "Derse katıl" → geldi (only when nothing is marked yet
// and the lesson has started).
export function suggestedMarks(l, att, joins, now = Date.now()) {
  if (att.length || l.cancelled || now < at(l.date, l.start)) return {};
  const ids = new Set(l.student_ids || []);
  const out = {};
  for (const j of joins) if (j.lesson_key === l.key && ids.has(j.student_id)) out[j.student_id] = 'geldi';
  return out;
}
