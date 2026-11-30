// Bulmacalar → "🏆 Rekortmenler": the best SCORES in Storm / Rush / Streak (not how much a student studied —
// that is the separate "Sıralama" module, which this file does not touch).
//   Ayın Şampiyonları   – this month's best score, resets on the 1st (Istanbul time)
//   Köroğlu Rekortmenleri – all-time best score
// Whole academy, top 3 per mode, plus the student's own place. Data: leaderboard2() read-only
// (only students whose parents agreed are shown; names as "Ayşe Y.").
import { h, clear } from '../../src/renderer/core/dom.js';
import { supa } from './supa.js';
import { fetchRanking } from './ranking.js';
import { MODES, MEDALS, podium, modesFor } from './records-core.js';

function card([id, title, variants, unit], period, state) {
  const host = h('div.panel.rec-card');
  const draw = async () => {
    const kind = state[id];
    const seg = variants.length > 1 ? h('div.seg.rec-seg', variants.map(([k, l]) =>
      h('button' + (k === kind ? '.active' : ''), { onclick: () => { state[id] = k; draw(); } }, l))) : null;
    const list = h('div.rec-list', h('div.muted.small', 'Yükleniyor…'));
    clear(host).append(h('div.rec-head', h('div.rec-title', title), seg), list);
    try {
      const rows = kind === 'rating'
        ? await supa.rpc('puzzle_rating_records').then(({ data, error }) => { if (error) throw error; return data || []; })
        : await fetchRanking(kind, period, 'academy');
      const { top, me } = podium(rows);
      if (state[id] !== kind) return; // the user switched while loading
      clear(list).append(...[
        top.length ? top.map((r) => h('div.rec-row' + (r.is_me ? '.me' : '') + (r.rank === 1 ? '.first' : ''),
          h('span.rec-medal', MEDALS[r.rank - 1]),
          h('span.rec-name', h('span.rec-n', r.name), r.group_name ? h('span.muted.small.rec-g', r.group_name) : null),
          h('span.rec-score', h('b', r.value), h('span.muted.small', ' ' + unit))))
          : h('div.muted.small.rec-empty', period === 'month' ? 'Bu ay henüz skor yok. İlk şampiyon sen ol!' : 'Henüz skor yok. İlk rekoru sen kır!'),
        me && !top.some((r) => r.is_me)
          ? h('div.rec-mine', me.provisional ? `Puanın: ${me.value} · listeye girmesi için birkaç puanlı bulmaca daha çöz (Antrenman).`
            : me.value > 0 ? [`Sen: ${me.rank}. sıra · ${me.value} ${unit}`,
              top.length ? h('span.muted', ` · podyuma ${Math.max(1, top[top.length - 1].value - me.value)} kaldı`) : null]
            : (period === 'month' ? 'Bu ay henüz oynamadın.' : 'Henüz skorun yok.'))
          : null].flat().filter(Boolean));
    } catch (e) { clear(list).append(h('div.muted.small', 'Alınamadı: ' + e.message)); }
  };
  draw();
  return host;
}

export function recordsView(root) {
  const month = new Date().toLocaleDateString('tr-TR', { month: 'long', timeZone: 'Europe/Istanbul' });
  const section = (icon, title, sub, period) => {
    const state = Object.fromEntries(MODES.map(([id, , v]) => [id, v[0][0]]));
    return h('div.rec-section',
      h('h3.rec-h', icon, ' ', title), h('div.muted.small.rec-sub', sub),
      h('div.rec-grid', modesFor(period).map((m) => card(m, period, state))));
  };
  clear(root).append(h('div.records',
    section('🏅', `Ayın Şampiyonları · ${month[0].toLocaleUpperCase('tr-TR') + month.slice(1)}`, 'Bu ayın en yüksek skorları. Her ayın 1\'inde yeniden başlar.', 'month'),
    section('👑', 'Köroğlu Rekortmenleri', 'Akademinin en yüksek bulmaca puanları ve bugüne kadarki en yüksek skorları.', 'all'),
    h('div.muted.small', 'Yalnızca velisi onay veren öğrenciler listede görünür. Storm, Rush ve Streak\'te her öğrencinin en iyi skoru, bulmaca puanında şu anki puanı sayılır (Antrenman sekmesindeki puan; puanı kesinleşenler, yaklaşık 10+ bulmaca).')));
}
