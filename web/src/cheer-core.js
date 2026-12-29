// "💬 Sana not" — automatic encouragement on the student's home page (tested in test/cheer.test.mjs; the card is cheer.js).
// Made on the student's own device from their own data; no coach has to do anything, so the texts speak as the site
// ("Köroğlu Satranç") and never claim that a coach has seen something. Every sentence is a fact from the student's log.
import { addDays, mondayOf, raceCount } from './race-core.js';

export const STREAKS = [3, 5, 7, 10, 14, 21, 30, 50, 75, 100, 150, 200, 365];
const active = (d) => !!d && Object.values(d).some((v) => typeof v === 'number' && v > 0);
const solved = (d) => (d ? (d.puzzles || 0) + (d.reviews || 0) : 0);
const pick = (list, key) => { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0; return list[h % list.length]; };
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// Consecutive study days up to today (or yesterday, while today is still open): { n, start }
export function studyStreak(days, today) {
  let k = active(days[today]) ? today : addDays(today, -1), n = 0, start = null;
  while (active(days[k])) { n++; start = k; k = addDays(k, -1); }
  return { n, start };
}

// Correct rate of a theme in the last 14 days against before: only clear progress on enough puzzles.
export function themeGrowth(history, today, ignore = new Set()) {
  const cut = Date.parse(addDays(today, -13)), per = {};
  for (const x of history || []) for (const t of x.themes || []) {
    if (ignore.has(t)) continue;
    const p = (per[t] = per[t] || { a: 0, aok: 0, b: 0, bok: 0 });
    if (x.t >= cut) { p.b++; if (x.ok) p.bok++; } else { p.a++; if (x.ok) p.aok++; }
  }
  return Object.entries(per).filter(([, p]) => p.a >= 8 && p.b >= 8)
    .map(([theme, p]) => ({ theme, from: Math.round((100 * p.aok) / p.a), to: Math.round((100 * p.bok) / p.b) }))
    .filter((p) => p.to - p.from >= 15 && p.to >= 45).sort((x, y) => (y.to - y.from) - (x.to - x.from))[0] || null;
}

/**
 * @param {object} p  { name, days (activity), today 'YYYY-MM-DD', ratings [[t, r]], history (puzzles), target (race), themeName, ignore }
 * @returns {{ id, icon, title, text, action? }[]} most important first; ids stay the same for the same occasion
 */
