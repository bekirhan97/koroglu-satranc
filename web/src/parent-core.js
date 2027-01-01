// Parent page ("Veli sayfası") — pure helpers, tested in test/parent.test.mjs. Page and coach dialog: parent.js.
// The data comes from RPC parent_view(link); see docs/teknik/web.md for exactly what it may contain.
import { mondayOf, addDays } from './race-core.js';

// '#veli=<32 hex>' → token, or '' when the link is broken, or null when this is not a parent link at all
export function tokenOf(hash) {
  const m = /^#?veli=(.*)$/.exec(String(hash || ''));
  if (!m) return null;
  const t = m[1].trim().toLowerCase();
  return /^[0-9a-f]{32}$/.test(t) ? t : '';
}

// One calendar week (Monday first) of the page's day rows: { days: [{ key, ... }], active, solved }
export function weekOf(days, today, back = 0) {
  const mon = addDays(mondayOf(today), -7 * back), by = new Map((days || []).map((d) => [d.key, d]));
  const list = Array.from({ length: 7 }, (_, i) => { const key = addDays(mon, i); return { key, future: key > today, active: false, solved: 0, lessons: 0, games: 0, ...(by.get(key) || {}) }; });
  return { days: list, active: list.filter((d) => d.active).length, solved: list.reduce((a, d) => a + d.solved, 0) };
}

export function attendance(lessons) {
  const known = (lessons || []).filter((l) => l.att);
  return { came: known.filter((l) => l.att === 'geldi').length, total: known.length };
}

export function homeworkState(hw, now) {
  const pct = typeof hw.pct === 'number' ? Math.round(hw.pct * 100) : 0;
  if (pct >= 100) return { pct: 100, text: 'Tamamlandı ✓', cls: 'ok' };
  if (hw.due && hw.due < now) return { pct, text: `Süresi doldu · %${pct}`, cls: 'warn' };
  return { pct, text: pct ? `%${pct} tamam` : 'Henüz başlamadı', cls: '' };
}

export const inviteText = (name, url) => `Merhaba, ${name} için satranç takip sayfanız hazır:\n${url}\n\nDerslerde işlenen konuları, yoklamayı, ödevleri ve haftalık çalışmasını buradan görebilirsiniz. Şifre gerekmez; sayfa dersten sonra kendiliğinden güncellenir.\n\nBu link yalnız size özeldir, lütfen başkasıyla paylaşmayın.\nKöroğlu Satranç Akademi`;
