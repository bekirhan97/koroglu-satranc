// "🏁 Haftanın grup yarışı": home cards for students and coaches. Rules: race-core.js; group results: group_race() (server).
// Students see the groups' percentages, their own days and the ⭐ leaders with parental consent — never who is behind.
import { supa } from './supa.js';
import { h, clear, modal, toast } from '../../src/renderer/core/dom.js';
import { activity, dayKey } from '../../src/renderer/core/activity.js';
import { raceCount, countedIn, myWeek, weekPoints, addDays, mondayOf, pctOf, GOAL_PCT, MAX_DAYS, FAST_CAP, STAR_EXTRA, BREAK_DAYS, RACE_START, TARGETS } from './race-core.js';

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const LETTERS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const short = (key) => { const [, m, d] = key.split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };
let target = TARGETS[0];
let seen = null; // { key, n } last known count of today, to congratulate only once

// "Bugünün puanı tamam" while solving, in whatever screen the student is
window.addEventListener('activity-changed', () => {
  if (!window.__me || window.__me.role !== 'student') return;
  const key = dayKey(), n = raceCount(activity.day());
  const before = seen && seen.key === key ? seen.n : n;
  seen = { key, n };
  if (before < target + STAR_EXTRA && n >= target + STAR_EXTRA) toast(`⭐ ${n} doğru! Bugünün yıldızını kazandın.`, 'ok');
  else if (before < target && n >= target) toast(`🏁 ${n} doğru! ${countedIn(activity.days, mondayOf(key)) ? 'Grubuna bugünün puanını kazandırdın.' : 'Bugünün puanını aldın.'} ${STAR_EXTRA} doğru daha: ⭐`, 'ok');
});

export function raceHelp() {
  modal({ title: '🏁 Grup yarışı nasıl işliyor?', body: h('div.race-help', h('ul',
    h('li', h('b', `Günde ${target} doğru bulmaca = 1 puan. `), `Haftada en çok ${MAX_DAYS} puan: 7 günün 5'i yeter.`),
    h('li', h('b', `${target + STAR_EXTRA} doğru = ⭐ yıldız. `), 'Grubun puanını değiştirmez, senin adının yanında görünür.'),
    h('li', `Antrenman, set ve Tekrar'daki ilk denemede doğru çözdüklerin sayılır. Storm, Rush ve Streak'ten günde en çok ${FAST_CAP} doğru sayılır.`),
    h('li', `Grubun yüzdesi: toplanan puan ÷ toplanabilecek puan. Hedef %${GOAL_PCT}; hedefi geçen her grup kazanır.`),
    h('li', `İki hafta üst üste hedefi geçen grubun günlük hedefi ${TARGETS[1]} doğruya çıkar.`),
    h('li', 'Hafta Pazartesi başlar, Pazar gecesi biter.'),
    h('li', `${BREAK_DAYS} günden uzun ara veren öğrenci dönene kadar grubun yüzdesine katılmaz. Çarşambaya kadar dönen (ya da yeni başlayan) o hafta, sonra dönen gelecek hafta sayılır.`))),
    actions: [{ label: 'Tamam', primary: true }] });
}

const teamRow = (t, extra) => {
  const pct = pctOf(t.pts, t.n), met = t.n > 0 && t.pts * 100 >= GOAL_PCT * MAX_DAYS * t.n;
  return h('div.race-team' + (t.mine ? '.mine' : '') + (met ? '.met' : ''),
    h('div.race-team-top', h('b', t.team), t.mine ? h('span.chip', 'Senin grubun') : null, t.target > TARGETS[0] ? h('span.chip', `günde ${t.target}`) : null, h('span.spacer'),
      met ? h('span.race-met', '✓ hedef') : null, h('b.race-pct', `%${pct}`)),
    h('div.race-bar', h('span', { style: { width: `${pct}%` } }), h('i', { style: { left: `${GOAL_PCT}%` } })), extra || null);
};
const sorted = (teams) => teams.filter((t) => t.n > 0).sort((a, b) => pctOf(b.pts, b.n) - pctOf(a.pts, a.n) || a.team.localeCompare(b.team, 'tr'));
const title = (week) => [`🏁 Haftanın grup yarışı`, h('span.muted.small', ` ${short(week)} – ${short(addDays(week, 6))}`), week < RACE_START ? h('span.chip', 'Isınma haftası') : null, h('span.spacer'),
  h('button.btn.small.ghost', { onclick: raceHelp }, 'Nasıl işliyor?')];
const starLine = (list, label) => (list && list.length ? h('div.race-stars', h('b', label), list.map((s) => h('span.race-star' + (s.is_me ? '.me' : ''), `${s.name} ⭐${s.stars}`))) : null);
const lastWeek = (w) => { const ts = w ? sorted(w.teams) : []; return ts.some((t) => t.pts > 0) ? h('div.muted.small.race-last', 'Geçen hafta: ', ts.map((t) => `${t.team} %${pctOf(t.pts, t.n)}${t.pts * 100 >= GOAL_PCT * MAX_DAYS * t.n ? ' ✓' : ''}`).join(' · ')) : null; };

