// Pure logic for Bulmacalar → Rekortmenler (web/src/records.js); tested in test/records.test.mjs.
// [id, title, variants [[kind, label]], unit]
export const MODES = [
  ['storm', '⚡ Storm', [['storm3', '3 dk'], ['storm5', '5 dk']], 'bulmaca'],
  ['rush', '🏃 Rush', [['rush3', '3 dk'], ['rush5', '5 dk'], ['survival', 'Hayatta kal']], 'bulmaca'],
  ['streak', '🔥 Streak', [['streak', '']], 'seri'],
];
export const MEDALS = ['🥇', '🥈', '🥉'];

// Same-score students share a place (1, 1, 3). Returns { top: rows with rank ≤ 3 (at most 5 rows), me }.
export function podium(rows) {
  const sorted = rows.filter((r) => r.value > 0 || r.is_me)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'tr'));
  let rank = 0, prev = null;
  const ranked = sorted.map((r, i) => { if (r.value !== prev) { rank = i + 1; prev = r.value; } return { ...r, rank }; });
  const top = ranked.filter((r) => r.value > 0 && r.rank <= 3).slice(0, 5);
  const me = ranked.find((r) => r.is_me) || null;
  return { top, me };
}
