// "Bugünkü antrenmanın": every day a short personal plan (≈25 dk), chosen once per day from what the student
// needs most — waiting reviews, weak puzzle themes, the next endgame positions and strategy questions at their
// level, now and then a Tahmin Et game; the teacher's daily goal (if any) is folded in. Nothing for the coach to set.
// Pure part (tested in test/plan.test.mjs); the card and the data gathering are in plan.js.
//   plan: { v, date: 'YYYY-MM-DD', items: [{ k, target, ids?, weak? }] }
//   progress = the day's activity counters (activity.json), so work done anywhere counts.
import { raceCount } from './race-core.js';
//   v2: the puzzle item counts correct answers exactly like the group race (race-core.js), so there is one number: "10 doğru"
export const PLAN_VERSION = 2;
export const COUNTER = { reviews: 'reviews', puzzles: 'puzzles', endgames: 'endgames', strategy: 'strategy', gtm: 'gtmGames', openings: 'openings', play: 'playGames' };
export const UNIT = { reviews: 'bulmaca', puzzles: 'doğru', endgames: 'konum', strategy: 'soru', gtm: 'oyun', openings: 'pozisyon', play: 'oyun' };
export const MINUTES = { reviews: 0.5, puzzles: 1.5, endgames: 3, strategy: 1, gtm: 10, openings: 0.5, play: 10 };
export const DEFAULTS = { reviews: 10, puzzles: 10, endgames: 2, strategy: 3 };

// coming back after a break of this many days: a small first day
export const BREAK_DAYS = 4;
export const LIGHT = { puzzles: 5, endgames: 1 };

const dayNumber = (key) => { const [y, m, d] = key.split('-').map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 864e5); };

// First endgame/strategy level for a student who has not chosen one: from the puzzle rating, at most "Orta".
export const startLevel = (rating) => (rating < 1300 ? 1 : rating < 1600 ? 2 : 3);

// Level the student works at: never below the puzzle-rating start, follows the newest finished item upwards.
export function levelOf(done, byId, rating) {
  let last = null;
  for (const [id, p] of Object.entries(done || {})) if (p && p.done && byId(id) && (!last || (p.last || p.done) > last.t)) last = { t: p.last || p.done, lv: byId(id).level || 1 };
  return Math.max(startLevel(rating), last ? last.lv : 1);
}

// n unfinished items at the lowest level ≥ minLevel that still has some (lower levels only when nothing is left above);
// the starting chapter changes every day so the plan does not stay in one chapter, the order inside a chapter is the curriculum's.
export function pickNext(items, chapters, isDone, { n, minLevel = 1, day = 0 }) {
  const undone = items.filter((x) => !isDone(x));
  if (!undone.length || n <= 0) return [];
  const levels = [...new Set(undone.map((x) => x.level || 1))].sort((a, b) => a - b);
  const lv = levels.find((l) => l >= minLevel) ?? levels[levels.length - 1];
  const pool = undone.filter((x) => (x.level || 1) === lv);
  const order = [...(chapters || []).map((c) => c.id), ...pool.map((x) => x.ch)];
  const chs = [...new Set(order)].filter((id) => pool.some((x) => x.ch === id));
  const start = ((day % chs.length) + chs.length) % chs.length;
  const out = [];
  for (let k = 0; k < chs.length && out.length < n; k++) {
    const ch = chs[(start + k) % chs.length];
    for (const x of pool) if (x.ch === ch && out.length < n) out.push(x.id);
  }
  return out;
}

/**
 * @param {object} p
 * @param {string} p.date        'YYYY-MM-DD' (local)
 * @param {number} p.rating      puzzle rating
 * @param {number} p.due         puzzle reviews waiting now
 * @param {string[]} p.weak      weakest puzzle themes
 * @param {number} p.target     correct puzzles for a race point (10, or 15 for a raised group)
 * @param {boolean} p.light      first day after a break: 5 puzzles and one endgame, nothing else
 * @param {object|null} p.goal   assignments.goal(): { puzzles, openings, gtmGames, playGames, from }
 * @param {object|null} p.endgame  { items, chapters, isDone, level? }
 * @param {object|null} p.strategy { items, chapters, isDone, level? }
 * @param {object|null} p.gtm      { next: gameId|null } — always offered every other day (built-in games if none)
 * @param {object|null} p.openings { due } — only when the student has a repertoire
 */