async function fetchRace() {
  const { data, error } = await supa.rpc('group_race');
  if (error) throw error;
  const weeks = (data && data.weeks) || [];
  return { cur: weeks[0], prev: weeks[1] || null };
}

export function homeRace(go) {
  const host = h('div');
  fetchRace().then(({ cur, prev }) => {
    if (!cur) return;
    const mine = cur.teams.find((t) => t.mine);
    if (mine) { target = mine.target; try { localStorage.setItem('koroglu-yaris-hedef', String(target)); } catch (e) { /* private mode */ } }
    const n = raceCount(activity.day()); seen = { key: dayKey(), n };
    const week = myWeek(activity.days, target, dayKey());
    // on a break or new: say from when the points count for the group
    const inGroup = countedIn(activity.days, cur.week);
    const note = inGroup ? null : dayKey() <= addDays(cur.week, 2) ? 'Çarşambaya kadar çalışmaya başla, puanların bu hafta grubuna sayılsın.' : 'Bu haftaki puanların senin; grubunun yüzdesine gelecek haftadan itibaren sayılacak.';
    const goal = n >= target ? target + STAR_EXTRA : target;
    const text = n >= target + STAR_EXTRA ? '⭐ Bugün yıldız aldın!' : n >= target ? `✓ Bugünün puanı tamam. Yıldıza ${goal - n} doğru kaldı.` : `Bugünün puanına ${goal - n} doğru kaldı.`;
    host.append(h('div.panel.race-panel', h('div.panel-title', title(cur.week)),
      h('div.race-me', h('div.race-me-main', h('div', h('b', `Bugün ${n} doğru`), h('span.muted.small', ` · ${text}`)),
        h('div.race-bar.me', h('span', { style: { width: `${Math.min(100, (100 * n) / goal)}%` } })),
        h('div.race-days', week.map((d, i) => h('span.race-day' + (d.star ? '.star' : d.point ? '.point' : '') + (d.today ? '.now' : ''), { title: `${short(d.key)}: ${d.n} doğru` }, h('small', LETTERS[i]), d.star ? '⭐' : d.point ? '✓' : d.future ? '' : d.n || '–')),
          h('span.muted.small', `${weekPoints(week)}/${MAX_DAYS} puan`))),
        n < target + STAR_EXTRA ? h('button.btn.primary', { onclick: () => go('puzzles') }, 'Bulmaca çöz') : null),
      note ? h('div.muted.small.race-note', note) : null,
      h('div.race-teams', sorted(cur.teams).map((t) => teamRow(t))),
      starLine(cur.stars, 'Haftanın yıldızları'), lastWeek(prev)));
  }).catch((e) => console.warn('Grup yarışı', e));
  return host;
}

export function coachRace() {
  const host = h('div');
  fetchRace().then(({ cur, prev }) => {
    if (!cur || !cur.teams.length) return;
    let show = cur;
    const draw = () => {
      const people = (t) => h('div.td-students', (t.students || []).slice().sort((a, b) => b.pts - a.pts || b.stars - a.stars || a.name.localeCompare(b.name, 'tr')).map((s) => (s.counted
        ? h('span.td-st' + (show === cur && s.today >= t.target ? '.done' : ''), { title: show === cur ? `Bugün ${s.today} doğru` : '' }, `${s.name.split(' ')[0]} ${s.pts}/${MAX_DAYS}${s.stars ? ` ⭐${s.stars}` : ''}`)
        : h('span.td-st.muted', { title: 'Başlamadı ya da ara verdi; grubun yüzdesini etkilemez' }, `${s.name.split(' ')[0]} –`))));
      clear(host).append(h('div.panel.race-panel', h('div.panel-title', title(show.week)),
        prev ? h('div.seg', [[cur, 'Bu hafta'], [prev, 'Geçen hafta']].map(([w, l]) => h('button' + (show === w ? '.active' : ''), { onclick: () => { show = w; draw(); } }, l))) : null,
        h('div.race-teams', [...sorted(show.teams), ...show.teams.filter((t) => !t.n)].map((t) => teamRow(t, people(t)))),
        starLine(show.stars, 'Yıldızlar'),
        h('div.muted.small', `Öğrencinin yanındaki sayı bu haftaki puanı (en çok ${MAX_DAYS}); ✓ bugünün puanını aldı, – ${BREAK_DAYS} günden uzun ara verdi ya da hiç başlamadı (yüzdeye katılmaz). Öğrenciler tek tek puanları görmez, yalnız grupların yüzdesini ve velisi onay veren yıldızlıları görür.`)));
    };
    draw();
  }).catch((e) => console.warn('Grup yarışı', e));
  return host;
}
