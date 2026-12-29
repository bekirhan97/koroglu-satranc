// Coach home "📚 Haftalık ödev taslakları": every Monday a homework draft per student, made on the coach's device from
// the latest reports (rules: weekly-core.js). Nothing goes out until the coach presses Gönder. No server job, no table:
// a sent draft is a normal assignment with package.auto = { week, themes }, skipped / edited drafts are in kv 'teacher/weekly'.
import { supa } from './supa.js';
import { h, clear, modal, toast } from '../../src/renderer/core/dom.js';
import { buildPackage, students as reports } from '../../src/renderer/core/assign.js';
import { THEME_GROUPS, themeName } from '../../src/renderer/modules/puzzles/themes.js';
import { loadCurriculum } from '../../src/renderer/modules/endgame/curriculum.js';
import { academyStudents, createAssignment } from './coach.js';
import { dayKey } from '../../src/renderer/core/activity.js';
import { draftWeek, weekTitle, dueOf, makeDraft } from './weekly-core.js';

const KEY = 'teacher/weekly';
const nPz = (d) => d.sets.reduce((a, s) => a + s.count, 0);

// Weekly homework and other homework already given: { sid: { weekly: [{ id, week, themes }], other: [created_at] } }
async function given() {
  const { data, error } = await supa.from('assignments').select('id, created_at, auto:package->auto, makeup:package->makeup, assignment_targets(student_id)').order('created_at', { ascending: false }).limit(300);
  if (error) throw error;
  const out = {};
  for (const a of data || []) for (const t of a.assignment_targets || []) {
    const g = (out[t.student_id] = out[t.student_id] || { weekly: [], other: [] });
    if (a.auto && a.auto.week) g.weekly.push({ id: a.id, ...a.auto }); else if (!a.makeup) g.other.push(a.created_at);
  }
  return out;
}

