// "📆 Günlük Takip" (coaches): which student did how much on which day, with rating won and lost.
// Sources: latest reports (activity per day), RPC coach_daily_ratings (site ratings, full history), Lichess game export
// (fetched in the coach's browser one student at a time, finished days are cached). Rules: daily-core.js.
import { supa } from './supa.js';
import { h, clear } from '../../src/renderer/core/dom.js';
import { students as reports } from '../../src/renderer/core/assign.js';
import { dayKey } from '../../src/renderer/core/activity.js';
import { syncReports, academyStudents, filterSelect, filterTest } from './coach.js';
import { addDays, mondayOf } from './race-core.js';
import { PERF, lichessDays, indexRatings, dayOf, sumDays, daysBetween, mergeDays, startMs, keyOfMs } from './daily-core.js';

const WD = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const WS = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];
const MON = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const parts = (k) => { const [y, m, d] = k.split('-').map(Number); return { m, d, wd: new Date(y, m - 1, d).getDay() }; };
const long = (k) => { const p = parts(k); return `${p.d} ${MON[p.m - 1]} ${WD[p.wd]}`; };
const short = (k) => { const p = parts(k); return `${p.d} ${MON[p.m - 1].slice(0, 3)}`; };
const FIRST = '2026-11-25'; // the site's first day
const state = { view: 'day', day: null, student: null, span: 14 };

// +12 / −8 / 0 with colour and arrow
const delta = (n) => (n == null ? null : h('span.dl' + (n > 0 ? '.up' : n < 0 ? '.down' : ''), n > 0 ? `▲ +${n}` : n < 0 ? `▼ −${-n}` : '0'));
const wonLost = (up, down) => [h('span.dl.up', `+${Math.round(up)}`), ' kazandı · ', h('span.dl.down', `−${Math.round(down)}`), ' kaybetti'];
const others = (x) => [[x.bot, 'bilgisayara karşı oyun'], [x.endgames, 'oyunsonu'], [x.strategy, 'strateji'], [x.gtm, 'Tahmin Et'], [x.openings, 'açılış tekrarı'], [x.videos, 'video']].filter(([n]) => n).map(([n, l]) => `${n} ${l}`);
const perfLine = (perfs) => Object.entries(perfs).map(([k, p]) => h('span.dp-perf', `${PERF[k] || k} ${p.end} `, delta(p.up - p.down), (p.up && p.down) ? h('span.muted.small', ` (+${p.up} −${p.down})`) : null));

