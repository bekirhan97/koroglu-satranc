// "🏁 Haftanın grup yarışı" — pure rules (tested in test/race.test.mjs). The server computes the same thing in SQL
// (private.race_count + private.race_calc, used by group_race()) — change both together.
//   A day is worth 1 point with 10 correct puzzles (at most 5 of them from Storm/Rush/Streak), a ⭐ with 15.
//   A student gets at most 5 points a week; the group's score is the % of the points it could have had.
//   Who counts in a week: whoever studied (anything) between 10 days before its Monday and its Wednesday. So a student
//   who never started or is on a long break does not pull the group down, and is back in as soon as they can still get 5 days.
//   Two weeks in a row at 70 % or more → the group's daily target becomes 15 (star at 20) and stays there.
export const GOAL_PCT = 70, MAX_DAYS = 5, FAST_CAP = 5, STAR_EXTRA = 5, BREAK_DAYS = 10, TARGETS = [10, 15];
export const RACE_FIRST = '2026-12-28';   // first week shown (warm-up)
export const RACE_START = '2027-01-04';   // first week that counts for raising the target

const pad = (n) => String(n).padStart(2, '0');
const parse = (key) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fmt = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const addDays = (key, n) => fmt(parse(key) + n * 864e5);
export const mondayOf = (key) => addDays(key, -((new Date(parse(key)).getUTCDay() + 6) % 7));

const num = (x) => (typeof x === 'number' && x > 0 ? Math.min(1000, Math.floor(x)) : 0);
// correct answers of a day that count: training + reviews + at most 5 from the fast modes
export const raceCount = (d) => (d ? num(d.okPuzzles) + num(d.okReviews) + Math.min(num(d.okFast), FAST_CAP) : 0);

export function countedIn(days, week) {
  const from = addDays(week, -BREAK_DAYS), to = addDays(week, 2);
  return Object.keys(days || {}).some((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k >= from && k <= to);
}

// The student's own week, Monday first: [{ key, n, point, star, future, today }]
export function myWeek(days, target, today) {
  const mon = mondayOf(today);
  return Array.from({ length: 7 }, (_, i) => {
    const key = addDays(mon, i), n = key > today ? 0 : raceCount((days || {})[key]);
    return { key, n, point: n >= target, star: n >= target + STAR_EXTRA, future: key > today, today: key === today };
  });
}
export const weekPoints = (week) => Math.min(MAX_DAYS, week.filter((d) => d.point).length);

// members: [{ id, team, days }] → one row per student and week (same columns as private.race_calc)
export function raceCalc(members, today) {
  const rows = [];
  const teams = [...new Set(members.map((m) => m.team))];
  const state = Object.fromEntries(teams.map((t) => [t, { target: TARGETS[0], run: 0 }]));
  for (let w = RACE_FIRST; w <= today; w = addDays(w, 7)) {
    for (const team of teams) {
      const { target } = state[team];
      const list = members.filter((m) => m.team === team).map((m) => {
        const ns = Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((k) => k <= today).map((k) => raceCount((m.days || {})[k]));
        return { week: w, id: m.id, team, target, pts: Math.min(MAX_DAYS, ns.filter((n) => n >= target).length), stars: ns.filter((n) => n >= target + STAR_EXTRA).length,
          today: raceCount((m.days || {})[today]), counted: countedIn(m.days, w) };
      });
      const inn = list.filter((x) => x.counted);
      const n = inn.length, teamPts = inn.reduce((a, x) => a + x.pts, 0);
      for (const x of list) rows.push({ ...x, n, team_pts: teamPts });
      const met = n > 0 && teamPts * 100 >= GOAL_PCT * MAX_DAYS * n;
      const st = state[team];
      st.run = met && w >= RACE_START ? st.run + 1 : 0;
      if (st.run >= 2) st.target = TARGETS[1];
    }
  }
  return rows;
}
export const pctOf = (pts, n) => (n ? Math.floor((100 * pts) / (n * MAX_DAYS)) : 0);
