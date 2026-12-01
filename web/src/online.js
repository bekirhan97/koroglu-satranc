// "🟢 Şu an çevrimiçi": which students have the site open now, where they are, and when the others were last seen.
// Students: startPresence() calls ping() about once a minute while the page is visible (and once with
// is_active = false when it is hidden), so the coach sees them go offline at once. Only coaches can read it
// (RPC online_students(); table presence, RLS: coaches of the academy).
import { supa } from './supa.js';
import { h, clear } from '../../src/renderer/core/dom.js';
import { normalizePage, pageLabel, onlineFor, lastSeenText, splitOnline } from './online-core.js';

const BEAT = 60 * 1000;

export function startPresence(getPage) {
  let lastPage = null, pending = null;
  const send = (active) => supa.rpc('ping', { page_id: normalizePage(getPage()), is_active: active }).then(() => {}, () => {});
  const beat = () => { if (document.visibilityState !== 'visible') return; lastPage = normalizePage(getPage()); send(true); };
  setInterval(beat, BEAT);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? beat() : send(false)));
  window.addEventListener('pagehide', () => send(false));
  beat();
  return {
    // a new page: tell the coach after 2 s (quick clicks through menus send only the last one)
    pageChanged() {
      clearTimeout(pending);
      pending = setTimeout(() => { if (normalizePage(getPage()) !== lastPage) beat(); }, 2000);
    },
  };
}

// Coach home panel. Refreshes every 30 s while it is on screen.
export function coachOnline(titles) {
  const host = h('div');
  let showAll = false, rows = [], timer = null, error = null;
  const draw = () => {
    const { online, offline } = splitOnline(rows);
    const now = Date.now();
    clear(host).append(h('div.panel.online-panel',
      h('div.panel-title', '🟢 Şu an çevrimiçi', h('span.chip', online.length), h('span.spacer'),
        offline.length ? h('button.btn.small.ghost', { onclick: () => { showAll = !showAll; draw(); } }, showAll ? 'Son görülmeyi gizle ▴' : 'Son görülme ▾') : null),
      error ? h('div.muted.small', 'Alınamadı: ' + error) : null,
      online.length ? h('div.online-list', online.map((r) => h('div.online-row',
        h('span.online-dot'), h('b', r.name), r.group_name ? h('span.muted.small', r.group_name) : null, h('span.spacer'),
        h('span.online-where', r.page ? `📍 ${pageLabel(r.page, titles)}` : '', h('span.muted.small', ` · ${onlineFor(r.online_since, now)}`)))))
        : error ? null : h('div.muted.small', 'Şu an sitede öğrenci yok.'),
      showAll ? h('div.online-list.offline', offline.map((r) => h('div.online-row',
        h('span.online-dot.off'), h('span', r.name), r.group_name ? h('span.muted.small', r.group_name) : null, h('span.spacer'),
        h('span.muted.small', lastSeenText(r.last_seen, now))))) : null,
      showAll ? h('div.muted.small', 'Yalnız hocalar görür. "Son görülme": siteyi en son açtığı ya da çalıştığı zaman.') : null));
  };
  const load = async () => {
    if (timer && !host.isConnected) { clearInterval(timer); return; }
    const { data, error: e } = await supa.rpc('online_students');
    error = e ? e.message : null;
    if (!e) rows = data || [];
    draw();
  };
  load();
  timer = setInterval(load, 30 * 1000);
  return host;
}
