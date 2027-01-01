// Parents: a secret read-only page (#veli=<token>, no account) + the coach's "👪 Veli linkleri" dialog.
import { supa } from './supa.js';
import { h, clear, modal, toast } from '../../src/renderer/core/dom.js';
import { fenSvg } from '../../src/renderer/core/fensvg.js';
import logo from '../../src/renderer/assets/brand.png';
import { addDays } from './race-core.js';
import { tokenOf, weekOf, attendance, homeworkState, inviteText } from './parent-core.js';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const WD = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const WS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
const longDate = (k) => { const [y, m, d] = k.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${WD[new Date(y, m - 1, d).getDay()]}`; };
const ATT = { geldi: ['Katıldı ✓', 'ok'], gelmedi: ['Katılmadı', 'warn'], mazeretli: ['Mazeretli', ''] };

// ---------- the page ----------
export async function showParent(app, hash) {
  document.title = 'Veli sayfası · Köroğlu Satranç';
  const box = h('div.pv-page', h('div.empty', 'Yükleniyor…'));
  clear(app).append(h('div.pv-scroll', box));
  const say = (title, text, retry) => clear(box).append(h('div.pv-head', h('img', { src: logo, alt: '' }), h('div', h('h1', title))), h('div.panel', h('p', text), retry ? h('button.btn.primary', { onclick: () => location.reload() }, 'Yeniden dene') : null));
  const token = tokenOf(hash);
  const gone = () => say('Bu link geçerli değil', 'Link eksik kopyalanmış ya da yenilenmiş olabilir. Antrenörünüzden yeni linkinizi isteyin.');
  if (!token) return gone();
  const { data: v, error } = await supa.rpc('parent_view', { link: token }).then((r) => r, (e) => ({ error: e }));
  if (error) return say('Sayfa açılamadı', 'İnternet bağlantınızı kontrol edip yeniden deneyin.', true);
  if (!v) return gone();

  const att = attendance(v.lessons), cur = weekOf(v.days, v.today), prev = weekOf(v.days, v.today, 1);
  const sec = (k, ...x) => h('div.pv-sec', h('div.pv-k', k), h('div', ...x));
  const lesson = (l) => h('div.panel.pv-lesson',
    h('div.pv-lt', h('b', longDate(l.date)), h('span.muted', ` ${l.start} · ${l.name}`), h('span.spacer'), l.att && ATT[l.att] ? h('span.chip' + (ATT[l.att][1] ? '.' + ATT[l.att][1] : ''), ATT[l.att][0]) : null),
    !l.done ? (l.date >= addDays(v.today, -1) ? h('div.muted.small', 'Ders raporu birazdan eklenecek.') : null) : [
      l.topic ? sec('Konu', h('b', l.topic)) : null,
      l.note ? sec('Derste ne yaptık', h('span.pv-text', l.note)) : null,
      l.critical && l.critical.fen ? sec('Dersin kritik konumu', h('div.pv-crit', h('div', { html: fenSvg(l.critical.fen, 150, l.critical.fen.split(' ')[1] === 'b') }), h('div', l.critical.comment || null, h('div.muted.small', l.critical.fen.split(' ')[1] === 'b' ? 'Siyah oynar' : 'Beyaz oynar')))) : null,
      l.homework && l.homework.length ? sec('Ödev', l.homework.join(', ')) : null,
      l.next ? sec('Sonraki ders', h('span.pv-text', l.next)) : null,
      l.personal ? h('div.pv-sec.pv-personal', h('div.pv-k', 'Hocanın notu'), h('div.pv-text', l.personal)) : null]);
  clear(box).append(...[
    h('div.pv-head', h('img', { src: logo, alt: '' }), h('div', h('h1', v.name), h('div.muted', 'Köroğlu Satranç Akademi · Veli sayfası'))),
    h('div.panel', h('div.panel-title', 'Bu haftaki çalışması'),
      h('div.pv-big', h('b', `${cur.active} gün`), ' çalıştı', cur.solved ? [' · ', h('b', cur.solved), ' bulmaca'] : null),
      h('div.pv-days', cur.days.map((d, i) => h('span.pv-day' + (d.active ? '.on' : '') + (d.key === v.today ? '.now' : ''), { title: `${longDate(d.key)}: ${d.solved} bulmaca` }, h('small', WS[i]), d.active ? '✓' : d.future ? '' : '–'))),
      h('div.muted.small', `Geçen hafta: ${prev.active} gün${prev.solved ? `, ${prev.solved} bulmaca` : ''}. Önerimiz haftada 5 gün, günde yaklaşık 20 dakika.`)),
    v.homework.length ? h('div.panel', h('div.panel-title', 'Ödevler'), v.homework.map((x) => { const s = homeworkState(x, Date.now()); return h('div.pv-hw', h('div.pv-lt', h('b', x.title), h('span.spacer'), h('span.chip' + (s.cls ? '.' + s.cls : ''), s.text)),
      h('div.pv-bar', h('span', { style: { width: `${s.pct}%` } })), h('div.muted.small', [x.parts && x.parts.length ? x.parts.map((p) => `${p.done}/${p.total} ${p.label}`).join(' · ') : null, x.due ? `son gün ${longDate(dayOfMs(x.due))}` : null].filter(Boolean).join(' · '))); })) : null,
    h('h2.pv-h', 'Dersler', att.total ? h('span.muted.small', ` son 3 ayda ${att.total} dersin ${att.came} tanesine katıldı`) : null),
    ...(v.lessons.length ? v.lessons.map(lesson) : [h('div.panel.muted', 'Henüz kayıtlı ders yok. Dersten sonra burada görünecek.')]),
    v.schedule.length ? h('div.panel', h('div.panel-title', 'Ders saatleri'), v.schedule.map((x) => h('div.pv-sch', h('b', `${WD[x.wd % 7]} ${x.start}`), h('span.muted', ` · ${x.name} · ${x.dur} dk`)))) : '',
    h('p.muted.small.pv-foot', 'Bu sayfa yalnız size özeldir, lütfen linki başkasıyla paylaşmayın.')].filter(Boolean));
}
const dayOfMs = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------- coach ----------
const urlOf = (token) => location.origin + location.pathname + '#veli=' + token;
const ago = (iso) => { const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d <= 0 ? 'bugün' : d === 1 ? 'dün' : `${d} gün önce`; };

export async function parentLinksDialog(list) {
  const body = h('div.form-col', h('div.empty', 'Yükleniyor…'));
  modal({ title: '👪 Veli linkleri', wide: true, body, actions: [{ label: 'Kapat', primary: true }] });
  const draw = async () => {
    const { data, error } = await supa.from('parent_links').select('student_id, token, created_at, last_seen_at, views');
    if (error) { clear(body).append(h('div.empty', 'Alınamadı: ' + error.message)); return; }
    const by = Object.fromEntries((data || []).map((x) => [x.student_id, x]));
    const act = async (fn, msg) => { const { error: e } = await fn(); if (e) toast('Olmadı: ' + e.message, 'error'); else if (msg) toast(msg, 'ok'); await draw(); };
    const make = (s) => supa.from('parent_links').insert({ student_id: s.id });
    const close = (s) => supa.from('parent_links').delete().eq('student_id', s.id);
    const ask = (title, text, label, onYes) => modal({ title, body: h('p', text), actions: [{ label: 'Vazgeç' }, { label, primary: true, onClick: () => { onYes(); } }] });
    const row = (s) => {
      const l = by[s.id], first = s.display_name.split(' ')[0];
      if (!l) return h('div.lr-share-row', h('b', s.display_name), h('button.btn.small', { onclick: () => act(() => make(s), `${first} için veli linki oluşturuldu`) }, 'Link oluştur'));
      const text = inviteText(first, urlOf(l.token));
      return h('div.lr-share-row', h('span', h('b', s.display_name), h('div.muted.small', l.last_seen_at ? `Veli en son ${ago(l.last_seen_at)} baktı` : 'Henüz açılmadı')),
        h('span.row-btns', h('a.btn.small.primary', { href: 'https://wa.me/?text=' + encodeURIComponent(text), target: '_blank', rel: 'noopener' }, 'WhatsApp'),
          h('button.btn.small', { onclick: () => { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Mesaj kopyalandı', 'ok'), () => toast('Kopyalanamadı', 'error')); } }, 'Kopyala'),
          h('a.btn.small', { href: urlOf(l.token), target: '_blank', rel: 'noopener' }, 'Gör'),
          h('button.btn.small.ghost', { onclick: () => ask('Linki yenile', `${s.display_name} için yeni link verilir, eski link hemen çalışmaz olur. Yeni linki veliye yeniden göndermen gerekir.`, 'Yenile', () => act(async () => { const r = await close(s); return r.error ? r : make(s); }, 'Yeni link hazır, eskisi artık çalışmıyor')) }, 'Yenile'),
          h('button.btn.small.ghost', { onclick: () => ask('Linki kapat', `${s.display_name} için veli sayfası kapanır. İstediğinde yeni link oluşturabilirsin.`, 'Kapat', () => act(() => close(s), 'Veli linki kapatıldı')) }, 'Linki kapat')));
    };
    const missing = list.filter((s) => !by[s.id]);
    clear(body).append(...[h('p.muted.small', 'Veli, linke dokununca şifresiz olarak yalnız kendi çocuğunu görür: yoklama, bitirdiğin derslerin raporu (kişisel notun dahil), ödevler, haftalık çalışma ve ders saatleri. "Dersi bitir" deyince sayfa kendiliğinden güncellenir. Linki doğru veliye gönderdiğinden emin ol; yanlış kişiye giderse "Yenile".'),
      missing.length > 1 ? h('div', h('button.btn.small', { onclick: () => act(async () => { for (const s of missing) { const r = await make(s); if (r.error) return r; } return {}; }, 'Linkler hazır') }, `Hepsi için oluştur (${missing.length})`)) : null,
      h('div.lr-share', list.slice().sort((a, b) => a.display_name.localeCompare(b.display_name, 'tr')).map(row))].filter(Boolean));
  };
  await draw();
}