// ---------- Lichess, one request at a time ----------
const CKEY = 'koroglu-lichess-gunluk';
const MAX = 400;
let cache = null;
const loadCache = () => { if (!cache) { try { cache = JSON.parse(localStorage.getItem(CKEY)) || {}; } catch (e) { cache = {}; } } return cache; };
const saveCache = () => { try { localStorage.setItem(CKEY, JSON.stringify(cache)); } catch (e) { /* full or private: memory only */ } };
const covered = (c, from, to) => c && c.since <= from && (to < keyOfMs(c.at) || Date.now() - c.at < 10 * 60e3);
async function fetchLichess(user, from, to) {
  const all = loadCache(), c = all[user.toLowerCase()];
  if (covered(c, from, to)) return;
  const since = c && c.since <= from ? keyOfMs(c.at) : from; // finished days do not change
  const res = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?since=${startMs(since)}&max=${MAX}&moves=false&tags=false&clocks=false&evals=false&opening=false`, { headers: { Accept: 'application/x-ndjson' } });
  if (res.status === 429) throw Object.assign(new Error('Lichess çok sık istek dedi, bir dakika sonra yeniden dene.'), { stop: true });
  if (!res.ok) throw new Error('Lichess: ' + res.status);
  const text = await res.text();
  const fresh = lichessDays(text, user);
  const cut = text.split('\n').filter((l) => l.trim()).length >= MAX; // very busy account: older days of the period may be incomplete
  all[user.toLowerCase()] = { since: c && c.since <= from ? c.since : from, at: Date.now(), cut: cut || undefined, days: mergeDays(c && c.since <= from ? c.days : {}, fresh, startMs(since)) };
  saveCache();
}

export default {
  id: 'gunluk',
  title: 'Günlük Takip',
  short: 'Günlük',
  icon: '📊',
  description: 'Kim, hangi gün kaç soru çözdü, kaç maç yaptı, kaç puan kazandı ve kaybetti.',
  ready: true,
  teacherOnly: true,
  mount(root) {
    let alive = true, run = 0, list = [], ratings = {}, note = '';
    const body = h('div.module-body', h('div.empty', 'Yükleniyor…'));
    clear(root).append(h('div.module', h('div.module-head', h('h2', this.title)), body));
    const today = () => dayKey();
    if (!state.day || state.day > today()) state.day = today();

    const rep = (st) => reports.map[st.id] && reports.map[st.id].last;
    const user = (st) => { const r = rep(st); return r && r.lichess && r.lichess.username; };
    const liOf = (st, from) => { const u = user(st); const c = u && loadCache()[u.toLowerCase()]; return c && c.since <= from ? c.days : null; };
    const one = (st, key) => dayOf(rep(st), ratings[st.id], liOf(st, key), key);
    const range = () => (state.view === 'day' ? [state.day, state.day] : state.view === 'week' ? [mondayOf(state.day), addDays(mondayOf(state.day), 6)] : [addDays(today(), 1 - state.span), today()]);

    // fill in the Lichess games behind the page; the page is redrawn as they arrive
    async function lichess() {
      const mine = ++run, [f, to] = range();
      const back = addDays(today(), -13), from = f < back ? f : back; // two weeks at once: browsing days needs no new requests
      const todo = list.filter((st) => user(st) && (state.view === 'student' ? st.id === state.student : filterTest(st)) && !covered(loadCache()[user(st).toLowerCase()], from, to));
      note = '';
      for (let i = 0; i < todo.length; i++) {
        if (!alive || mine !== run) return;
        note = `Lichess maçları geliyor… ${i + 1}/${todo.length}`; setNote();
        try { await fetchLichess(user(todo[i]), from, to); } catch (e) { if (e.stop) { note = e.message; if (alive && mine === run) draw(); return; } }
        if (!alive || mine !== run) return;
        note = ''; draw();
      }
      note = ''; if (alive && mine === run) setNote();
    }
    const setNote = () => { const el = body.querySelector('.dp-note'); if (el) el.textContent = note; };
    const show = (patch) => { Object.assign(state, patch); draw(); lichess(); window.scrollTo(0, 0); };

    function bar(label, step) {
      const next = addDays(state.day, step), last = step === 7 ? mondayOf(next) > today() : next > today();
      return h('div.dp-bar',
        h('div.seg', [['day', 'Gün'], ['week', 'Hafta']].map(([v, l]) => h('button' + (state.view === v ? '.active' : ''), { onclick: () => show({ view: v }) }, l))),
        filterSelect(list, () => { draw(); lichess(); }),
        h('div.dp-nav', h('button.btn.small', { title: 'Önceki', disabled: state.day <= FIRST, onclick: () => show({ day: addDays(state.day, -step) < FIRST ? FIRST : addDays(state.day, -step) }) }, '◂'), h('b', label),
          h('button.btn.small', { title: 'Sonraki', disabled: last, onclick: () => show({ day: next > today() ? today() : next }) }, '▸')));
    }

    function dayView() {
      const label = (state.day === today() ? 'Bugün · ' : state.day === addDays(today(), -1) ? 'Dün · ' : '') + long(state.day);
      const rows = list.filter((st) => filterTest(st)).map((st) => ({ st, x: one(st, state.day) }));
      const on = rows.filter((r) => r.x.any).sort((a, b) => b.x.solved - a.x.solved || b.x.games - a.x.games), off = rows.filter((r) => !r.x.any);
      const sum = (k) => on.reduce((a, r) => a + r.x[k], 0);
      const card = ({ st, x }) => h('button.dp-card', { onclick: () => show({ view: 'student', student: st.id }) },
        h('div.dp-top', h('b', st.display_name), h('span.spacer'), x.rated ? h('span.dp-rate', `${x.rated.start} → ${x.rated.end} `, delta(x.net)) : null),
        h('div.dp-line', '🧩 ', h('b', `${x.solved} soru`), x.rated ? [` · puanlı: ${x.rated.ok} doğru, ${x.rated.bad} yanlış`] : x.solved ? h('span.muted', ' · puansız (ödev, tekrar, hız)') : null),
        x.rated ? h('div.dp-line.small', 'Puan: ', wonLost(x.rated.up, x.rated.down)) : null,
        h('div.dp-line', '♟ ', h('b', `${x.games} maç`), x.lichess ? ` · ${x.lichess.w} galibiyet, ${x.lichess.d} beraberlik, ${x.lichess.l} mağlubiyet` : null),
        x.lichess && Object.keys(x.lichess.perfs).length ? h('div.dp-line.small', perfLine(x.lichess.perfs)) : null,
        others(x).length ? h('div.dp-line.small.muted', '+ ' + others(x).join(' · ')) : null);
      return [bar(label, 1),
        h('div.dp-sum', h('b', `${on.length}/${rows.length} öğrenci çalıştı`), on.length ? ` · ${sum('solved')} soru · ${sum('games')} maç` : ''),
        on.length ? h('div.dp-cards', on.map(card)) : h('div.empty', 'Bu gün kimse çalışmamış.'),
        off.length ? h('div.dp-off', h('b', 'Çalışmayan: '), off.map((r, i) => [i ? ', ' : '', h('button.linkish', { onclick: () => show({ view: 'student', student: r.st.id }) }, r.st.display_name.split(' ')[0])])) : null];
    }

    function weekView() {
      const mon = mondayOf(state.day), keys = daysBetween(mon, addDays(mon, 6));
      const rows = list.filter((st) => filterTest(st)).map((st) => { const days = keys.map((k) => (k > today() ? null : one(st, k))); return { st, days, sum: sumDays(days.filter(Boolean)) }; }).sort((a, b) => b.sum.active - a.sum.active || b.sum.solved - a.sum.solved);
      const cell = (x, k) => (!x ? h('td') : h('td.dp-cell' + (x.any ? '.on' : ''), { title: `${long(k)}: ${x.solved} soru, ${x.games} maç`, onclick: () => show({ view: 'day', day: k }) }, x.any ? [h('b', x.solved || '·'), x.net ? delta(x.net) : null, x.games ? h('span.dp-g', `♟${x.games}`) : null] : h('span.muted', '–')));
      return [bar(`${short(mon)} – ${short(addDays(mon, 6))}`, 7),
        h('div.study-scroll', h('table.kv.study-table.dp-week', h('thead', h('tr', h('th', 'Öğrenci'), keys.map((k) => h('th' + (k === today() ? '.sorted' : ''), WS[parts(k).wd], h('div.small', parts(k).d))), h('th', 'Toplam'))),
          h('tbody', rows.map((r) => h('tr', h('td', h('button.linkish', { onclick: () => show({ view: 'student', student: r.st.id }) }, h('b', r.st.display_name.split(' ').length > 2 ? r.st.display_name.split(' ').slice(0, 2).join(' ') : r.st.display_name))), r.days.map((x, i) => cell(x, keys[i])),
            h('td.dp-cell', h('b', r.sum.solved), r.sum.net ? delta(r.sum.net) : null, r.sum.games ? h('span.dp-g', `♟${r.sum.games}`) : null)))))),
        h('div.muted.small', 'Üstteki sayı çözülen soru, altındaki bulmaca puanının değişimi, ♟ maç sayısı. Güne ya da öğrenciye dokun.')];
    }

    function studentView() {
      const st = list.find((x) => x.id === state.student);
      if (!st) { state.view = 'day'; return dayView(); }
      const [from, to] = range();
      const days = daysBetween(from < FIRST ? FIRST : from, to).map((k) => one(st, k)), s = sumDays(days);
      const li = liOf(st, from), c = user(st) && loadCache()[user(st).toLowerCase()];
      return [h('div.dp-bar', h('button.btn.small', { onclick: () => show({ view: 'day' }) }, '◂ Günlere dön'), h('div.seg', [[7, '7 gün'], [14, '14 gün'], [30, '30 gün']].map(([v, l]) => h('button' + (state.span === v ? '.active' : ''), { onclick: () => show({ span: v }) }, l)))),
        h('h3.dp-name', st.display_name),
        h('div.dp-card.static',
          h('div.dp-line', h('b', `${s.active}/${days.length} gün çalıştı`), ` · ${s.solved} soru · ${s.games} maç`),
          s.net != null ? h('div.dp-line', `🧩 Bulmaca puanı ${s.start} → ${s.end} `, delta(s.net), h('div.small', wonLost(s.up, s.down), ` · ${s.ok} doğru, ${s.bad} yanlış`)) : null,
          li && s.games ? h('div.dp-line', `♟ ${s.w} galibiyet, ${s.d} beraberlik, ${s.l} mağlubiyet`, Object.keys(s.perfs).length ? h('div.small', perfLine(s.perfs)) : null) : null,
          !user(st) ? h('div.muted.small', 'Lichess hesabı bağlı değil: yalnız sitede yaptığı maçlar görünür.') : null,
          c && c.cut ? h('div.muted.small', `Çok maç yaptığı için yalnız son ${MAX} maç sayıldı.`) : null),
        h('div.study-scroll', h('table.kv.study-table.dp-student', h('thead', h('tr', ['Gün', 'Soru', 'Maç', 'Kazandı', 'Kaybetti', 'Bulmaca puanı', 'Doğru / Yanlış', 'Maç sonucu', 'Maç puanı', 'Diğer'].map((x) => h('th', x)))),
          h('tbody', days.slice().reverse().map((x) => h('tr' + (x.any ? '' : '.no-report'), h('td', short(x.key), h('span.muted.small', ' ' + WS[parts(x.key).wd])),
            h('td', x.solved ? h('b', x.solved) : '–'), h('td', x.games ? h('b', x.games) : '–'), h('td', x.rated ? (x.rated.up ? h('span.dl.up', `+${x.rated.up}`) : '0') : '–'), h('td', x.rated ? (x.rated.down ? h('span.dl.down', `−${x.rated.down}`) : '0') : '–'),
            h('td', x.rated ? [`${x.rated.end} `, delta(x.net)] : '–'), h('td', x.rated ? `${x.rated.ok} / ${x.rated.bad}` : '–'), h('td', x.lichess ? `${x.lichess.w}G ${x.lichess.d}B ${x.lichess.l}M` : '–'),
            h('td', x.lichess && Object.keys(x.lichess.perfs).length ? perfLine(x.lichess.perfs) : '–'), h('td.small', others(x).join(', ') || '–'))))))];
    }

    function draw() {
      if (!alive) return;
      const sc = body.querySelector('.study-scroll'), x = sc ? sc.scrollLeft : 0;
      clear(body).append(...[...(state.view === 'week' ? weekView() : state.view === 'student' ? studentView() : dayView()), h('div.muted.small.dp-note', note),
        h('div.muted.small.dp-foot', 'Bulmaca puanı yalnız puanlı antrenmanda değişir; ödev setleri, Tekrar, Storm ve Rush soru sayısına girer ama puanı değiştirmez. Maçlar Lichess hesabından gelir.')].filter(Boolean));
      const n = body.querySelector('.study-scroll'); if (n) n.scrollLeft = x;
    }

    (async () => {
      await syncReports().catch(() => 0);
      const [l, r] = await Promise.all([academyStudents(), supa.rpc('coach_daily_ratings', { since: FIRST })]);
      if (!alive) return;
      list = l; ratings = indexRatings(r.data);
      if (r.error) console.warn('Günlük puanlar', r.error);
      draw(); lichess();
    })().catch((e) => { if (alive) clear(body).append(h('div.empty', 'Yüklenemedi: ' + e.message)); });
    return { unmount() { alive = false; run++; } };
  },
};
