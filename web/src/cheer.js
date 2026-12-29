// Student home "💬 Sana not": one automatic, personal note at a time (rules and texts: cheer-core.js).
// "Tamam" hides that note for good and shows the next one, if any. Seen ids are in kv 'cheer' { seen: [...] }.
import { h, clear } from '../../src/renderer/core/dom.js';
import { store } from '../../src/renderer/core/store.js';
import { activity, dayKey } from '../../src/renderer/core/activity.js';
import { pdata, IGNORE_THEMES } from '../../src/renderer/modules/puzzles/data.js';
import { themeName } from '../../src/renderer/modules/puzzles/themes.js';
import { cheers } from './cheer-core.js';

const KEY = 'cheer';
const PER_DAY = 2;

export function homeCheer(me, go) {
  const host = h('div');
  (async () => {
    await pdata.ensure();
    const st = await window.api.read(KEY, {});
    st.seen = st.seen || [];
    const today = dayKey();
    const pz = store.profile.ratings.puzzles;
    const list = cheers({ name: me.display_name, days: activity.days, today, ratings: pz.history, history: pdata.history, themeName, ignore: IGNORE_THEMES });
    let shown = st.day === today ? st.n || 0 : 0;
    const draw = () => {
      clear(host);
      const c = shown < PER_DAY ? list.find((x) => !st.seen.includes(x.id)) : null;
      if (!c) return;
      const done = async () => { st.seen = [...st.seen, c.id].slice(-200); shown++; st.day = today; st.n = shown; draw(); await window.api.write(KEY, st); };
      host.append(h('div.panel.cheer-card', h('div.cheer-icon', c.icon),
        h('div.cheer-main', h('b.cheer-title', c.title), h('div', c.text), h('div.muted.small', '— Köroğlu Satranç')),
        h('div.row-btns', c.action ? h('button.btn.small.primary', { onclick: () => { done(); go('puzzles'); } }, c.action) : null, h('button.btn.small', { onclick: done }, c.action ? 'Sonra' : 'Tamam'))));
    };
    draw();
  })().catch((e) => console.warn('Sana not', e));
  return host;
}
