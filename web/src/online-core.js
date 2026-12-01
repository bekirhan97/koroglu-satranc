// Pure logic for "🟢 Şu an çevrimiçi" (web/src/online.js); tested in test/online.test.mjs.

// The page id sent with ping(): the module, not the details (exam:<id> → exam, lichess:<game> → lichess).
export const normalizePage = (id) => {
  const s = String(id || 'home');
  return (s.startsWith('exam:') ? 'exam' : s.split(':')[0]).slice(0, 40);
};

const EXTRA = { home: 'Ana sayfa', settings: 'Ayarlar', exam: 'Sınav', egasg: 'Oyunsonu', asg: 'Bulmacalar' };
export const pageLabel = (page, titles = {}) => (page ? titles[page] || EXTRA[page] || page : '');

const MIN = 60 * 1000;
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
const hm = (d) => new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });

// How long the student has been on the site: "yeni girdi", "12 dk", "1 sa 5 dk".
export function onlineFor(since, now = Date.now()) {
  if (!since) return '';
  const m = Math.max(0, Math.floor((now - new Date(since).getTime()) / MIN));
  if (m < 1) return 'yeni girdi';
  if (m < 60) return `${m} dk`;
  return `${Math.floor(m / 60)} sa${m % 60 ? ` ${m % 60} dk` : ''}`;
}

// "Son görülme": az önce · 25 dk önce · bugün 14:05 · dün 21:40 · 3 gün önce · 18 Kasım
export function lastSeenText(at, now = Date.now()) {
  if (!at) return 'hiç girmedi';
  const t = new Date(at).getTime();
  const diff = now - t;
  if (diff < 2 * MIN) return 'az önce';
  if (diff < 60 * MIN) return `${Math.floor(diff / MIN)} dk önce`;
  if (dayKey(t) === dayKey(now)) return `bugün ${hm(t)}`;
  if (dayKey(t) === dayKey(now - 24 * 60 * MIN)) return `dün ${hm(t)}`;
  const days = Math.round((new Date(dayKey(now)) - new Date(dayKey(t))) / (24 * 60 * MIN));
  if (days < 7) return `${days} gün önce`;
  return new Date(t).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' });
}

// Rows from online_students(): online first (longest on top), then by last seen (never seen last).
export function splitOnline(rows) {
  const list = rows || [];
  const online = list.filter((r) => r.online).sort((a, b) => new Date(a.online_since || 0) - new Date(b.online_since || 0));
  const offline = list.filter((r) => !r.online).sort((a, b) => (b.last_seen ? new Date(b.last_seen) : 0) - (a.last_seen ? new Date(a.last_seen) : 0) || a.name.localeCompare(b.name, 'tr'));
  return { online, offline };
}
