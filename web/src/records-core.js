// Pure logic for Bulmacalar → Rekortmenler (web/src/records.js); tested in test/records.test.mjs.
// [id, title, variants [[kind, label]], unit, onlyPeriod?]
// Bulmaca puanı (Antrenman rating) is not a run score: it never resets, so it is only in Köroğlu Rekortmenleri.
// Kind 'rating' → RPC puzzle_rating_records() (settled ratings only, rd ≤ 110); the others → leaderboard2.
export const MODES = [
  ['rating', '🧩 Bulmaca puanı', [['rating', '']], 'puan', 'all'],
  ['storm', '⚡ Storm', [['storm3', '3 dk'], ['storm5', '5 dk']], 'bulmaca'],
  ['rush', '🏃 Rush', [['rush3', '3 dk'], ['rush5', '5 dk'], ['survival', 'Hayatta kal']], 'bulmaca'],
  ['streak', '🔥 Streak', [['streak', '']], 'seri'],
];
export const modesFor = (period) => MODES.filter((m) => !m[4] || m[4] === period);
export const MEDALS = ['🥇', '🥈', '🥉'];

// Same-score students share a place (1, 1, 3). A provisional (unsettled) rating never reaches the podium. Returns { top: rows with rank ≤ 3 (at most 5 rows), me }.
export function podium(rows) {
  const sorted = rows.filter((r) => (r.value > 0 && !r.provisional) || r.is_me)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'tr'));
  let rank = 0, prev = null;
  const ranked = sorted.map((r, i) => { if (r.value !== prev) { rank = i + 1; prev = r.value; } return { ...r, rank }; });
  const top = ranked.filter((r) => r.value > 0 && !r.provisional && r.rank <= 3).slice(0, 5);
  const me = ranked.find((r) => r.is_me) || null;
  return { top, me };
}