export function buildPlan({ date, rating = 1500, due = 0, weak = [], goal = null, endgame = null, strategy = null, gtm = null, openings = null, target = DEFAULTS.puzzles, light = false }) {
  const day = dayNumber(date);
  const g = goal || {};
  const items = [];
  const withGame = !!gtm && (g.gtmGames > 0 || day % 2 === 0); // the game takes 10 minutes: less of the rest that day
  if (due > 0 && !light) items.push({ k: 'reviews', target: Math.min(due, DEFAULTS.reviews) });
  items.push({ k: 'puzzles', target: Math.max(1, Math.min(60, light ? LIGHT.puzzles : +g.puzzles || target)), weak: (weak || []).slice(0, 3) });
  if (endgame) {
    const ids = pickNext(endgame.items, endgame.chapters, endgame.isDone, { n: light ? LIGHT.endgames : withGame ? 1 : DEFAULTS.endgames, minLevel: endgame.level || startLevel(rating), day });
    if (ids.length) items.push({ k: 'endgames', target: ids.length, ids });
  }
  if (light) return { v: PLAN_VERSION, date, light: true, items };
  if (strategy) {
    const ids = pickNext(strategy.items, strategy.chapters, strategy.isDone, { n: withGame ? 2 : DEFAULTS.strategy, minLevel: strategy.level || startLevel(rating), day });
    if (ids.length) items.push({ k: 'strategy', target: ids.length, ids });
  }
  if (withGame) items.push({ k: 'gtm', target: Math.max(1, Math.min(5, +g.gtmGames || 1)), gameId: gtm.next || null });
  if (openings && (openings.due > 0 || g.openings > 0)) items.push({ k: 'openings', target: Math.max(1, Math.min(60, +g.openings || Math.min(openings.due, 10))) });
  if (g.playGames > 0) items.push({ k: 'play', target: Math.min(5, +g.playGames) });
  return { v: PLAN_VERSION, date, items };
}

// How far the day's plan is, from the day's activity counters.
export function planProgress(plan, day = {}) {
  const items = (plan && plan.items ? plan.items : []).map((it) => {
    const raw = it.k === 'puzzles' && plan.v >= 2 ? raceCount(day) : day[COUNTER[it.k]] || 0;
    return { ...it, raw, done: Math.min(raw, it.target), met: raw >= it.target };
  });
  const met = items.filter((i) => i.met).length;
  // every item weighs the same (10 puzzles should not outweigh one Tahmin Et game)
  const pct = items.length ? items.reduce((a, i) => a + i.done / i.target, 0) / items.length : 0;
  return { items, met, total: items.length, complete: items.length > 0 && met === items.length, pct };
}

// Rough time of what is left (minutes, rounded to 5).
export function minutesLeft(pr) {
  // about half of the waiting reviews will be right and count as correct puzzles too
  const rev = pr.items.find((i) => i.k === 'reviews'), half = rev ? (rev.target - rev.done) / 2 : 0;
  const m = pr.items.reduce((a, i) => a + Math.max(0, i.target - i.done - (i.k === 'puzzles' ? half : 0)) * (MINUTES[i.k] || 1), 0);
  return m <= 0 ? 0 : Math.max(5, Math.round(m / 5) * 5);
}

// For the report the coach sees: { days: { 'YYYY-MM-DD': [met, total] } } (last 14 plans).
export function planReport(plans, activityDays) {
  const out = {};
  for (const k of Object.keys(plans || {}).sort().slice(-14)) {
    const pr = planProgress(plans[k], (activityDays || {})[k] || {});
    out[k] = [pr.met, pr.total];
  }
  return { days: out };
}
