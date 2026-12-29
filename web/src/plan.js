// Home card "🗓️ Bugünkü antrenmanın" (students): today's personal plan and how far it is.
// The plan is made once per day (kv 'plan' { days: { 'YYYY-MM-DD': plan } }, last 30 days) from the student's own data;
// the rules are in plan-core.js. Progress comes from the day's activity counters, so work done anywhere counts.
import { h, clear, toast } from '../../src/renderer/core/dom.js';
import { activity, dayKey } from '../../src/renderer/core/activity.js';
import { assignments } from '../../src/renderer/core/assign.js';
import { store } from '../../src/renderer/core/store.js';
import { pdata, dueReviews, themeAnalysis } from '../../src/renderer/modules/puzzles/data.js';
import { themeName } from '../../src/renderer/modules/puzzles/themes.js';
import { loadCurriculum, lessonById } from '../../src/renderer/modules/endgame/curriculum.js';
import { progress as egProgress } from '../../src/renderer/modules/endgame/index.js';
import { odata, repSummary } from '../../src/renderer/modules/openings/data.js';
import { attemptsOf, activeAttempt } from '../../src/renderer/modules/gtm/session.js';
import { importPgnTexts } from '../../src/renderer/modules/gtm/list.js';
import { loadStrategy, progress as stProgress } from './strategy.js';
import { startSession } from './session.js';
import { addDays } from './race-core.js';
import { buildPlan, BREAK_DAYS, planProgress, minutesLeft, planReport, levelOf, PLAN_VERSION, UNIT } from './plan-core.js';

const api = window.api;
const KEY = 'plan';

export const META = {
  reviews: ['🔁', 'Tekrar', () => 'Daha önce kaçırdığın bulmacalar yeniden'],
  puzzles: ['🧩', 'Bulmaca', (it) => (homeworkSets() ? 'Önce ödevindeki bulmacalar' : it.weak && it.weak.length ? 'Zayıf temaların: ' + it.weak.map(themeName).join(', ') : 'Puanlı antrenman')],
  endgames: ['♔', 'Oyunsonu', () => 'Seviyene göre sıradaki konumlar'],
  strategy: ['🧭', 'Strateji', () => 'Doğru planı bul'],
  gtm: ['♞', 'Hamleyi Tahmin Et', () => 'Bir usta oyununu ustanın yerine oyna'],
  openings: ['📖', 'Açılış tekrarı', () => 'Repertuvarındaki pozisyonlar'],
  play: ['♟', 'Pozisyondan Oyna', () => 'Bilgisayara karşı bir oyun'],
};

// The race's daily number for this student's group (race.js keeps the last known one).
function raceTarget() { try { return Number(localStorage.getItem('koroglu-yaris-hedef')) === 15 ? 15 : 10; } catch (e) { return 10; } }
// Studied before, but not in the last days.
function afterBreak(date) {
  const active = Object.keys(activity.days).filter((k) => k < date && Object.values(activity.days[k]).some((v) => v > 0)).sort();
  return active.length > 0 && active[active.length - 1] <= addDays(date, -BREAK_DAYS);
}
// The homework to do first: the open one with the nearest due date that still has puzzles / endgames left.
const openHomework = () => assignments.list.filter((a) => !a.due || a.due > Date.now()).sort((a, b) => (a.due || 9e15) - (b.due || 9e15));
const homeworkSets = () => openHomework().find((a) => (a.items.sets || []).some((sid) => { const s = pdata.sets.find((x) => x.id === sid), pr = pdata.progress[sid] || {}; return s && s.puzzles.some((q) => !pr[q.id]); })) || null;

async function makePlan(date) {
  await pdata.ensure();
  await assignments.load();
  const rating = store.profile.ratings.puzzles.r;
  const input = { date, rating, due: dueReviews().length, weak: themeAnalysis(pdata.history, rating).weakest, goal: assignments.goal(), target: raceTarget(), light: afterBreak(date) };
  try {
    const [cur] = await Promise.all([loadCurriculum(), egProgress.load()]);
    input.endgame = { items: cur.lessons, chapters: cur.chapters, isDone: (l) => !!egProgress.get(l.id), level: levelOf(egProgress.data.lessons, lessonById, rating) };
  } catch (e) { /* offline: no endgame item today */ }
  try {
    const [d] = await Promise.all([loadStrategy(), stProgress.load()]);
    const byId = new Map(d.items.map((x) => [x.id, x]));
    input.strategy = { items: d.items, chapters: d.chapters, isDone: (x) => !!stProgress.get(x.id), level: levelOf(stProgress.data.items, (id) => byId.get(id), rating) };
  } catch (e) { /* offline */ }
  try {
    await odata.load();
    if (odata.reps.length) { let due = 0; for (const r of odata.reps) due += repSummary(r, await odata.tree(r.id), await odata.srsOf(r.id)).due; input.openings = { due }; }
  } catch (e) { /* no repertoire */ }
  input.gtm = { next: nextGame() };
  return buildPlan(input);
}

const nextGame = () => { const g = store.games.find((x) => activeAttempt(x.id)) || store.games.find((x) => !attemptsOf(x.id).length); return g ? g.id : null; };