export function weeklyDrafts(me) {
  const host = h('div');
  const week = draftWeek(dayKey());
  if (!week) return host;
  const isHead = !me.coach_id;
  let open = false, busy = false;

  async function load() {
    const [list, gave, cur, saved] = await Promise.all([academyStudents(), given(), loadCurriculum().catch(() => null), window.api.read(KEY, {})]);
    const st = saved.week === week ? saved : { week, skip: [], edits: {} };
    const mon = new Date(dueOf(week) - 7 * 864e5 + 1000).getTime();
    const pool = list.filter((s) => isHead || (s.coaches || []).includes(me.id));
    const drafts = [], none = [];
    let sent = 0;
    for (const s of pool) {
      const g = gave[s.id] || { weekly: [], other: [] };
      if (g.weekly.some((x) => x.week === week)) { sent++; continue; }
      if (st.skip.includes(s.id)) continue;
      const rep = reports.map[s.id] && reports.map[s.id].last;
      if (!rep) { none.push(s.display_name.split(' ')[0]); continue; }
      const d = st.edits[s.id] || makeDraft({ student: { id: s.id, name: s.display_name }, report: rep, week, today: dayKey(), given: g.weekly, cur, themeName });
      drafts.push({ ...d, name: s.display_name, label: s.label, has: g.other.some((t) => Date.parse(t) >= mon) });
    }
    return { st, drafts, none, sent, cur };
  }

  async function send(ds, onStep) {
    const gave = await given(); // another coach may have sent some meanwhile
    let ok = 0, again = 0;
    for (const d of ds) {
      if (((gave[d.sid] || {}).weekly || []).some((x) => x.week === week)) { again++; continue; }
      const cur = await loadCurriculum().catch(() => null);
      const pkg = await buildPackage({ title: weekTitle(week), note: d.note.trim(), due: dueOf(week),
        themeSets: d.sets.map((s) => ({ theme: s.theme, name: themeName(s.theme) + ' seçkisi', count: s.count, min: s.min, max: s.max })),
        endgames: cur ? d.endgames.map((id) => cur.byId.get(id)).filter(Boolean) : [] });
      if (!pkg.sets.length && !pkg.endgames.length) throw new Error(`${d.name}: ödevde içerik yok`);
      pkg.auto = { week, themes: d.sets.map((s) => s.theme) };
      await createAssignment(pkg, [d.sid], me);
      ok++; if (onStep) onStep(ok);
    }
    if (ok) toast(ok === 1 && ds.length === 1 ? `Ödev gönderildi: ${ds[0].name}` : `Haftalık ödev ${ok} öğrenciye gönderildi.`, 'ok');
    if (again) toast(`${again} öğrenciye bu haftanın ödevi zaten gitmiş, tekrar gönderilmedi.`);
  }

  function sendAll(drafts) {
    const chosen = new Set(drafts.filter((d) => !d.has).map((d) => d.sid));
    modal({ title: `${weekTitle(week)}: kime gitsin?`, wide: true, body: h('div',
      h('div.pick-list', drafts.map((d) => h('label.pick', h('input', { type: 'checkbox', checked: chosen.has(d.sid), onchange: (e) => { if (e.target.checked) chosen.add(d.sid); else chosen.delete(d.sid); } }),
        h('span', d.name), h('span.muted.small', ` · ${d.sets.map((s) => themeName(s.theme)).join(', ')}${d.has ? ' · bu hafta başka ödevi var' : ''}`)))),
      h('p.muted.small', 'Her öğrenciye kendi ödevi gider. Son gün Pazar. Gönderdikten sonra Antrenör → Ödevler\'den geri alabilirsin.')),
      actions: [{ label: 'Vazgeç' }, { label: 'Gönder', primary: true, onClick: () => {
        const ds = drafts.filter((d) => chosen.has(d.sid));
        if (!ds.length) { toast('En az bir öğrenci seç', 'error'); return false; }
        run(ds);
      } }] });
  }
  async function run(ds) {
    if (busy) return;
    busy = true;
    const step = (n) => { const el = host.querySelector('.wk-status'); if (el) el.textContent = `Gönderiliyor… ${n}/${ds.length}`; };
    await draw(); step(0);
    try { await send(ds, step); } catch (e) { toast('Gönderilemedi: ' + e.message, 'error'); }
    busy = false;
    await draw();
  }

  function edit(d, st, cur) {
    const w = { ...d, sets: d.sets.map((s) => ({ ...s })), endgames: d.endgames.slice() };
    const note = h('textarea.paste', { rows: 5, oninput: (e) => { w.note = e.target.value; } }, w.note);
    const rows = h('div.theme-rows'), eg = h('div.pick-list');
    const num = (v, lo, hi, step, on) => h('input', { type: 'number', min: lo, max: hi, step, value: v, onchange: (e) => { const x = Math.max(lo, Math.min(hi, Math.round(+e.target.value) || lo)); e.target.value = x; on(x); } });
    const drawSets = () => clear(rows).append(...w.sets.map((s, i) => h('div.wk-set',
      h('div.theme-row', h('select', { onchange: (e) => { w.sets[i] = { ...s, theme: e.target.value, ok: undefined, n: undefined }; drawSets(); } },
        THEME_GROUPS.slice(0, 3).map(([g, ts]) => h('optgroup', { label: g }, ts.map((x) => h('option', { value: x, selected: s.theme === x }, themeName(x)))))),
      num(s.count, 1, 40, 1, (x) => { s.count = x; }), h('span.muted', 'bulmaca,'), num(s.min, 600, 2700, 50, (x) => { s.min = x; }), h('span.muted', '–'), num(s.max, 600, 2900, 50, (x) => { s.max = x; }), h('span.muted', 'puan'),
      h('button.icon-btn', { title: 'Kaldır', onclick: () => { w.sets.splice(i, 1); drawSets(); } }, '✕')),
      s.n ? h('div.muted.small', `Neden: ${themeName(s.theme)} bulmacalarında ${s.n} denemede ${s.ok} doğru`) : null)));
    drawSets();
    if (cur) clear(eg).append(...d.endgames.map((id) => cur.byId.get(id)).filter(Boolean).map((l) => h('label.pick', h('input', { type: 'checkbox', checked: true, onchange: (e) => { w.endgames = e.target.checked ? [...w.endgames, l.id] : w.endgames.filter((x) => x !== l.id); } }), h('span', `♔ ${l.title}`))));
    const save = async () => { st.edits[d.sid] = { sid: w.sid, week, kind: w.kind, why: w.why, sets: w.sets, endgames: w.endgames, note: w.note }; await window.api.write(KEY, st); };
    const valid = () => { if (!w.sets.length && !w.endgames.length) { toast('Ödevde en az bir şey olmalı', 'error'); return false; } if (w.sets.some((s) => s.max <= s.min)) { toast('Puan aralığında ikinci sayı büyük olmalı', 'error'); return false; } return true; };
    modal({ title: `${d.name} · ${weekTitle(week)}`, wide: true, body: h('div.wk-edit',
      d.why.length ? h('div.muted.small', `Durum: ${d.why.join(' · ')}`) : null,
      h('div.form-l', 'Öğrenciye not'), note, h('div.form-l', 'Bulmacalar'), rows,
      h('button.btn.small', { onclick: () => { const b = w.sets[0] || { min: 1200, max: 1500 }; w.sets.push({ theme: 'fork', count: 8, min: b.min, max: b.max }); drawSets(); } }, '+ Tema ekle'),
      d.endgames.length ? [h('div.form-l', 'Oyunsonu'), eg] : null),
      actions: [
        { label: 'Bu hafta verme', onClick: () => { st.skip.push(d.sid); window.api.write(KEY, st).then(draw); } },
        { label: 'Kaydet', onClick: () => { if (!valid()) return false; save().then(draw); } },
        { label: 'Gönder', primary: true, onClick: () => { if (!valid()) return false; run([w]); } }] });
  }

  async function draw() {
    const { st, drafts, none, sent, cur } = await load();
    if (!drafts.length) {
      clear(host).append(sent ? h('div.panel.wk-panel.done', h('b', '📚 Haftalık ödevler tamam ✓'), h('span.muted.small', ` ${sent} öğrenciye gitti${none.length ? ` · henüz girmeyen: ${none.join(', ')}` : ''}`)) : null);
      return;
    }
    const normal = drafts.filter((d) => !d.has).length;
    clear(host).append(h('div.panel.wk-panel',
      h('div.panel-title', '📚 Haftalık ödev taslakları', h('span.muted.small', ` ${weekTitle(week).split(' · ')[1]}`)),
      h('div.wk-top', h('div', h('b', `${drafts.length} öğrencinin ödevi hazır`), h('div.muted.small', `Herkese kendi zorlandığı konulardan. Sen onaylamadan gitmez.${sent ? ` ${sent} öğrenciye gitti.` : ''}`)),
        busy ? h('b.wk-status', 'Gönderiliyor…') : h('div.row-btns',
          h('button.btn.small', { onclick: () => { open = !open; draw(); } }, open ? 'Gizle' : 'Gözden geçir'),
          h('button.btn.small.primary', { onclick: () => sendAll(drafts) }, normal === drafts.length ? 'Hepsini gönder' : 'Gönder…'))),
      open ? h('div.wk-list', drafts.map((d) => h('button.wk-row', { onclick: () => { if (!busy) edit(d, st, cur); } },
        h('div.wk-main', h('b', d.name), h('div.muted.small', [d.sets.map((s) => themeName(s.theme)).join(' + '), nPz(d) ? `${nPz(d)} bulmaca (${d.sets[0].min}–${d.sets[0].max})` : null, d.endgames.length ? `${d.endgames.length} oyunsonu` : null].filter(Boolean).join(' · ')),
          h('div.td-chips', d.kind === 'light' ? h('span.chip', 'hafif') : null, d.why.map((w) => h('span.chip.warn', w)), d.has ? h('span.chip', 'bu hafta başka ödevi var') : null, st.edits[d.sid] ? h('span.chip.ok', 'düzenlendi') : null)),
        h('span.td-go', 'Aç ▸')))) : null,
      none.length ? h('div.muted.small.wk-none', `Henüz siteye girmediği için taslağı yok: ${none.join(', ')}`) : null));
  }
  draw().catch((e) => console.warn('Haftalık ödev', e));
  return host;
}
