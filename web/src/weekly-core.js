// "📚 Haftalık ödev taslakları" — pure rules (tested in test/weekly.test.mjs); the card is weekly.js.
// Each Monday every student gets a homework draft made from their latest report; nothing is sent until a coach approves.
//   draft: { sid, week, kind: 'normal'|'light', why: [text], sets: [{ theme, count, min, max, ok?, n? }], endgames: [id], note }
import { addDays, mondayOf } from './race-core.js';
import { pickNext, startLevel, levelOf } from './plan-core.js';

export const SIZE = { normal: { themes: 2, count: 8, endgames: 2 }, light: { themes: 1, count: 8, endgames: 1 } };
export const BREAK_DAYS = 10;
// labels that are not something to practise as a theme, or too rare
const SKIP = new Set(['mateIn1', 'enPassant', 'castling', 'underPromotion', 'collinearMove', 'xRayAttack', 'mateIn5']);
const FALLBACK = [[1700, ['fork', 'pin', 'mateIn2', 'hangingPiece', 'skewer', 'discoveredAttack']], [9999, ['deflection', 'quietMove', 'discoveredAttack', 'defensiveMove', 'attraction', 'sacrifice']]];
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// Drafts are offered from Monday to Thursday (a homework given on Friday would be due in two days).
export function draftWeek(today) {
  const mon = mondayOf(today);
  return today <= addDays(mon, 3) ? mon : null;
}
export const weekTitle = (week) => { const [, m, d] = week.split('-').map(Number); return `Haftalık ödev · ${d} ${MONTHS[m - 1]}`; };
export const dueOf = (week) => { const [y, m, d] = addDays(week, 6).split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59).getTime(); };

export function lastStudy(report) {
  const days = ((report && report.activity && report.activity.days) || []).filter((d) => Object.entries(d).some(([k, v]) => k !== 'key' && v > 0));
  return days.length ? days[days.length - 1].key : null;
}

// Themes the student really gets wrong: ≥ 5 rated puzzles and under 65 % correct, hardest for them first.
// (The report's own "zayıf" label also marks themes solved perfectly on easy puzzles.) Recently given themes wait.
export function weakThemes(themes, { n = 2, recent = [], rating = 1500 } = {}) {
  const all = (themes || []).filter((t) => t.n >= 5 && t.ok / t.n < 0.65 && !SKIP.has(t.theme)).sort((a, b) => a.diff - b.diff);
  const fresh = all.filter((t) => !recent.includes(t.theme));
  const out = fresh.slice(0, n).map((t) => ({ theme: t.theme, ok: t.ok, n: t.n }));
  const known = new Set((themes || []).filter((t) => t.n >= 5 && t.ok / t.n >= 0.65).map((t) => t.theme));
  const base = FALLBACK.find(([r]) => rating < r)[1];
  // then new themes the student has not shown to know, then repeats, then anything
  for (const t of [...base.filter((x) => !recent.includes(x) && !known.has(x)), ...all.map((x) => x.theme), ...base]) {
    if (out.length >= n) break;
    if (!out.some((x) => x.theme === t)) { const s = all.find((x) => x.theme === t); out.push(s ? { theme: t, ok: s.ok, n: s.n } : { theme: t }); }
  }
  return out;
}

const range = (r, lo, hi) => { const c = (x) => Math.max(600, Math.min(2700, Math.round(x / 50) * 50)); const min = c(r + lo); return { min, max: Math.max(min + 150, c(r + hi)) }; };
const list = (xs) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' ve ' + xs[xs.length - 1] : xs[0]);

/**
 * @param {object} p
 * @param {{id, name}} p.student
 * @param {object} p.report      the student's latest report
 * @param {string} p.week        Monday 'YYYY-MM-DD'
 * @param {string} p.today
 * @param {object[]} p.given     earlier weekly homework of this student: [{ id, week, themes }]
 * @param {object|null} p.cur    endgame curriculum { lessons, chapters, byId }
 * @param {function} p.themeName
 */
export function makeDraft({ student, report, week, today, given = [], cur = null, themeName = (t) => t }) {
  const rating = report.ratings.puzzles.r, pz = report.puzzles;
  const first = student.name.split(' ')[0];
  const last = lastStudy(report);
  const onBreak = !last || last < addDays(today, -BREAK_DAYS);
  const prev = given.filter((g) => g.week < week).sort((a, b) => (a.week < b.week ? 1 : -1));
  const prevDone = prev[0] && prev[0].week === addDays(week, -7) ? (report.assignments || []).find((a) => a.id === prev[0].id) : null;
  const unfinished = !!(prev[0] && prev[0].week === addDays(week, -7)) && (!prevDone || prevDone.pct < 0.5);
  const recentOk = pz.last7 >= 20 ? pz.last7ok / pz.last7 : null;
  const hasty = recentOk != null && recentOk < 0.4;
  const kind = onBreak || unfinished ? 'light' : 'normal';
  const size = SIZE[kind];
  const span = hasty ? range(rating, -550, -250) : onBreak ? range(rating, -450, -200) : range(rating, -350, -50);
  const sets = weakThemes(pz.themes, { n: size.themes, recent: prev.slice(0, 2).flatMap((g) => g.themes || []), rating }).map((t) => ({ ...t, count: size.count, ...span }));
  let endgames = [];
  if (cur) {
    const done = report.endgame || {};
    endgames = pickNext(cur.lessons.filter((l) => !/^c-/.test(l.id)), cur.chapters, (l) => !!done[l.id], { n: size.endgames, minLevel: levelOf(done, (id) => cur.byId.get(id), rating), day: Math.floor(Date.parse(week) / 6048e5) });
  }
  const names = list(sets.map((s) => themeName(s.theme)));
  const why = [], note = [];
  if (onBreak) { why.push(last ? 'ara verdi' : 'henüz çalışmadı'); note.push(`Merhaba ${first}, seni özledik! Bu haftaki ödevin kısa: ${names}.`); }
  else if (unfinished) { why.push('geçen haftanınki yarım'); note.push(`Merhaba ${first}! Geçen haftanın ödevi yarım kaldı, önce onu bitir. Bu haftaki o yüzden kısa: ${names}.`); }
  else note.push(`Merhaba ${first}! Bu haftanın konusu: ${names}.${sets.some((s) => s.n) ? ' Bu konularda biraz zorlanıyorsun, birlikte güçlendirelim.' : ''}`);
  if (hasty) { why.push(`son hafta %${Math.round(100 * recentOk)} doğru`); note.push('Acele etme: Önce rakibin tehdidine bak, hamleleri kafanda sonuna kadar hesapla, sonra oyna.'); }
  if (pz.reviewDue > 30 && !onBreak) { // someone just coming back should not be greeted with a backlog
    why.push(`${pz.reviewDue} tekrar birikti`); note.push('Tekrar bölümünde bulmacaların birikti, her gün 10 tanesini çöz.');
  }
  note.push('Her gün birkaç tane çözmen yeter. İlk denemede doğru çözdüklerin grup yarışına da sayılır.');
  return { sid: student.id, week, kind, why, sets, endgames, note: note.join(' ') };
}