export function cheers({ name, days = {}, today, ratings = [], history = [], target = 10, themeName = (t) => t, ignore }) {
  const first = String(name || '').split(' ')[0], out = [];
  const keys = Object.keys(days).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k <= today && active(days[k])).sort();
  const last = keys[keys.length - 1];
  const yest = addDays(today, -1);

  // 1) back after a break
  if (last && gap(last, today) >= 4) {
    out.push({ id: 'donus-' + last, icon: '👋', title: `Tekrar hoş geldin ${first}!`, text: pick([
      'Kaldığın yer seni bekliyor. Bugün 5 bulmaca yeter, gerisi kendiliğinden gelir.',
      'Ara vermek normal, önemli olan dönmek. 5 bulmacayla ısınmaya ne dersin?',
      'Seni yeniden görmek güzel. Küçük başla: bugün yalnız 5 bulmaca.'], last), action: '5 bulmacayla başla' });
  }

  // 2) streak milestones
  const st = studyStreak(days, today);
  const mile = STREAKS.includes(st.n) ? st.n : null;
  if (mile) {
    out.push({ id: `seri-${mile}-${st.start}`, icon: '🔥', title: `${mile} gün üst üste!`, text: mile < 7
      ? pick([`Harika başlangıç ${first}. Alışkanlık böyle kurulur, yarın da bekleriz.`, `${mile} gündür her gün çalışıyorsun ${first}. Zinciri kırma!`], st.start)
      : mile < 21 ? pick([`${first}, ${mile} gün boyunca hiç aksatmadın. Güçlü oyuncuları güçlü yapan tam olarak bu.`, `${mile} günlük seri kolay iş değil. Emeğin tahtada karşılığını verir ${first}.`], st.start)
        : `${mile} gün! Bunu çok az kişi başarır ${first}. Kendinle gurur duyabilirsin.` });
  }

  // 3) puzzle rating above a new hundred for the first time (settled players only)
  const rs = ratings.map((x) => (Array.isArray(x) ? { t: x[0], r: x[1] } : x));
  if (rs.length >= 30) {
    const cut = Date.parse(addDays(today, -2)), old = rs.filter((x) => x.t < cut), now = rs[rs.length - 1];
    if (old.length >= 20 && now.t >= cut) {
      const h = Math.floor(now.r / 100) * 100;
      if (Math.max(...old.map((x) => x.r)) < h) out.push({ id: 'puan-' + h, icon: '📈', title: `Bulmaca puanın ${h}'${suffix(h)} geçti!`, text: `Bu senin şimdiye kadarki en yüksek puanın ${first}. Bir sonraki durak: ${h + 100}.` });
    }
  }

  // 4) last week, on Monday and Tuesday
  const mon = mondayOf(today);
  if (today <= addDays(mon, 1)) {
    const wk = (m) => Array.from({ length: 7 }, (_, i) => days[addDays(m, i)]);
    const a = wk(addDays(mon, -7)), b = wk(addDays(mon, -14));
    const n = a.filter(active).length, nb = b.filter(active).length, pz = a.reduce((s, d) => s + solved(d), 0);
    if (n) {
      out.push({ id: 'hafta-' + mon, icon: '🗓️', title: `Geçen hafta ${n} gün çalıştın`, text: [pz ? `${pz} bulmaca çözdün.` : null,
        n >= 5 ? `Çok iyi bir hafta ${first}, aynen devam!` : nb && n > nb ? `Önceki haftadan ${n - nb} gün fazla, yükseliyorsun ${first}!` : `Bu haftanın hedefi: ${n + 1} gün. Yaparsın ${first}!`].filter(Boolean).join(' ') });
    }
  }

  // 5) a theme that got clearly better (at most one a week)
  const g = themeGrowth(history, today, ignore);
  if (g && active(days[last])) out.push({ id: 'tema-' + mon, icon: '💪', title: `${themeName(g.theme)} konusunda güçlendin`, text: `Doğru oranın %${g.from}'${suffix(g.from, 'abl')} %${g.to}'${suffix(g.to, 'dat')} çıktı. Çalışman işe yarıyor ${first}.` });

  // 6) yesterday
  const y = raceCount(days[yest]);
  if (y >= target) out.push({ id: 'dun-' + yest, icon: y >= target + 5 ? '⭐' : '✅', title: `Dün ${y} doğru çözdün`, text: y >= target + 5
    ? pick([`Yıldızı kaptın ${first}. Bugün bir tane daha?`, `Hedefin de üstüne çıktın ${first}, süper!`], yest)
    : pick([`Günün puanını aldın ${first}. Bugünkü de seni bekliyor!`, `Güzel iş ${first}. Aynı tempoyla bugün de devam!`], yest) });
  return out;
}

// Turkish case endings after a number: 'acc' 1900'ü · 'abl' 30'dan · 'dat' 55'e
export function suffix(n, kase = 'acc') {
  const last = n % 10, tens = Math.floor(n / 10) % 10;
  const word = n === 0 ? 'sıfır' : last ? ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'][last]
    : tens ? ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'][tens] : Math.floor(n / 100) % 10 ? 'yüz' : 'bin';
  const v = word.match(/[aıoueiöü]/g).pop(), end = word[word.length - 1], open = /[aıoueiöü]/.test(end);
  const back = 'aıou'.includes(v), round = 'ouöü'.includes(v);
  if (kase === 'abl') return (/[fstkçşhp]/.test(end) ? 't' : 'd') + (back ? 'an' : 'en');
  if (kase === 'dat') return (open ? 'y' : '') + (back ? 'a' : 'e');
  return (open ? 'y' : '') + (back ? (round ? 'u' : 'ı') : round ? 'ü' : 'i');
}
