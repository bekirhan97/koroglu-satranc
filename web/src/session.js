// "▶ Bugünü başlat": walks the student through today's plan, one item after the other, without choosing anything.
// A slim bar stays on top of the module: what is being done, how far it is, and the next step. Leaving for another
// page from the menu ends the session; the home card then says "Devam et".
import { h, clear } from '../../src/renderer/core/dom.js';
import { activity } from '../../src/renderer/core/activity.js';
import { todayPlan, routeOf, META } from './plan.js';
import { planProgress, UNIT } from './plan-core.js';

let on = false, cur = null, routing = false;
const skipped = new Set();

const progress = async () => planProgress(await todayPlan(), activity.day());
const nextOf = (pr) => pr.items.find((i) => !i.met && !skipped.has(i.k) && i.k !== cur) || pr.items.find((i) => !i.met && !skipped.has(i.k)) || null;

export function startSession(go) { on = true; cur = null; skipped.clear(); return step(go); }

// Next unfinished item, or home (the plan card congratulates) when there is none.
async function step(go) {
  const it = nextOf(await progress());
  if (!it) { on = false; cur = null; go('home'); return; }
  cur = it.k;
  const id = await routeOf(it);
  routing = true;
  go(id);
}

// A module says "back / finished": go on when the item is done, otherwise the student wants to leave.
export async function sessionBack(go) {
  if (!on) return go('home');
  const it = (await progress()).items.find((i) => i.k === cur);
  if (it && it.met) return step(go);
  on = false; go('home');
}

// Called on every page change. Pages opened by the session itself (and the next set of a homework) keep it alive.
export function sessionNavigate(id) {
  if (routing) { routing = false; return; }
  if (on && cur === 'puzzles' && id.startsWith('asg:')) return;
  on = false;
}
export const sessionOn = () => on;

export function sessionBar(go) {
  if (!on) return null;
  const host = h('div.session-bar');
  const draw = async () => {
    const pr = await progress();
    const it = pr.items.find((i) => i.k === cur);
    if (!it) return;
    const pos = pr.items.indexOf(it) + 1, rest = pr.items.filter((i) => !i.met && i.k !== cur && !skipped.has(i.k));
    const [icon, label] = META[it.k];
    clear(host).append(...[
      h('div.sb-main', h('b', `${icon} ${label}`), h('span.muted.small', ` ${pos}/${pr.total}`),
        h('div.sb-track', h('span', { style: { width: `${Math.round((100 * it.done) / it.target)}%` } })), h('span.sb-num', it.met ? '✓ tamam' : `${it.done}/${it.target} ${UNIT[it.k]}`)),
      it.met
        ? h('button.btn.small.primary', { onclick: () => step(go) }, rest.length ? `Sıradaki: ${META[rest[0].k][1]} ▸` : 'Bitir 🎉')
        : rest.length ? h('button.btn.small.ghost', { title: 'Bunu sonra yap', onclick: () => { skipped.add(cur); step(go); } }, 'Geç ▸') : null].filter(Boolean));
    host.classList.toggle('met', it.met);
  };
  const upd = () => { if (!host.isConnected && host.dataset.live) { window.removeEventListener('activity-changed', upd); return; } host.dataset.live = '1'; draw().catch(() => {}); };
  window.addEventListener('activity-changed', upd);
  draw().catch(() => {});
  return host;
}
