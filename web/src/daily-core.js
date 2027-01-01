// "📆 Günlük Takip" (coach): what each student did on each day — puzzles, games, rating won and lost.
// Pure functions, tested in test/daily.test.mjs; the page is daily.js.
import { addDays } from './race-core.js';

const pad = (n) => String(n).padStart(2, '0');
export const keyOfMs = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const startMs = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
export const daysBetween = (from, to) => { const out = []; for (let k = from; k <= to; k = addDays(k, 1)) out.push(k); return out; };
export const PERF = { ultraBullet: 'UltraBullet', bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Klasik', correspondence: 'Yazışmalı' };

// Lichess game export (ndjson) → { 'YYYY-MM-DD': { n, w, d, l, perfs: { rapid: { n, up, down, end } } } }.
// Games against the computer and aborted games are left out. `end` = rating after the day's last rated game.
export function lichessDays(text, username) {
  const me = String(username).toLowerCase(), out = {};
  const games = String(text || '').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).sort((a, b) => a.createdAt - b.createdAt);
  for (const g of games) {
    const pl = g.players || {};
    const side = ['white', 'black'].find((c) => pl[c] && pl[c].user && String(pl[c].user.id || pl[c].user.name).toLowerCase() === me);
    if (!side || !pl[side === 'white' ? 'black' : 'white'] || pl[side === 'white' ? 'black' : 'white'].aiLevel) continue;
    if (['created', 'started', 'aborted', 'noStart'].includes(g.status)) continue;
    const day = (out[keyOfMs(g.createdAt)] = out[keyOfMs(g.createdAt)] || { n: 0, w: 0, d: 0, l: 0, perfs: {} });
    day.n++;
    if (!g.winner) day.d++; else if (g.winner === side) day.w++; else day.l++;
    const p = pl[side];
    if (g.rated && typeof p.rating === 'number' && typeof p.ratingDiff === 'number') {
      const k = g.perf || g.speed || 'diğer', x = (day.perfs[k] = day.perfs[k] || { n: 0, up: 0, down: 0, end: null });
      x.n++; if (p.ratingDiff > 0) x.up += p.ratingDiff; else x.down -= p.ratingDiff;
      x.end = p.rating + p.ratingDiff;
    }
  }
  return out;
}

// rows of coach_daily_ratings() → { studentId: { day: { puzzles: {...}, gtm: {...} } } }
export function indexRatings(rows) {
  const out = {};
  for (const r of rows || []) ((out[r.student_id] = out[r.student_id] || {})[r.day] = out[r.student_id][r.day] || {})[r.area] =
    { start: +r.start_r, end: +r.end_r, up: +r.up, down: +r.down, ok: r.n_up, bad: r.n_down, net: +r.end_r - +r.start_r };
  return out;
}

/**
 * One student's day. rep = latest report, ratings = indexRatings()[id], lichess = lichessDays() or null when not (yet) known.
 * games: real games on Lichess; without Lichess data, only the ones played inside the site are known.
 */
export function dayOf(rep, ratings, lichess, key) {
  const a = ((rep && rep.activity && rep.activity.days) || []).find((d) => d.key === key) || {};
  const r = (ratings || {})[key] || {}, li = lichess ? lichess[key] || null : null;
  const rated = r.puzzles || null;
  const solved = Math.max((a.puzzles || 0) + (a.reviews || 0), rated ? rated.ok + rated.bad : 0);
  const out = { key, solved, rated, gtmRating: r.gtm || null, lichess: li, games: lichess ? (li ? li.n : 0) : a.lichessGames || 0, bot: a.playGames || 0,
    endgames: a.endgames || 0, strategy: a.strategy || 0, gtm: a.gtmGames || 0, openings: a.openings || 0, videos: a.videos || 0 };
  out.net = rated ? rated.net : null;
  out.any = !!(solved || out.games || out.bot || out.endgames || out.strategy || out.gtm || out.openings || out.videos || a.gtmMoves);
  return out;
}

// Totals over several days of one student. Rating: from the first day's start to the last day's end.
export function sumDays(days) {
  const out = { solved: 0, games: 0, bot: 0, endgames: 0, strategy: 0, gtm: 0, openings: 0, videos: 0, w: 0, d: 0, l: 0, active: 0, up: 0, down: 0, ok: 0, bad: 0, start: null, end: null, net: null, perfs: {} };
  for (const x of days) {
    for (const k of ['solved', 'games', 'bot', 'endgames', 'strategy', 'gtm', 'openings', 'videos']) out[k] += x[k];
    if (x.any) out.active++;
    if (x.rated) { out.up += x.rated.up; out.down += x.rated.down; out.ok += x.rated.ok; out.bad += x.rated.bad; if (out.start == null) out.start = x.rated.start; out.end = x.rated.end; }
    if (x.lichess) { out.w += x.lichess.w; out.d += x.lichess.d; out.l += x.lichess.l; for (const [k, p] of Object.entries(x.lichess.perfs)) { const q = (out.perfs[k] = out.perfs[k] || { n: 0, up: 0, down: 0, end: null }); q.n += p.n; q.up += p.up; q.down += p.down; q.end = p.end; } }
  }
  if (out.start != null) out.net = out.end - out.start;
  return out;
}

// Cached Lichess days { since, at, days } + a newer fetch that starts at `since2`: newer days win.
export function mergeDays(old, fresh, since2) {
  const from = keyOfMs(since2), out = {};
  for (const [k, v] of Object.entries(old || {})) if (k < from) out[k] = v;
  return Object.assign(out, fresh);
}