// Today's plan (made on the first visit of the day).
export async function todayPlan() {
  const date = dayKey();
  const all = await api.read(KEY, {});
  all.days = all.days || {};
  let plan = all.days[date];
  if (!plan || plan.v !== PLAN_VERSION) {
    plan = await makePlan(date);
    all.days[date] = plan;
    for (const k of Object.keys(all.days).sort().slice(0, -30)) delete all.days[k];
    await api.write(KEY, all);
  }
  return plan;
}

async function markComplete(date) {
  const all = await api.read(KEY, {});
  const p = all.days && all.days[date];
  if (!p || p.completedAt) return false;
  p.completedAt = Date.now();
  await api.write(KEY, all);
  return true;
}

// For the coach (added to the student's report).
export async function planSummary() {
  const all = await api.read(KEY, {});
  await activity.load();
  return planReport(all.days || {}, activity.days);
}

export function planCard(go) {
  const host = h('div.plan-host', h('div.panel.plan-card', h('div.plan-title', '🗓️ Bugünkü antrenmanın'), h('div.muted.small', 'Sana özel plan hazırlanıyor…')));
  (async () => {
    const plan = await todayPlan();
    const pr = planProgress(plan, activity.day());
    if (!pr.total) { clear(host); return; }
    if (pr.complete && (await markComplete(plan.date))) toast('🎉 Bugünkü antrenmanın tamam! Yarın yeni plan hazır.', 'ok');
    const left = minutesLeft(pr);
    await pdata.ensure();
    const started = pr.items.some((i) => i.done);
    clear(host).append(h('div.panel.plan-card' + (pr.complete ? '.complete' : ''),
      h('div.plan-head',
        h('div', h('div.plan-title', pr.complete ? '🎉 Bugünkü antrenmanın tamam!' : '🗓️ Bugünkü antrenmanın'),
          h('div.muted.small', pr.complete ? 'Harika! Yarın sana yeni bir plan hazırlanacak.' : `${pr.met}/${pr.total} tamam` + (left ? ` · kalan ≈ ${left} dk` : '') + ' · sana özel, her gün yenilenir')),
        h('div.plan-ring', { style: { '--p': Math.round(100 * pr.pct) } }, h('span', `%${Math.round(100 * pr.pct)}`))),
      pr.complete ? null : h('button.btn.primary.plan-start', { onclick: () => startSession(go) }, started ? '▶ Devam et' : plan.light ? '▶ Küçük bir başlangıç yap' : '▶ Bugünü başlat'),
      h('div.plan-items', pr.items.map((it) => {
        const [icon, label, sub] = META[it.k] || ['•', it.k, () => ''];
        return h('button.plan-item' + (it.met ? '.met' : ''), { onclick: async () => go(await routeOf(it)) },
          h('span.pi-icon', icon),
          h('span.pi-main', h('span.pi-label', label), h('span.pi-sub', sub(it))),
          h('span.pi-num', `${it.done}/${it.target} ${UNIT[it.k]}`),
          h('span.pi-go', it.met ? '✓' : '▸'));
      }))));
  })().catch((e) => { console.warn('plan', e); clear(host); });
  return host;
}

export async function routeOf(it) {
  if (it.k === 'reviews') return 'puzzles:review';
  if (it.k === 'puzzles') { await pdata.ensure(); const a = homeworkSets(); if (a) return 'asg:' + a.id; }
  if (it.k === 'puzzles') return it.weak && it.weak.length ? 'puzzles:theme:__weak' : 'puzzles';
  if (it.k === 'endgames') return 'plan:endgames';
  if (it.k === 'strategy') return 'plan:strategy';
  if (it.k === 'gtm') return 'plan:gtm';
  if (it.k === 'openings') return 'openings';
  if (it.k === 'play') return 'play';
  return 'home';
}

// ---------- opening a plan item ----------
export async function planEndgames() {
  const plan = await todayPlan();
  const it = plan.items.find((x) => x.k === 'endgames');
  await loadCurriculum();
  await egProgress.load();
  const hw = openHomework().flatMap((a) => a.endgames || []).filter((l) => !egProgress.get(l.id)); // homework first
  const own = it ? it.ids.map(lessonById).filter(Boolean) : [];
  return [...hw, ...own.filter((l) => !hw.some((x) => x.id === l.id))];
}
export async function planStrategy() {
  const plan = await todayPlan();
  const it = plan.items.find((x) => x.k === 'strategy');
  const d = await loadStrategy();
  const byId = new Map(d.items.map((x) => [x.id, x]));
  return it ? it.ids.map((id) => byId.get(id)).filter(Boolean) : [];
}
// The game to play now: one already started, else one never played; with none left, the built-in collections are added.
export async function planGame() {
  let id = nextGame();
  if (!id) {
    try {
      const r = await importPgnTexts([{ name: 'Hazır koleksiyonlar', text: await api.miniatures() }]);
      if (r.added) toast(`${r.added} usta oyunu eklendi (Hazır koleksiyonlar)`, 'ok');
    } catch (e) { /* offline */ }
    id = nextGame();
  }
  return id;
}
