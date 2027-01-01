// Çalıştırma: cd web/dist && python3 -m http.server 8765 &  ;  node web/test/web-e2e.mjs  (sahte Supabase ve sahte Lichess ile)
// End-to-end test of the web student system against the real Supabase project (temporary test accounts).
import { Chess as ChessJs } from 'chess.js';
import { chromium } from 'playwright';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createMock } from './mock-supa.mjs';
const MOCK = process.env.REAL ? null : createMock();
if (MOCK) MOCK.addUser('test.antrenor', 'testsifre123', { role: 'coach', display_name: 'Test Antrenör' });

const URL = process.env.URL || 'http://localhost:8765/';
const OUT = 'scratch/web-shots';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const LICHESS_LOG = [];
const errors = [];
async function newPage(viewport = { width: 1280, height: 820 }) {
  const ctx = await browser.newContext({ viewport });
  if (MOCK) await MOCK.attach(ctx);
  // element names as strict as older Safari (iPad, Safari 16): new Chrome accepts e.g. 'datalist#id', Safari 16 throws
  await ctx.addInitScript(() => {
    const orig = Document.prototype.createElement;
    Document.prototype.createElement = function (name, opts) {
      if (!/^[A-Za-z_:][\w.:-]*$/.test(name)) throw new DOMException('The string contains invalid characters.', 'InvalidCharacterError');
      return orig.call(this, name, opts);
    };
  });
  // fake endgame tablebase: whoever still has a queen/rook/pawn wins, else draw (enough to test the flow)
  await ctx.route('https://tablebase.lichess.ovh/**', (route) => {
    const fen = decodeURIComponent(new globalThis.URL(route.request().url()).searchParams.get('fen'));
    const cat = (f) => { const b = f.split(' ')[0], t = f.split(' ')[1]; const w = /[QRP]/.test(b), k = /[qrp]/.test(b); const r = w && !k ? 'w' : k && !w ? 'b' : null; return !r ? 'draw' : r === t ? 'win' : 'loss'; };
    const c = new ChessJs(fen);
    const order = { loss: 0, draw: 1, win: 2 };
    const moves = c.moves({ verbose: true }).map((m) => { const d = new ChessJs(fen); d.move(m); return { uci: m.from + m.to + (m.promotion || ''), san: m.san, category: d.isCheckmate() ? 'loss' : d.isStalemate() ? 'draw' : cat(d.fen()), dtm: 9 }; }).sort((a, b) => order[a.category] - order[b.category]);
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ category: cat(fen), dtm: 9, moves }) });
  });
  // fake Lichess (OAuth + public API) so the linking flow can be tested offline
  await ctx.route('https://lichess.org/**', (route) => {
    const u = new globalThis.URL(route.request().url());
    const j = (b) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (u.pathname === '/api/token') return route.request().method() === 'DELETE' ? route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }) : j({ access_token: 'lio_test', token_type: 'Bearer' });
    const nd = (objs) => route.fulfill({ status: 200, contentType: 'application/x-ndjson', headers: { 'access-control-allow-origin': '*' }, body: objs.map((o) => JSON.stringify(o)).join('\n') + '\n' });
    if (u.pathname === '/api/stream/event') return nd([{ type: 'challenge', challenge: { id: 'C1', challenger: { id: 'rakip1', name: 'Rakip1', rating: 1400 }, destUser: { id: 'koroglukid', name: 'KorogluKid' }, rated: false, timeControl: { type: 'clock', limit: 300, increment: 3 } } }]);
    if (u.pathname === '/api/account/playing') return j({ nowPlaying: [] });
    if (u.pathname === '/api/challenge/C1/accept') return j({ ok: true });
    if (u.pathname.startsWith('/api/challenge/')) { LICHESS_LOG.push(u.pathname + ' ' + route.request().postData()); return j({ id: 'C2', destUser: { name: u.pathname.split('/').pop() }, timeControl: { type: 'clock', limit: 600, increment: 0 } }); }
    if (u.pathname === '/api/board/game/stream/G1') return nd([{ type: 'gameFull', id: 'G1', white: { id: 'koroglukid', name: 'KorogluKid', rating: 1342 }, black: { id: 'rakip1', name: 'Rakip1', rating: 1400 }, initialFen: 'startpos',
      state: { type: 'gameState', moves: 'e2e4 e7e5', wtime: 300000, btime: 298000, winc: 3000, binc: 3000, status: 'started' } }]);
    if (u.pathname.startsWith('/api/board/game/G1/')) { LICHESS_LOG.push(u.pathname); return j({ ok: true }); }
    if (u.pathname === '/api/account' || u.pathname.startsWith('/api/user/')) return j({ username: 'KorogluKid', perfs: { blitz: { rating: 1342, games: 210, prov: false }, rapid: { rating: 1418, games: 64 }, puzzle: { rating: 1650, games: 900 } } });
    return route.fulfill({ status: 404, body: '' });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text() + ' ' + JSON.stringify(m.location())); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url()); });
  return page;
}
const shot = (page, n) => page.screenshot({ path: `${OUT}/${n}.png` });
async function sq(page, s, white) {
  const b = await page.locator('cg-board').boundingBox();
  const f = s.charCodeAt(0) - 97, r = +s[1] - 1, z = b.width / 8;
  await page.mouse.click(b.x + (white ? f : 7 - f) * z + z / 2, b.y + (white ? 7 - r : r) * z + z / 2);
}
async function play(page, uci, white) {
  await sq(page, uci.slice(0, 2), white); await page.waitForTimeout(120); await sq(page, uci.slice(2, 4), white);
  if (uci[4]) { await page.waitForTimeout(200); const opts = page.locator('.promo-btn'); if (await opts.count()) await opts.nth('qrbn'.indexOf(uci[4])).click(); }
}
const step = (s) => console.log('▸', s);
async function nav(page, text) {
  const item = page.locator(`.nav-item:has-text("${text}")`).first();
  if (await item.isVisible()) return item.click();
  await page.click('.nav-more'); await page.waitForTimeout(300);
  await page.click(`.more-item:has-text("${text}")`);
}

// ---------- coach login ----------
const c = await newPage();
await c.goto(URL); await c.waitForTimeout(2000);
await shot(c, '01-giris');
step('antrenör girişi');
await c.fill('input[placeholder="Kullanıcı adı"]', 'test.antrenor');
await c.fill('input[placeholder="Şifre"]', 'testsifre123');
await c.click('button:has-text("Giriş yap")');
await c.waitForSelector('.home', { timeout: 20000 }); await c.waitForTimeout(800);
await shot(c, '02-antrenor-ana');

step('öğrenci hesabı aç');
await c.click('.nav-item:has-text("Antrenör")'); await c.waitForTimeout(1200);
await c.click('.tab:has-text("Hesaplar")'); await c.waitForTimeout(1500);
await shot(c, '03-hesaplar-bos');
await c.click('button:has-text("Öğrenci hesabı aç")');
await c.fill('.modal input[placeholder="Öğrencinin adı soyadı"]', 'Test Öğrenci Şükrü');
await c.fill('.modal input[placeholder^="örn. Cumartesi"]', 'Cumartesi 10:00');
const studentUser = await c.inputValue('.modal input[placeholder="kullanıcı adı"]');
const studentPass = await c.locator('.modal .form-row input').nth(2).inputValue();
await c.click('.modal button:has-text("Hesabı aç")');
await c.waitForSelector('.cred', { timeout: 20000 });
await shot(c, '04-hesap-acildi');
console.log('  öğrenci', studentUser, studentPass);
await c.click('.modal button:has-text("Tamam")'); await c.waitForTimeout(1500);
await shot(c, '05-hesaplar');

step('motor + maia (antrenör tarayıcısı)');
const eng = await c.evaluate(async () => { const t = Date.now(); const r = await window.api.analyse({ fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4', depth: 12 }, 0); return { best: r.bestmove, ms: Date.now() - t, err: r.error }; });
console.log('  stockfish:', JSON.stringify(eng));
const maia = await c.evaluate(async () => {
  const w = new Worker('maia-worker.js', { type: 'module' });
  const call = (m, tr) => new Promise((ok, no) => { w.onmessage = (e) => e.data.ok ? ok(e.data) : no(new Error(e.data.error)); w.postMessage({ ...m, id: 1 }, tr || []); });
  await call({ type: 'tables', tables: await window.api.maiaTables() });
  const b = await window.api.maiaWeights(1500); const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  await call({ type: 'load', elo: 1500, buffer: buf }, [buf]);
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const r = await call({ type: 'policy', elo: 1500, history: [fen], legal: ['e2e4', 'd2d4', 'g1f3', 'c2c4', 'a2a3'] });
  w.terminate(); return r.policy[0].uci;
});
console.log('  maia:', maia);

step('video ekle');
await c.click('.nav-item:has-text("Videolar")'); await c.waitForTimeout(1500);
await c.click('button:has-text("+ Video ekle")');
await c.fill('.modal input[placeholder="https://youtu.be/…"]', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
await c.fill('.modal input[placeholder="Örn. Çatal nedir?"]', 'Test videosu: Çatal');
await c.fill('.modal input[placeholder^="Örn. Taktik"]', 'Taktik');
await c.click('.modal button:has-text("Kaydet")'); await c.waitForTimeout(2000);
await shot(c, '05b-videolar');

step('Tahmin Et: hazır koleksiyon + analiz');
await c.click('.nav-item:has-text("Hamleyi Tahmin Et")'); await c.waitForTimeout(1500);
await shot(c, '05c-gtm');
const colBtn = c.locator('button:has-text("Hazır koleksiyon")');
if (await colBtn.count()) { await colBtn.first().click(); await c.waitForTimeout(1500); await shot(c, '05d-koleksiyon');
  await c.click('.modal button:has-text("Ekle")'); await c.waitForTimeout(1500);
  if (await c.locator('.modal-back').count()) await c.click('.modal button:has-text("Kapat")').catch(() => {});
  await c.waitForTimeout(800); await shot(c, '05d2-gtm-liste'); }

step('Açılış: repertuvar içe aktar');
await c.click('.nav-item:has-text("Açılış")'); await c.waitForTimeout(1500);
await c.waitForTimeout(1000); await shot(c, '05e0-acilis-once');
const [fc] = await Promise.all([c.waitForEvent('filechooser', { timeout: 10000 }), c.click('button:has-text("Repertuvar İçe Aktar")')]);
await fc.setFiles('web/test/rep.pgn'); await c.waitForTimeout(1000);
await c.click('.modal button:has-text("İçe aktar")'); await c.waitForTimeout(1200);
await shot(c, '05e-acilis');

step('ödev ver');
await c.click('.nav-item:has-text("Antrenör")'); await c.waitForTimeout(1200);
await c.click('.tab:has-text("Ödev ver")'); await c.waitForTimeout(1500);
await c.fill('input.big-input[placeholder^="Örn. Hafta"]', 'Hafta 1 – Çatal');
await c.click('button:has-text("Tema seçkisi ekle")'); await c.waitForTimeout(300);
await c.waitForTimeout(1500);
const vchk = c.locator('.panel:has(.panel-title:has-text("Videolar")) input[type=checkbox]');
console.log('  ödevde video seçeneği:', await vchk.count());
const gchk = c.locator('.panel:has(.panel-title:has-text("Hamleyi Tahmin Et")) input[type=checkbox]');
console.log('  ödevde Tahmin Et oyunu:', await gchk.count()); if (await gchk.count()) await gchk.first().check();
const rchk = c.locator('.panel:has(.panel-title:has-text("Açılış repertuvarları")) input[type=checkbox]');
console.log('  ödevde repertuvar:', await rchk.count()); if (await rchk.count()) await rchk.first().check();
if (await vchk.count()) await vchk.first().check();
await shot(c, '06-odev-ver');
await c.click('button:has-text("Öğrencilere gönder")'); await c.waitForTimeout(3000);
await shot(c, '07-kime');
await c.click('.modal button:has-text("Hepsi")');
await c.click('.modal button:has-text("Gönder")'); await c.waitForTimeout(3000);

step('duyuru gönder');
await c.click('.tab:has-text("Duyurular")'); await c.waitForSelector('.panel-title:has-text("Yeni duyuru")'); await c.waitForTimeout(300);
await c.fill('textarea.paste', 'Bu cumartesi ders yok. Pazar 14:00\'te Lichess turnuvası var!');
await c.click('button.btn.primary:text-is("Duyur")'); await c.waitForTimeout(1500);
await shot(c, '07b-duyurular');
// a second student with a report, so the leaderboard has someone to compare with
const sid2 = MOCK.addUser('test.ayse', 'x123456', { role: 'student', display_name: 'Ayşe Yılmaz', coach_id: MOCK.db.profiles[0].id, group_name: 'Cumartesi 10:00', leaderboard_ok: true });
await c.click('.tab:has-text("Hesaplar")'); await c.waitForTimeout(1500);
await c.locator('table.accounts tbody tr:has-text("Şükrü") input[type=checkbox]').check(); await c.waitForTimeout(800);
console.log('  sıralama onayı:', MOCK.db.profiles.find((x) => x.username === studentUser).leaderboard_ok);
MOCK.db.reports.push({ student_id: sid2, report: { activity: { days: [{ key: '2026-11-25', puzzles: 12 }], streak: { current: 3 } }, ratings: { puzzles: { r: 1620, rd: 80 } } } });

// ---------- student ----------
step('başantrenör: ikinci antrenör + özel ders öğrencisi');
await c.click('.tab:has-text("Antrenörler")'); await c.waitForSelector('button:has-text("+ Antrenör hesabı aç")');
await c.click('button:has-text("+ Antrenör hesabı aç")');
await c.fill('.modal input[placeholder="Antrenörün adı soyadı"]', 'Ahmet Kaya');
await c.waitForTimeout(200);
const coach2User = await c.inputValue('.modal input[placeholder="kullanıcı adı"]');
console.log('  2. antrenör kullanıcı adı:', coach2User);
const coach2Pass = await c.locator('.modal .form-row input').nth(2).inputValue();
await c.click('.modal button:has-text("Hesabı aç")'); await c.waitForSelector('.cred'); await c.click('.modal button:has-text("Tamam")'); await c.waitForTimeout(1200);
await shot(c, '07c-antrenorler');
await c.click('.tab:has-text("Hesaplar")'); await c.waitForSelector('button:has-text("+ Öğrenci hesabı aç")');
await c.click('button:has-text("+ Öğrenci hesabı aç")');
await c.fill('.modal input[placeholder="Öğrencinin adı soyadı"]', 'Zeynep Demir');
await c.click('.modal .seg button:has-text("Özel ders")');
await c.click('.modal .coach-pick label:has-text("Ahmet Kaya") input');
await c.click('.modal button:has-text("Hesabı aç")'); await c.waitForSelector('.cred'); await c.click('.modal button:has-text("Tamam")'); await c.waitForTimeout(1500);
await shot(c, '07d-hesaplar-filtre');
await c.selectOption('.filter-sel', 'ozel'); await c.waitForTimeout(1200);
console.log('  özel ders filtresi:', await c.locator('table.accounts tbody tr').count(), 'öğrenci');
await c.selectOption('.filter-sel', 'all'); await c.waitForTimeout(800);
const c2 = await newPage();
await c2.goto(URL); await c2.waitForSelector('.login-card'); await c2.waitForTimeout(1500);
await c2.fill('input[placeholder="Kullanıcı adı"]', coach2User); await c2.fill('input[placeholder="Şifre"]', coach2Pass);
await c2.click('button:has-text("Giriş yap")');
await c2.waitForSelector('.home', { timeout: 20000 });
await c2.click('.nav-item:has-text("Antrenör")'); await c2.waitForTimeout(800);
await c2.click('.tab:has-text("Hesaplar")'); await c2.waitForTimeout(1500);
console.log('  2. antrenör: öğrenci sayısı', await c2.locator('table.accounts tbody tr').count(), '· Antrenörler sekmesi', await c2.locator('.tab:has-text("Antrenörler")').count());
await c2.selectOption('.filter-sel', 'mine'); await c2.waitForTimeout(1000);
console.log('  2. antrenör "benim öğrencilerim":', await c2.locator('table.accounts tbody tr').count());
await shot(c2, '07e-ikinci-antrenor');

step('ders programı: grup ekle, yoklama, tek seferlik ders');
await c.click('.nav-item:has-text("Program")'); await c.waitForTimeout(2000);
await shot(c, '07f-program-bos');
await c.click('button:has-text("+ İlk grubu ekle")'); await c.waitForTimeout(500);
await c.fill('.modal input[placeholder^="Örn. Cumartesi"]', 'Cumartesi 10:00');
await c.fill('.modal input[placeholder^="Zoom / Meet bağlantısını"]', 'https://zoom.us/j/1234567890');
await c.click('.modal label.pick:has-text("Şükrü") input'); await c.click('.modal label.pick:has-text("Ayşe") input');
await c.click('.modal button:has-text("Kaydet")'); await c.waitForTimeout(2000);
console.log('  programdaki ders kartı:', await c.locator('.lesson').count(), '· Şükrü grubu:', MOCK.db.profiles.find((x) => x.username === studentUser).group_name);
await c.click('.lesson'); await c.waitForTimeout(500);
await c.click('.modal button:has-text("Hepsi geldi")');
await c.fill('.modal textarea.paste', 'Çatal: 1. bölüm. Ödev: 10 bulmaca.');
await shot(c, '07g-yoklama');
await c.click('.modal button:has-text("Kaydet")'); await c.waitForTimeout(1500);
console.log('  yoklama kaydı:', MOCK.db.attendance.length, '· oturum:', MOCK.db.sessions.length);
await c.click('button:has-text("+ Tek seferlik ders")'); await c.waitForTimeout(400);
await c.fill('.modal input[placeholder^="Örn. Telafi"]', 'Özel ders – Zeynep');
await c.click('.modal label.pick:has-text("Zeynep") input');
await c.click('.modal button:has-text("Ekle")'); await c.waitForTimeout(1500);
console.log('  tek seferlik ders sonrası kart:', await c.locator('.lesson').count());
await shot(c, '07h-program');

step('ders kartından ödev ver');
await c.locator('.lesson:not(.tek)').first().click(); await c.waitForTimeout(1500);
await c.click('.modal button:has-text("Bu dersten ödev ver")'); await c.waitForTimeout(2000);
console.log('  ders bağlantı bandı:', await c.locator('.lesson-banner').count());
await c.fill('input.big-input[placeholder^="Örn. Hafta"]', 'Ders ödevi – Çatal');
await c.click('button:has-text("Tema seçkisi ekle")'); await c.waitForTimeout(1200);
await c.click('button:has-text("Öğrencilere gönder")'); await c.waitForTimeout(2500);
console.log('  ders öğrencileri önceden seçili:', await c.locator('.modal .pick input:checked').count());
await c.click('.modal button:has-text("Gönder")'); await c.waitForTimeout(2500);
const lessonAsg = MOCK.db.assignments.find((a) => a.title === 'Ders ödevi – Çatal');
console.log('  ödev derse bağlandı:', JSON.stringify(lessonAsg && lessonAsg.package.lesson), '· programa döndü:', await c.locator('.week-grid').count());
step('dersi bitir: ders sonu raporu + telafi');
await c.locator('.lesson:not(.tek)').first().click(); await c.waitForTimeout(1500);
await c.locator('.modal .att-row').filter({ hasText: 'Şükrü' }).locator('.att-btn.gelmedi').click();
await c.click('.modal button:has-text("Dersi bitir")'); await c.waitForTimeout(2500);
await c.fill('.lr-form input.big-input >> nth=0', 'Kritik Kare');
await c.click('button:has-text("+ Kritik konum ekle")'); await c.waitForTimeout(800);
await c.fill('.lr-editor .fen-input', '8/8/8/4k3/8/4K3/4P3/8 w - - 0 1'); await c.press('.lr-editor .fen-input', 'Enter'); await c.waitForTimeout(300);
await c.fill('.lr-crit-edit input.big-input', 'Beyaz oynar: kritik kareyi kim alır?');
await c.click('button:has-text("Konumu kullan")'); await c.waitForTimeout(300);
await c.click('.lr-notes summary');
await c.locator('.lr-note-row').filter({ hasText: 'Şükrü' }).locator('textarea').fill('Aday hamleleri iyi buluyor, ara hamleleri kontrol etmeli.');
await c.selectOption('.lr-makeup select >> nth=0', 'fork');
await shot(c, '07i-dersi-bitir');
await c.click('.modal button:has-text("Kaydet ve paylaş")'); await c.waitForTimeout(3000);
console.log('  paylaşım metni:', (await c.locator('.lr-text').textContent().catch(() => 'yok')).split('\n').slice(0, 4).join(' | '));
console.log('  öğrenci satırları:', await c.locator('.lr-share-row').count());
const sess = MOCK.db.sessions.find((x) => x.topic === 'Kritik Kare');
console.log('  kayıt:', !!sess, sess && sess.critical && sess.critical.fen, '· kişisel not:', MOCK.db.session_notes.length, '· telafi ödevi:', MOCK.db.assignments.filter((a) => a.package.makeup).map((a) => a.title + ' → ' + MOCK.db.assignment_targets.filter((t) => t.assignment_id === a.id).length + ' öğr.').join(', '));
await shot(c, '07j-rapor-paylas');
await c.click('.modal button:has-text("Tamam")'); await c.waitForTimeout(800);


step('öğrenci girişi');
const s = await newPage({ width: 390, height: 844 });
await s.goto(URL); await s.waitForTimeout(2500);
await shot(s, '08-giris-telefon');
await s.fill('input[placeholder="Kullanıcı adı"]', studentUser);
await s.fill('input[placeholder="Şifre"]', 'yanlis-sifre');
await s.click('button:has-text("Giriş yap")'); await s.waitForTimeout(2500);
console.log('  yanlış şifre:', await s.textContent('.login-err'));
await s.fill('input[placeholder="Şifre"]', studentPass);
await s.click('button:has-text("Giriş yap")');
await s.waitForSelector('.home', { timeout: 20000 }); await s.waitForTimeout(2500);
await shot(s, '09-ogrenci-ana-telefon');
console.log('  sonraki ders kartı:', await s.locator('.next-lesson').count(), '· derse katıl:', await s.locator('.next-lesson a.join-btn').getAttribute('href').catch(() => 'yok'));
console.log('  rapor kartı:', await s.locator('.report-card').textContent().catch(() => 'yok'));
await s.click('.report-card'); await s.waitForTimeout(1500);
console.log('  rapor:', (await s.locator('.modal .lr-card').textContent().catch(() => 'yok')).replace(/\s+/g, ' ').slice(0, 300));
await shot(s, '09b-ders-raporu');
await s.click('.modal .lr-crit button:has-text("Tahtada aç")'); await s.waitForTimeout(1200);
console.log('  kritik konum tahtada:', await s.locator('.crit-board cg-board').count());
await shot(s, '09c-kritik-konum');
await s.locator('.modal button:has-text("Kapat")').last().click(); await s.waitForTimeout(300);
await s.locator('.modal button:has-text("Kapat")').last().click(); await s.waitForTimeout(300);
console.log('  okundu kaydı:', MOCK.db.session_reads.length, '· kart kalktı:', await s.locator('.report-card').count() === 0);
console.log('  devam et kartı:', await s.locator('.continue-card').textContent().catch(() => 'yok'));
console.log('  ödev görünüyor:', await s.locator('.asg-title').count(), '· duyuru:', await s.locator('.ann-panel .ann-row').count(), '· sıralama:', await s.locator('.lb-panel').count(), '· kurulum kartı:', await s.locator('.install-card').count());

await nav(s, 'Program'); await s.waitForTimeout(1500);
console.log('  öğrencinin programı:', await s.locator('.next-row').count(), 'ders');
await shot(s, '09a-program-telefon');
await nav(s, 'Ana Sayfa'); await s.waitForTimeout(1000);
step('video izle (telefon)');
await s.click('.asg-part:has-text("video")'); await s.waitForTimeout(3000);
await shot(s, '09b-video-telefon');
const izledim = s.locator('button:has-text("İzledim")');
if (await izledim.count()) { await izledim.click(); await s.waitForTimeout(800); }
await nav(s, 'Ana Sayfa'); await s.waitForTimeout(1500);
await shot(s, '09c-ana-sonra');

step('Tahmin Et (telefon)');
await nav(s, 'Tahmin'); await s.waitForTimeout(1500);
await shot(s, '09e-gtm-liste-telefon');
const firstGame = s.locator('table.gtm-games tbody button:has-text("Oyna")').first();
if (await firstGame.count()) { await firstGame.click(); await s.waitForTimeout(2500); if (await s.locator('.modal').count()) { await shot(s, '09f0-gtm-modal'); await s.locator('.modal .btn.primary').first().click(); await s.waitForTimeout(4000); } await shot(s, '09f-gtm-oyun-telefon'); }

step('Açılış Tekrarı (telefon)');
await nav(s, 'Açılış'); await s.waitForTimeout(1500);
await shot(s, '09g-acilis-telefon');

step('Lichess bağla (sahte Lichess ile)');
await s.evaluate(() => sessionStorage.setItem('lichess-oauth', JSON.stringify({ verifier: 'v'.repeat(60), state: 'S1' })));
await s.goto(URL + '?code=abc&state=S1'); await s.waitForSelector('.home', { timeout: 20000 }); await s.waitForTimeout(2500);
console.log('  url temizlendi:', !s.url().includes('code='));
await nav(s, 'Ayarlar'); await s.waitForTimeout(1000);
console.log('  ayarlarda:', await s.locator('.set-row:has-text("Lichess") b').textContent().catch(() => 'yok'));
await shot(s, '09h-ayarlar-lichess');

step("Lichess'te Oyna (sahte Lichess)");
MOCK.db.lichess_accounts.push({ user_id: MOCK.db.profiles[0].id, coach_id: MOCK.db.profiles[0].id, display_name: 'Test Antrenör', username: 'HocaBekir' });
await s.evaluate(() => localStorage.setItem('koroglu-lichess-oyun', JSON.stringify({ token: 't', username: 'KorogluKid', id: 'koroglukid', expires: Date.now() + 86400e3 })));
await nav(s, 'Lichess'); await s.waitForTimeout(2500);
await shot(s, '09i-lichess-lobi-telefon');
console.log('  gelen davet:', await s.locator('.challenge-panel .challenge-row').count(), '· arkadaş listesi:', await s.locator('.friend-list .challenge-row').count());
await s.click('.friend-list button:has-text("Davet et")'); await s.waitForTimeout(800);
await s.click('.challenge-panel button:has-text("Kabul et")'); await s.waitForTimeout(500);
await s.evaluate(() => window.goTo('lichess:G1')); await s.waitForTimeout(1000);
await play(s, 'g1f3', true); await s.waitForTimeout(500);
await shot(s, '09j-lichess-oyun-telefon');
await nav(s, 'Bulmaca').catch(() => {}); await s.waitForTimeout(800);
console.log('  maç sırasında başka bölüme geçiş engellendi:', await s.locator('.lp-status').count() > 0);
console.log('  motor kapalı:', JSON.stringify(await s.evaluate(() => window.api.analyse({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depth: 5 }))));
console.log('  Lichess istekleri:', LICHESS_LOG.join(' | '));
await s.click('.lp-layout button:has-text("Teslim ol")'); await s.waitForTimeout(400);
await s.click('.modal button:has-text("Teslim ol")'); await s.waitForTimeout(400);
console.log('  Lichess istekleri (son):', LICHESS_LOG.slice(-1).join(''));
await s.click('.lp-leave'); await s.waitForTimeout(800);

step('motora karşı oyun (telefon)');
await nav(s, 'Oyna').catch(() => {}); await s.waitForTimeout(1500);
await shot(s, '09d0-oyna-liste');
const startBtn = s.locator('button:has-text("Oyunu başlat"), button:has-text("Başla")').first();
if (await startBtn.count()) { await startBtn.click(); await s.waitForTimeout(3000); }
await shot(s, '09d-oyna-telefon');

step('bulmaca antrenman (telefon)');
await nav(s, 'Bulmacalar'); await s.waitForSelector('cg-board', { timeout: 30000 }); await s.waitForTimeout(1500);
await shot(s, '10-bulmaca-telefon');

step('Rush (masaüstü boyutu)');
await s.setViewportSize({ width: 1280, height: 820 });
await s.click('.tab:has-text("Rush")'); await s.waitForTimeout(800);
await shot(s, '11-rush-baslangic');
await s.click('.storm-go'); await s.waitForTimeout(1500);
for (let n = 0; n < 10; n++) {
  const st = await s.evaluate(() => window.__storm || null);
  if (st && st.moves[st.step]) await play(s, st.moves[st.step], st.color === 'w');
  await s.waitForTimeout(700);
}
console.log('  rush skor', await s.textContent('.storm-score'));
await shot(s, '12-rush-oynarken');
await s.click('.storm-side button:has-text("Bitir")'); await s.waitForTimeout(1500);
await shot(s, '13-rush-son');

step('Sıralama (Rush 3 dk, akademi)');
await nav(s, 'Sıralama'); await s.waitForTimeout(1500);
console.log('  genel puan (varsayılan):', await s.locator('.lb-kind').inputValue(), '·', (await s.locator('.lb-panel').textContent()).replace(/\s+/g, ' ').slice(0, 120));
await shot(s, '13a-genel-puan');
await s.click('button:has-text("Puanlar nasıl hesaplanır?")'); await s.waitForTimeout(400);
console.log('  puan tablosu satırı:', await s.locator('.modal table tr').count()); await shot(s, '13a2-puan-tablosu');
await s.click('.modal button:has-text("Tamam")'); await s.waitForTimeout(300);
await s.selectOption('.lb-kind', 'rush3'); await s.waitForTimeout(400);
await s.click('.lb-controls button:has-text("Akademi geneli")'); await s.waitForTimeout(1200);
console.log('  skor kaydı:', MOCK.db.scores.length, '· sıralama satırı:', await s.locator('table.lb tr').count());
await shot(s, '13b-siralama');
await nav(s, 'Bulmaca'); await s.waitForTimeout(1500);

step('Streak');
await s.click('.tab:has-text("Streak")'); await s.waitForTimeout(800);
await s.click('.storm-go'); await s.waitForTimeout(1500);
for (let n = 0; n < 4; n++) {
  const st = await s.evaluate(() => window.__storm || null);
  if (st && st.moves[st.step]) await play(s, st.moves[st.step], st.color === 'w');
  await s.waitForTimeout(700);
}
await s.click('.storm-side button:has-text("Atla")'); await s.waitForTimeout(800);
await shot(s, '14-streak');
await s.click('.storm-side button:has-text("Bitir")'); await s.waitForTimeout(1500);

step('Bulmacalar → Rekortmenler (en yüksek skorlar; Sıralama\'dan ayrı)');
MOCK.db.scores.push({ student_id: sid2, kind: 'storm3', score: 27 }, { student_id: sid2, kind: 'rush3', score: 99 }, { student_id: sid2, kind: 'streak', score: 14 });
await s.click('.tab:has-text("Rekortmenler")'); await s.waitForTimeout(2000);
console.log('  bölüm:', await s.locator('.rec-h').allTextContents(), '· kart:', await s.locator('.rec-card').count(), '· podyum satırı:', await s.locator('.rec-row').count());
console.log('  Bulmaca puanı kartı:', (await s.locator('.rec-card:has-text("Bulmaca puanı")').textContent()).replace(/\s+/g, ' '));
console.log('  Storm kartı:', (await s.locator('.rec-card').first().textContent()).replace(/\s+/g, ' '));
await shot(s, '14b-rekortmenler');
await s.click('.rec-card:has-text("Rush") button:has-text("Hayatta kal")'); await s.waitForTimeout(1000);
console.log('  Rush · Hayatta kal:', (await s.locator('.rec-card:has-text("Rush")').first().textContent()).replace(/\s+/g, ' '));

step('ödev setini çöz (Devam et kartından)');
await nav(s, 'Ana Sayfa'); await s.waitForTimeout(2000);
console.log('  devam et kartı şimdi:', await s.locator('.continue-card').textContent().catch(() => 'yok'));
await s.click('.asg:has-text("Ders ödevi") .asg-part:has-text("bulmaca")'); await s.waitForTimeout(2000);
console.log('  doğrudan ödev setinde:', await s.locator('.pz-bar button:has-text("Ödevlere dön")').count(), '·', await s.locator('.pz-bar').first().textContent());
await s.click('button:has-text("Çözümü göster")'); await s.waitForTimeout(2500);
await s.click('.controls button.btn.primary'); await s.waitForTimeout(1500);
await shot(s, '16-set-bulmaca');
await nav(s, 'Ana Sayfa'); await s.waitForTimeout(2000);
console.log('  devam et kartı sonra:', await s.locator('.continue-card').textContent().catch(() => 'yok'));
await shot(s, '16b-devam-et');
await nav(s, 'Bulmaca'); await s.waitForTimeout(800);
await s.click('.tab:has-text("Setlerim")'); await s.waitForTimeout(800);
await shot(s, '15-setlerim');

step('raporu gönder (çıkış)');
await nav(s, 'Ayarlar'); await s.waitForTimeout(800);
await shot(s, '17-ayarlar');
await s.click('button:has-text("Çıkış yap")'); await s.waitForTimeout(4000);

step('antrenör ilerlemeyi görür');
await c.click('.nav-item:has-text("Antrenör")'); await c.waitForTimeout(1200);
await c.click('.tab:has-text("Öğrencilerim")'); await c.waitForTimeout(500);
await c.click('button:has-text("Yenile")'); await c.waitForTimeout(2500);
await shot(c, '18-ogrencilerim');
const rows = await c.locator('table.students tbody tr').count();
console.log('  öğrenci satırı:', rows);
if (rows) { await c.click('table.students tbody tr'); await c.waitForTimeout(1500); await shot(c, '19-ogrenci-detay');
  console.log('  lichess paneli:', await c.locator('.lichess-panel').count()); }

step('antrenör: ödev takibi, sıralama, ödevi geri al');
await c.click('.tab:has-text("Ödevler")'); await c.waitForTimeout(2000);
await c.locator('.asg-card button:has-text("Öğrenciler")').first().click(); await c.waitForTimeout(400);
console.log('  ödev satırı:', (await c.locator('.asg-students tr').first().textContent()).replace(/\s+/g, ' '));
await shot(c, '20-odevler');
step('sonraki dersin kartında önceki ödevin özeti');
const lessonCls = MOCK.db.classes[0];
const lsn = MOCK.db.sessions.find((x) => x.class_id === lessonCls.id);
lessonAsg.package.lesson.date = '2026-01-01';
await c.click('.nav-item:has-text("Program")'); await c.waitForTimeout(1500);
await c.locator('.lesson:not(.tek)').first().click(); await c.waitForTimeout(2500);
console.log('  özet:', (await c.locator('.hw-summary').textContent().catch(() => 'yok')).replace(/\s+/g, ' '));
await shot(c, '20b-ders-ozeti');
const openBtn = c.locator('.hw-miss-row button:has-text("Tahtada aç")');
if (await openBtn.count()) { await openBtn.first().click(); await c.waitForTimeout(1500); console.log('  tahtada açıldı:', await c.locator('.hw-board cg-board').count()); await shot(c, '20c-tahtada'); await c.locator('.modal button:has-text("Kapat")').last().click(); }
await c.locator('.modal button:has-text("Vazgeç")').click().catch(() => {});
step('hata kaydı');
await c.evaluate(() => setTimeout(() => { throw new Error('Deneme hatası (test)'); }, 0)); await c.waitForTimeout(1500);
await nav(c, 'Ayarlar'); await c.waitForTimeout(1500);
console.log('  ayarlarda hata kaydı:', (await c.locator('.err-table').textContent().catch(() => 'yok')).replace(/\s+/g, ' '));
await shot(c, '20d-hata-kaydi');
console.log('  hata kaydı:', MOCK.db.client_errors.length, MOCK.db.client_errors[0] && MOCK.db.client_errors[0].message);
await c.click('.nav-item:has-text("Antrenör")'); await c.waitForTimeout(800);
await c.click('.tab:has-text("Sıralama")'); await c.waitForTimeout(1500);
await shot(c, '21-siralama');
await c.click('.tab:has-text("Ödevler")'); await c.waitForTimeout(1500);
await c.locator('.asg-card button:has-text("Geri al")').first().click(); await c.click('.modal button:has-text("Ödevi geri al")'); await c.waitForTimeout(1500);
console.log('  kalan ödev kartı:', await c.locator('.asg-card').count());
step('öğrenci tekrar girer: ödev kalkmış olmalı');
await s.fill('input[placeholder="Kullanıcı adı"]', studentUser); await s.fill('input[placeholder="Şifre"]', studentPass);
await s.click('button:has-text("Giriş yap")'); await s.waitForSelector('.home', { timeout: 20000 }); await s.waitForTimeout(2500);
console.log('  öğrencide kalan ödev:', await s.locator('.asg-title').count());
await shot(s, '22-ogrenci-odev-kalkti');

step('tablet görünümleri (iPad dikey/yatay, Android tablet)');
for (const [name, vp] of [['ipad-dikey', { width: 820, height: 1180 }], ['ipad-yatay', { width: 1180, height: 820 }], ['android-tablet', { width: 800, height: 1280 }]]) {
  const t = await newPage(vp);
  await t.goto(URL); await t.waitForTimeout(1500);
  await t.fill('input[placeholder="Kullanıcı adı"]', studentUser); await t.fill('input[placeholder="Şifre"]', studentPass);
  await t.click('button:has-text("Giriş yap")'); await t.waitForSelector('.home', { timeout: 20000 }); await t.waitForTimeout(2000);
  const over = async () => t.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await shot(t, `30-${name}-ana`);
  const o1 = await over();
  await nav(t, 'Bulmaca'); await t.waitForTimeout(2500);
  await shot(t, `31-${name}-bulmaca`);
  const bb = await t.locator('cg-board').first().boundingBox().catch(() => null);
  const o2 = await over();
  await nav(t, 'Program'); await t.waitForTimeout(2000);
  await shot(t, `32-${name}-program`);
  console.log(`  ${name}: yatay taşma ana=${o1} bulmaca=${o2} program=${await over()} · tahta ${bb ? Math.round(bb.width) + 'px' : 'yok'}`);
  await t.context().close();
}
const tc = await newPage({ width: 820, height: 1180 });
await tc.goto(URL); await tc.waitForTimeout(1500);
await tc.fill('input[placeholder="Kullanıcı adı"]', 'test.antrenor'); await tc.fill('input[placeholder="Şifre"]', 'testsifre123');
await tc.click('button:has-text("Giriş yap")'); await tc.waitForSelector('.home', { timeout: 20000 }); await tc.waitForTimeout(2000);
await nav(tc, 'Program'); await tc.waitForTimeout(2000); await shot(tc, '33-ipad-antrenor-program');
await tc.locator('.lesson:not(.tek)').first().click(); await tc.waitForTimeout(2000); await shot(tc, '34-ipad-ders-karti');
await tc.locator('.modal button:has-text("Vazgeç")').click().catch(() => {});
await nav(tc, 'Antrenör'); await tc.waitForTimeout(2000); await shot(tc, '35-ipad-antrenor');
console.log('  ipad antrenör taşma:', await tc.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));

step('çalışma raporu');
await nav(c, 'Antrenör'); await c.waitForTimeout(1500);
await c.click('.tab:has-text("Çalışmalar")'); await c.waitForTimeout(3000);
console.log('  satır:', await c.locator('.study-table tbody tr').count(), '·', (await c.locator('.study-table tbody tr').first().textContent()).replace(/\s+/g, ' '));
console.log('  toplam:', (await c.locator('.study-table tfoot tr').first().textContent()).replace(/\s+/g, ' '));
await shot(c, '37-calisma-raporu');
await c.selectOption('.study-bar select >> nth=0', 'd30'); await c.waitForTimeout(1500);
await c.click('.study-bar .seg button:has-text("Grup grup")'); await c.waitForTimeout(500);
console.log('  grup görünümü:', (await c.locator('.study-table tbody').textContent()).replace(/\s+/g, ' ').slice(0, 200));
await shot(c, '38-calisma-raporu-grup');
const dl = c.waitForEvent('download'); await c.click('.study-bar button:has-text("Excel")'); console.log('  csv:', (await dl).suggestedFilename());

step('oyunsonu');
const e = await newPage();
await e.goto(URL); await e.waitForTimeout(1500);
await e.fill('input[placeholder="Kullanıcı adı"]', studentUser); await e.fill('input[placeholder="Şifre"]', studentPass);
await e.click('button:has-text("Giriş yap")'); await e.waitForSelector('.home', { timeout: 20000 }); await e.waitForTimeout(1500);
await nav(e, 'Oyunsonu'); await e.waitForTimeout(1500);
console.log('  bölümler:', await e.locator('.eg-tile').count(), '· teorik/pratik başlıkları:', (await e.locator('.eg-sec').allTextContents()).join(' | ').slice(0, 120));
await shot(e, '40-oyunsonu');
await e.click('.eg-tile:has-text("Temel matlar")'); await e.waitForTimeout(1000);
console.log('  temel mat dersleri:', await e.locator('.eg-card').count());
await shot(e, '40b-oyunsonu-bolum');
await e.locator('.eg-card').first().click(); await e.waitForTimeout(2500);
await shot(e, '41-oyunsonu-ders');
console.log('  ders:', await e.locator('.egp-title').textContent(), '·', await e.locator('.egp-status').textContent());
await e.click('button:has-text("İpucu")'); await e.waitForTimeout(1500);
console.log('  ipucu:', await e.locator('.egp-status').textContent());
await e.click('.egp-back'); await e.waitForTimeout(800);
console.log('  ilerleme:', (await e.locator('.eg-hero').textContent().catch(() => 'yok')).replace(/\s+/g, ' ').slice(0, 120));
await e.click('.tab:has-text("Bulmacalar")'); await e.waitForTimeout(500);
await e.click('.eg-tile:has-text("Kale oyunsonu")'); await e.waitForTimeout(4000);
console.log('  kale oyunsonu bulmacası:', await e.locator('.pz-bar select').first().inputValue().catch(() => 'yok'));
step('bekleyen işlem: çözüm oynarken İpucu, rakip düşünürken Geri al, terfi penceresi açıkken Geri al');
{
  const before = errors.length;
  const k = await newPage();
  await k.goto(URL); await k.waitForTimeout(1500);
  await k.fill('input[placeholder="Kullanıcı adı"]', studentUser); await k.fill('input[placeholder="Şifre"]', studentPass);
  await k.click('button:has-text("Giriş yap")'); await k.waitForSelector('.home', { timeout: 20000 });
  await nav(k, 'Bulmacalar'); await k.waitForSelector('.pz-host button:has-text("Çözümü göster")', { timeout: 60000 }); await k.waitForTimeout(1200);
  await k.evaluate(() => { // press "İpucu" all the way through the solution, as an impatient student does
    const btn = (t) => [...document.querySelectorAll('.pz-host button')].find((b) => b.textContent === t);
    btn('Çözümü göster').click();
    const iv = setInterval(() => { const b = btn('İpucu'); if (b) b.click(); else clearInterval(iv); }, 60);
  });
  await k.waitForSelector('.pz-host button:has-text("Tekrar dene")', { timeout: 30000 });
  console.log('  çözüm bitti:', await k.locator('.pz-title').textContent());
  // slow opponent: replies come 1.5 s later
  await k.route('https://tablebase.lichess.ovh/**', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.fallback(); });
  await nav(k, 'Oyunsonu'); await k.click('.eg-tile:has-text("Fil oyunsonları") >> nth=0'); await k.click('#egc-eg-v275');
  await k.waitForSelector('.egp-status:has-text("Sıra sende")', { timeout: 15000 });
  const moves = () => k.locator('.egp-moves .mv').count();
  const status = () => k.locator('.egp-status').textContent();
  const need = (ok, what) => { if (!ok) errors.push('BEKLEYEN İŞLEM: ' + what); };
  await play(k, 'e4d3', true); await k.waitForTimeout(300);
  await k.click('.egp-act:has-text("Geri al")'); await k.waitForTimeout(2800);
  console.log('  geri aldıktan sonra:', await status(), '· hamle:', await moves()); need(await moves() === 0, 'eski cevap geri alınan konuma oynandı');
  await play(k, 'e4c2', true); await k.waitForTimeout(300);
  await k.click('.egp-act:has-text("Geri al")'); await k.waitForTimeout(200);
  await play(k, 'e4b1', true); await k.waitForTimeout(3500);
  console.log('  geri al + başka hamle:', await status(), '· hamle:', await moves()); need(await moves() === 2, 'yeni hamleye tek cevap gelmeli');
  await sq(k, 'f7', true); await k.waitForTimeout(120); await sq(k, 'f8', true); await k.waitForSelector('.promo-btn');
  await k.click('.egp-act:has-text("Geri al")'); await k.waitForTimeout(300);
  if (await k.locator('.promo-btn').count()) await k.locator('.promo-btn').first().click();
  await k.waitForTimeout(2500);
  console.log('  terfi penceresinde geri al:', await status(), '· hamle:', await moves()); need(await moves() === 0, 'geri alınan konuma terfi oynandı');
  await play(k, 'e4d3', true); await k.waitForTimeout(3000);
  console.log('  sonra normal hamle:', await status(), '· hamle:', await moves()); need(await moves() === 2, 'oyun devam etmeli');
  console.log('  yeni hata:', errors.slice(before).join(' | ') || 'yok');
  await k.context().close();
}
step('bulmaca yüklenemezse (bağlantı yok → Tekrar dene)');
{
  const f = await newPage();
  await f.route('**/data/puzzles.json', (r) => r.abort());
  await f.goto(URL); await f.waitForTimeout(1500);
  await f.fill('input[placeholder="Kullanıcı adı"]', studentUser); await f.fill('input[placeholder="Şifre"]', studentPass);
  await f.click('button:has-text("Giriş yap")'); await f.waitForSelector('.home', { timeout: 20000 });
  await nav(f, 'Bulmacalar'); await f.waitForSelector('button:has-text("Tekrar dene")', { timeout: 20000 });
  console.log('  hata ekranı:', (await f.locator('.module-body .empty').textContent()).slice(0, 90));
  await f.unroute('**/data/puzzles.json');
  await f.click('button:has-text("Tekrar dene")'); await f.waitForSelector('cg-board', { timeout: 30000 });
  console.log('  tekrar deneyince bulmaca geldi');
  await f.context().close();
}
step('strateji');
await nav(e, 'Strateji'); await e.waitForTimeout(1500);
console.log('  strateji bölümleri:', await e.locator('.eg-tile').count(), '·', (await e.locator('.eg-hero').textContent()).replace(/\s+/g, ' ').slice(0, 80));
await shot(e, '42-strateji');
await e.locator('.eg-tile').first().click(); await e.waitForTimeout(800);
await e.locator('.eg-card').first().click(); await e.waitForTimeout(1500);
const stData = JSON.parse(fs.readFileSync('web/dist/data/strategy.json', 'utf8'));
const stTitle = await e.locator('.egp-title').textContent();
const stItem = stData.items.find((x) => x.title === stTitle);
const wrongSan = stItem.choices.find((x) => !x.ok).san, okSan = stItem.choices.find((x) => x.ok).san;
await e.click(`.st-choice:has-text("${wrongSan}")`); await e.waitForTimeout(1200);
console.log('  yanlış seçim:', await e.locator('.egp-status').textContent(), '·', (await e.locator('.st-why').first().textContent()).slice(0, 90));
await e.click(`.st-choice:has-text("${okSan}")`); await e.waitForTimeout(1200);
console.log('  doğru seçim:', await e.locator('.egp-status').textContent(), '· yıldız:', await e.locator('.egp-done-card .eg-stars i.on').count(), '· açıklama:', await e.locator('.st-why').count());
await shot(e, '43-strateji-soru');
await e.click('button:has-text("Devamı göster")'); await e.waitForTimeout(2500);
await e.click('.egp-back'); await e.waitForTimeout(800);
console.log('  ilerleme:', await e.locator('.eg-card.done').count(), 'çözüldü');
step('Rekortmenler: Strateji, Oyunsonu, Tahmin Et (yıldız / puan)');
await e.click('.tab:has-text("Rekortmenler")'); await e.waitForTimeout(1500);
console.log('  strateji kartları:', await e.locator('.rec-card').count(), '·', (await e.locator('.rec-card').first().textContent()).replace(/\s+/g, ' ').slice(0, 110));
await shot(e, '43b-strateji-rekortmenler');
await e.click('.tab:has-text("Sorular")'); await e.waitForTimeout(1000);
console.log('  Sorular sekmesine dönüş:', await e.locator('.eg-tile').count(), 'bölüm');
await nav(e, 'Oyunsonu'); await e.waitForTimeout(1200);
await e.click('.tab:has-text("Rekortmenler")'); await e.waitForTimeout(1500);
console.log('  oyunsonu:', (await e.locator('.rec-card').nth(1).textContent()).replace(/\s+/g, ' ').slice(0, 110));
await nav(e, 'Tahmin Et'); await e.waitForTimeout(1200);
await e.click('.tab:has-text("Rekortmenler")'); await e.waitForTimeout(1500);
console.log('  Tahmin Et:', (await e.locator('.rec-card').nth(1).textContent()).replace(/\s+/g, ' ').slice(0, 130));
await shot(e, '43c-tahmin-rekortmenler');
step('antrenör: 🟢 şu an çevrimiçi (öğrenci Tahmin Et\'te)');
await e.waitForTimeout(2500);
await nav(c, 'Ana Sayfa'); await c.waitForTimeout(2000);
console.log('  panel:', (await c.locator('.online-panel').textContent()).replace(/\s+/g, ' ').slice(0, 140));
await c.click('.online-panel button:has-text("Son görülme")'); await c.waitForTimeout(400);
console.log('  son görülme satırı:', await c.locator('.online-list.offline .online-row').count());
await shot(c, '43d-cevrimici');
await e.context().close();
step('antrenör: oyunsonu konumu + ödev bölümü');
await nav(c, 'Oyunsonu'); await c.waitForTimeout(1000);
await c.click('.tab:has-text("Hocanın konumları")'); await c.waitForTimeout(1000);
await c.click('button:has-text("+ Konum ekle")'); await c.waitForTimeout(800);
await c.fill('.modal input.big-input', 'Kale oyunsonu – deneme');
await c.fill('.modal .fen-input', '8/8/8/3k4/8/8/4PK2/7R w - - 0 1'); await c.press('.modal .fen-input', 'Enter');
await c.click('.modal button:has-text("Kaydet")'); await c.waitForTimeout(1500);
console.log('  konum kaydedildi:', MOCK.db.endgame_positions.length, '· kart:', await c.locator('.eg-card').count());
const pgn = '[Event "Deneme"]\n[White "A"]\n[Black "B"]\n[Result "1-0"]\n[FEN "8/8/8/4k3/8/8/4P3/4K2R w - - 0 1"]\n\n1. Rh5+ {yorum} Kd6 1-0\n\n[Event "Normal oyun"]\n[Result "*"]\n\n1. e4 *\n';
await c.click('button:has-text("PGN")'); await c.waitForTimeout(800);
await c.fill('.modal textarea.paste', pgn); await c.fill('.modal input.big-input', 'Kitap – 1. hafta');
await c.click('.modal button:has-text("Konumları bul")'); await c.waitForTimeout(2500);
console.log('  PGN satırları:', await c.locator('.modal .eg-import tr').count());
await shot(c, '43-pgn-import');
await c.click('.modal button:has-text("Seçilenleri ekle")'); await c.waitForTimeout(1500);
console.log('  içe aktarılan:', MOCK.db.endgame_positions.length, '· klasör:', MOCK.db.endgame_positions.map((p) => p.collection).join(','));
await nav(c, 'Antrenör'); await c.waitForTimeout(1000); await c.click('.tab:has-text("Ödev ver")'); await c.waitForTimeout(1500);
console.log('  ödevde oyunsonu paneli:', (await c.locator('.panel:has(.panel-title:text-is("Oyunsonu"))').textContent().catch(() => 'yok')).replace(/\s+/g, ' ').slice(0, 160));

step('program: haftada iki gün, ikinci grup ve özel ders');
await nav(c, 'Program'); await c.waitForTimeout(1500);
const addClass = async (name, kind, slots) => {
  await c.click('button:has-text("Gruplar ve özel dersler")'); await c.waitForTimeout(600);
  await c.click('.modal button:has-text("+ Yeni grup / özel ders")'); await c.waitForTimeout(600);
  const m = c.locator('.modal').last();
  if (kind === 'ozel') await m.locator('.seg button:has-text("Özel ders")').click();
  await m.locator('input[placeholder^="Örn. Cumartesi"]').fill(name);
  for (let i = 0; i < slots.length; i++) {
    if (i) await m.locator('button:has-text("+ Gün / saat ekle")').click();
    const row = m.locator('.slot-row').nth(i);
    await row.locator('select').first().selectOption(String(slots[i][0])); await row.locator('input[type=time]').fill(slots[i][1]);
    if (slots[i][2]) await row.locator('select.slot-coach').selectOption({ label: slots[i][2] });
  }
  await m.locator('label.pick:has-text("Şükrü") input').check();
  await m.locator('button:has-text("Kaydet")').click(); await c.waitForTimeout(2000);
};
await addClass('Salı-Perşembe 18:00', 'grup', [[5, '18:00', 'Ahmet Kaya'], [7, '18:00']]);
await addClass('Özel – Şükrü', 'ozel', [[3, '17:00'], [5, '17:00']]);
const sk = MOCK.db.profiles.find((x) => x.username === studentUser);
console.log('  ders hocası öğrencinin hocası oldu:', MOCK.db.student_coaches.filter((x) => x.student_id === MOCK.db.profiles.find((p) => p.username === studentUser).id).length);
console.log('  yeni ders saatleri:', JSON.stringify(MOCK.db.classes.find((x) => x.name === 'Salı-Perşembe 18:00').slots), '· Şükrü ana grubu:', sk.group_name);
await c.click('button:has-text("Gruplar ve özel dersler")'); await c.waitForTimeout(600);
console.log('  ders listesi:', (await c.locator('.modal .class-row').allTextContents()).map((t) => t.replace(/\s+/g, ' ').replace('Düzenle', '')).join(' | '));
await shot(c, '07i-cok-saatli-dersler');
await c.locator('.modal').last().locator('button:has-text("Kapat")').click(); await c.waitForTimeout(300);
console.log('  haftalık takvimde ders kartı:', await c.locator('.lesson').count());
await shot(c, '07j-program-cok-saat');
await nav(c, 'Antrenör'); await c.waitForTimeout(1000); await c.click('.tab:has-text("Hesaplar")'); await c.waitForTimeout(1500);
console.log('  Şükrü etiketi:', (await c.locator('table.accounts tbody tr', { hasText: 'Şükrü' }).locator('.chip').first().textContent()).trim(),
  '· filtre seçenekleri:', (await c.locator('.filter-sel').first().locator('option').allTextContents()).join(', '));
await c.selectOption('.filter-sel >> nth=0', 'g:Salı-Perşembe 18:00'); await c.waitForTimeout(500);
console.log('  "Salı-Perşembe" filtresi:', await c.locator('table.accounts tbody tr').count());
await c.selectOption('.filter-sel >> nth=0', 'all'); await c.waitForTimeout(300);
step('ikinci antrenör programda yalnızca kendi derslerini görür');
await c2.click('.nav-item:has-text("Program")'); await c2.waitForTimeout(2000);
console.log('  2. antrenörün dersleri:', (await c2.locator('.lesson').allTextContents()).map((t) => t.replace(/\s+/g, ' ').slice(0, 40)).join(' | '));
console.log('  2. antrenör program:', await c2.locator('.lesson').count(), 'ders · seçici:', await c2.locator('.schedule .filter-sel').count(), '· başlık:', (await c2.locator('.schedule .toolbar').textContent()).includes('Derslerim'));
step('yeni şifre ver: kaydetmeden şifre değişmez, kaydedince yeni şifreyle girilir');
await nav(c, 'Antrenör'); await c.waitForTimeout(800); await c.click('.tab:has-text("Hesaplar")'); await c.waitForTimeout(1500);
await c.locator('table.accounts tbody tr', { hasText: 'Ayşe' }).locator('button:has-text("Yeni şifre ver")').click(); await c.waitForTimeout(400);
const sugg = await c.locator('.modal input').first().inputValue();
console.log('  uyarı:', (await c.locator('.modal .warn-box').textContent()).slice(0, 60));
await shot(c, '45-yeni-sifre');
await c.click('.modal button:has-text("Vazgeç")'); await c.waitForTimeout(300);
const tryLogin = async (pw) => { const q = await newPage(); await q.goto(URL); await q.waitForTimeout(1200); await q.fill('input[placeholder="Kullanıcı adı"]', 'test.ayse'); await q.fill('input[placeholder="Şifre"]', pw); await q.click('button:has-text("Giriş yap")'); await q.waitForTimeout(2500); const ok = await q.locator('.home').count(); await q.context().close(); return ok > 0; };
console.log('  vazgeçince öneri şifresi geçersiz:', !(await tryLogin(sugg)), '· eski şifre hâlâ geçerli:', await tryLogin('x123456'));
await c.locator('table.accounts tbody tr', { hasText: 'Ayşe' }).locator('button:has-text("Yeni şifre ver")').click(); await c.waitForTimeout(400);
await c.locator('.modal input').first().fill('yeni-sifre-77 ');
await c.click('.modal button:has-text("Yeni şifreyi kaydet")'); await c.waitForTimeout(1500);
console.log('  onay:', (await c.locator('.modal .cred').textContent()).replace(/\s+/g, ' '));
await c.click('.modal button:has-text("Tamam")'); await c.waitForTimeout(300);
console.log('  yeni şifreyle giriş (sonda boşlukla):', await tryLogin('yeni-sifre-77 '), '· eski şifre:', await tryLogin('x123456'));
step('hoca sıralaması');
await nav(c, 'Antrenör'); await c.waitForTimeout(800); await c.click('.tab:has-text("Sıralama")'); await c.waitForTimeout(1500);
await c.click('.lb-controls button:has-text("Hocalar")'); await c.waitForTimeout(1200);
console.log('  hocalar:', (await c.locator('.lb-panel').first().textContent()).replace(/\s+/g, ' ').slice(0, 160));
const coachId = MOCK.db.profiles.find((p) => p.username === 'test.antrenor').id;
console.log('  hoca raporu gönderildi:', MOCK.db.reports.some((r) => r.student_id === coachId), '· öğrenci listesinde hoca yok:', !(await c.evaluate(async (id) => { const r = await window.api.read('teacher/students', {}); return Object.values(r || {}).some((x) => x.id === id || x.name === 'Test Antrenör'); }, coachId)));
await shot(c, '46-hoca-siralamasi');
step('turnuva maçları: öğrenci maç girer, analiz, hoca PGN aktarır + yorum, rakip veritabanı');
{
  const q = await newPage(); await q.goto(URL); await q.waitForTimeout(1200);
  await q.fill('input[placeholder="Kullanıcı adı"]', studentUser); await q.fill('input[placeholder="Şifre"]', studentPass); await q.click('button:has-text("Giriş yap")'); await q.waitForTimeout(3000);
  await nav(q, 'Turnuva Maçları'); await q.waitForTimeout(1500);
  await q.click('button:has-text("+ Maç ekle")'); await q.waitForTimeout(500);
  await q.click('.modal .seg button:has-text("Siyah")');
  await q.fill('.modal input[placeholder="Rakibin adı soyadı"]', 'Ali Demir'); await q.fill('.modal input[placeholder="Örn. 1450"]', '1450');
  await q.fill('.modal input[placeholder^="Örn. İzmir"]', 'İzmir Küçükler 2026'); await q.fill('.modal input[placeholder="Örn. 3"]', '1');
  await q.fill('.modal textarea', '1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 6.Bc4 e6 7.Bb3 b5 8.Qf3 Bb7 9.Qg3 Nxe4 10.Nxe4 Bxe4 11.Qxg7 Qh4');
  await q.click('.modal button:has-text("Maçı kaydet")'); await q.waitForTimeout(2500);
  console.log('  kaydedilen:', MOCK.db.tournament_games.length, MOCK.db.tournament_games[0] && MOCK.db.tournament_games[0].opening, '· rakip:', MOCK.db.opponents.map((o) => o.name).join(','));
  await q.click('button:has-text("Stockfish ile analiz et")');
  await q.waitForSelector('.tg-acc >> text=İsabet', { timeout: 120000 });
  console.log('  analiz:', (await q.locator('.tg-info').textContent()).replace(/\s+/g, ' '), '· işaretli hamle:', await q.locator('.tg-mv.blunder, .tg-mv.mistake').count());
  await shot(q, '47-turnuva-mac');
  await q.waitForTimeout(1500);
  console.log('  hatalardan bulmaca:', (await q.locator('.tg-ana').textContent()).replace(/\s+/g, ' ').slice(0, 90), '· kayıt:', await q.evaluate(async () => Object.keys((await window.api.read('mygames/data', {})).puzzles || {}).filter((k) => k.startsWith('tg-')).length));
  await q.click('.tg-ana a:has-text("Oyunlarım")'); await q.waitForTimeout(1500);
  console.log('  Oyunlarım kartları:', await q.locator('.mg-card').count());
  await q.context().close();
  const pgn = `[Event "İzmir Küçükler 2026"]\n[Round "2"]\n[Date "2026.11.22"]\n[White "Sukru, Test Ogrenci"]\n[Black "Demir, Ali"]\n[BlackElo "1455"]\n[Result "1/2-1/2"]\n\n1. e4 e5 2. Nf3 Nc6 1/2-1/2\n\n[Event "x"]\n[White "Baska, Biri"]\n[Black "Kimse, Yok"]\n[Result "1-0"]\n\n1. d4 1-0\n`;
  await nav(c, 'Turnuva Maçları'); await c.waitForTimeout(1500);
  await c.click('button:has-text("PGN dosyası")'); await c.waitForTimeout(400);
  await c.fill('.modal textarea', pgn); await c.click('.modal button:has-text("Maçları bul")'); await c.waitForTimeout(500);
  console.log('  PGN önizleme:', (await c.locator('.modal').textContent()).match(/\d+ maç bulundu[^.]*/)[0]);
  await c.click('.modal button:has-text("Seçilenleri ekle")'); await c.waitForTimeout(2500);
  console.log('  toplam maç:', MOCK.db.tournament_games.length, '· rakip sayısı:', MOCK.db.opponents.length);
  await c.locator('.tg-row').first().click(); await c.waitForTimeout(1500);
  await c.locator('.tg-mv').nth(2).click(); await c.fill('.tg-com-edit textarea', 'Burada önce gelişim!'); await c.click('button:has-text("Yorumu kaydet")'); await c.waitForTimeout(800);
  console.log('  hoca yorumu:', MOCK.db.game_comments.map((x) => x.ply + ':' + x.body).join(' | '));
  await c.click('button:has-text("Rakip:")'); await c.waitForTimeout(1200);
  console.log('  rakip sayfası:', (await c.locator('.tg-opp').textContent()).replace(/\s+/g, ' ').slice(0, 220));
  await shot(c, '48-rakip');
  await c.click('button:has-text("Hazırlık")'); await c.waitForTimeout(500);
  console.log('  hazırlık penceresi:', (await c.locator('.modal').textContent()).replace(/\s+/g, ' ').slice(0, 200));
  await c.click('.modal button:has-text("Ekle")'); await c.waitForTimeout(1500);
  console.log('  Açılış Tekrarı:', JSON.stringify((await c.evaluate(async () => window.api.read('openings/index', []))).map((r) => [r.name, r.color, r.lines])));
  await nav(c, 'Ayarlar'); await c.waitForTimeout(1000);
  const [dl] = await Promise.all([c.waitForEvent('download', { timeout: 30000 }), c.click('button:has-text("yedeğini indir")')]);
  const bpath = await dl.path(); const bk = JSON.parse(fs.readFileSync(bpath, 'utf8'));
  console.log('  yedek:', dl.suggestedFilename(), '· tablolar:', Object.keys(bk.tables).length, '· maç:', (bk.tables.tournament_games || []).length, '· profil:', (bk.tables.profiles || []).length);
}
step('Bugünkü antrenmanın (öğrenci) + Bugün kartı ve Derse katıl → yoklama önerisi (antrenör)');
{
  const stu = MOCK.db.profiles.find((x) => x.username === studentUser);
  const coachId = MOCK.db.profiles[0].id;
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const today = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const st = new Date(Math.max(d.getTime() - 10 * 60e3, new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()));
  const lessonId = crypto.randomUUID();
  MOCK.db.sessions.push({ id: lessonId, academy_id: coachId, class_id: null, date: today, start_time: `${p2(st.getHours())}:${p2(st.getMinutes())}:00`, duration_min: 60, title: 'Bugünkü ders (test)',
    location: 'https://meet.google.com/abc-defg-hij', coach_ids: [coachId], student_ids: [stu.id], makeup: false, status: 'planned', note: null });
  const q = await newPage({ width: 390, height: 844 });
  await q.goto(URL); await q.waitForTimeout(1200);
  await q.fill('input[placeholder="Kullanıcı adı"]', studentUser); await q.fill('input[placeholder="Şifre"]', studentPass); await q.click('button:has-text("Giriş yap")');
  await q.waitForSelector('.home', { timeout: 20000 }); await q.waitForSelector('.plan-card', { timeout: 15000 }).catch(() => {});
  console.log('  plan:', (await q.locator('.plan-card').textContent().catch(() => 'yok')).replace(/\s+/g, ' ').slice(0, 260));
  console.log('  maddeler:', (await q.locator('.plan-item .pi-label').allTextContents()).join(', '));
  await q.locator('.plan-card').scrollIntoViewIfNeeded().catch(() => {});
  await shot(q, '50-plan-telefon');
  const plan = await q.evaluate(async () => window.api.read('plan', {}));
  console.log('  kayıtlı plan:', JSON.stringify(Object.values(plan.days || {})[0]).slice(0, 200));
  if (await q.locator('.plan-item:has-text("Strateji")').count()) {
    await q.click('.plan-item:has-text("Strateji")'); await q.waitForTimeout(2500);
    console.log('  strateji açıldı:', await q.locator('.egp .st-choice').count(), 'seçenek · geri:', await q.locator('.egp-back').first().textContent());
    await shot(q, '51-plan-strateji');
    await q.click('.st-choice >> nth=0'); await q.waitForTimeout(600);
    await q.locator('.egp-back').first().click(); await q.waitForTimeout(1500);
  }
  if (await q.locator('.plan-item:has-text("Oyunsonu")').count()) {
    await q.click('.plan-item:has-text("Oyunsonu")'); await q.waitForTimeout(3000);
    console.log('  oyunsonu açıldı:', await q.locator('.egp cg-board').count(), '· başlık:', await q.locator('.egp-title').textContent().catch(() => 'yok'));
    await q.locator('.egp-back').first().click(); await q.waitForTimeout(1500);
  }
  if (await q.locator('.plan-item:has-text("Tahmin Et")').count()) {
    await q.click('.plan-item:has-text("Tahmin Et")'); await q.waitForTimeout(3000);
    console.log('  Tahmin Et açıldı:', await q.locator('.tab.active').first().textContent().catch(() => 'yok'));
    await nav(q, 'Ana Sayfa'); await q.waitForTimeout(1500);
  }
  await q.click('.plan-item:has-text("Bulmaca") >> nth=0'); await q.waitForTimeout(2500);
  console.log('  bulmaca açıldı:', await q.locator('.pz-host').count());
  await nav(q, 'Ana Sayfa'); await q.waitForTimeout(1500);
  console.log('  sonraki ders (bugün):', (await q.locator('.next-lesson').textContent().catch(() => 'yok')).replace(/\s+/g, ' '));
  const [pop] = await Promise.all([q.context().waitForEvent('page', { timeout: 5000 }).catch(() => null), q.click('.next-lesson a.join-btn')]);
  if (pop) await pop.close().catch(() => {});
  await q.waitForTimeout(1500);
  console.log('  derse katıl kaydı:', JSON.stringify(MOCK.db.lesson_joins.map((j) => [j.lesson_key === lessonId, j.date === today])));
  await q.waitForTimeout(6000);
  const rep = MOCK.db.reports.find((r) => r.student_id === stu.id);
  console.log('  raporda plan:', JSON.stringify(rep && rep.report.plan && rep.report.plan.days[today]));
  await q.setViewportSize({ width: 1280, height: 900 }); await nav(q, 'Ana Sayfa'); await q.waitForTimeout(2000);
  await q.locator('.plan-card').scrollIntoViewIfNeeded().catch(() => {});
  await shot(q, '52-plan-masaustu');
  await q.context().close();
  await nav(c, 'Ana Sayfa'); await c.waitForTimeout(1000);
  await c.evaluate(() => window.webHooks && window.webHooks.syncReports && window.webHooks.syncReports());
  await nav(c, 'Program'); await c.waitForTimeout(800); await nav(c, 'Ana Sayfa'); await c.waitForSelector('.today-panel', { timeout: 10000 }).catch(() => {});
  await c.waitForTimeout(1500);
  console.log('  Bugün kartı:', (await c.locator('.today-panel').textContent().catch(() => 'yok')).replace(/\s+/g, ' ').slice(0, 400));
  await shot(c, '53-bugun-antrenor');
  await c.click('.td-lesson:has-text("Bugünkü ders")'); await c.waitForTimeout(1500);
  console.log('  öneri:', await c.locator('.modal .att-hint').textContent().catch(() => 'yok'), '· işaretli:', await c.locator('.modal .att-btn.geldi.on').count());
  await shot(c, '54-yoklama-onerisi');
  await c.click('.modal button:has-text("Kaydet")'); await c.waitForTimeout(1500);
  console.log('  yoklama kaydedildi:', JSON.stringify(MOCK.db.attendance.filter((a) => a.session_id === lessonId).map((a) => a.status)));
  await c.waitForTimeout(1500);
  console.log('  kart sonra:', (await c.locator('.td-lesson:has-text("Bugünkü ders")').textContent().catch(() => 'yok')).replace(/\s+/g, ' '));
}
step('grup yarışı: 9 doğrudan 10. doğruya → puan; öğrenci tek tek puanları görmez, hoca görür');
{
  const need = (ok, what) => { if (!ok) errors.push('GRUP YARIŞI: ' + what); };
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const key = (n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; };
  const coachId = MOCK.db.profiles[0].id;
  const kv = (id, days) => { MOCK.db.kv = MOCK.db.kv.filter((k) => !(k.user_id === id && k.key === 'activity')); MOCK.db.kv.push({ user_id: id, key: 'activity', value: { days } }); };
  const add = (u, name, group, ok, days) => { const id = MOCK.addUser(u, 'testsifre123', { role: 'student', display_name: name, coach_id: coachId, group_name: group, leaderboard_ok: ok }); if (days) kv(id, days); return id; };
  const old = { [key(-8)]: { puzzles: 1 } };
  add('yaris.bir', 'Yarış Bir', 'Yarış A', true, { ...old, [key(0)]: { puzzles: 9, okPuzzles: 4, okReviews: 0, okFast: 12 } });
  add('yaris.iki', 'Yarış İki', 'Yarış A', false, { ...old, [key(0)]: { puzzles: 30, okPuzzles: 16 } }); // no parental consent
  add('yaris.uc', 'Yarış Üç', 'Yarış B', true, { ...old, [key(0)]: { puzzles: 30, okPuzzles: 18 } });
  add('yaris.dort', 'Yarış Dört', 'Yarış B', true, null); // never signed in
  add('yaris.bes', 'Yarış Beş', 'Yarış B', true, { [key(-30)]: { puzzles: 40, okPuzzles: 40 } }); // on a long break
  const y = await newPage({ width: 390, height: 844 });
  await y.goto(URL); await y.waitForTimeout(1200);
  await y.fill('input[placeholder="Kullanıcı adı"]', 'yaris.bir'); await y.fill('input[placeholder="Şifre"]', 'testsifre123'); await y.click('button:has-text("Giriş yap")');
  await y.waitForSelector('.race-panel', { timeout: 20000 });
  const text = async (pg) => (await pg.locator('.race-panel').textContent()).replace(/\s+/g, ' ');
  let t = await text(y); console.log('  öğrenci:', t.slice(0, 330));
  need(/Bugün 9 doğru/.test(t), 'Storm/Rush en çok 5 sayılmalı'); need(/Yarış Ü\. ⭐1/.test(t), 'onaylı yıldız görünmeli'); need(!/Yarış İ/.test(t), 'onaysız öğrencinin adı görünmemeli');
  await y.click('.race-panel button:has-text("Bulmaca çöz")'); await y.waitForSelector('.pz-host button:has-text("İpucu")', { timeout: 60000 }); await y.waitForTimeout(1300);
  { // board letters and numbers: each in its own square on a phone, and readable
    const bad = await y.evaluate(() => { const r = document.querySelector('.pz-host cg-board').getBoundingClientRect(), q = r.width / 8, black = !!document.querySelector('.pz-host coords.files.black'), out = [];
      const mid = (c) => { const g = document.createRange(); g.selectNodeContents(c); const t = g.getBoundingClientRect(); return [(t.left + t.width / 2 - r.left) / q, (t.top + t.height / 2 - r.top) / q]; };
      document.querySelectorAll('.pz-host coords.files coord').forEach((c, i) => { const [x, yy] = mid(c); if (Math.floor(x) !== (black ? 7 - i : i) || Math.floor(yy) !== 7) out.push(c.textContent + ' ' + x.toFixed(2)); });
      document.querySelectorAll('.pz-host coords.ranks coord').forEach((c, i) => { const [x, yy] = mid(c); if (Math.floor(yy) !== (black ? i : 7 - i) || Math.floor(x) !== 0) out.push(c.textContent + ' ' + yy.toFixed(2)); });
      return out; });
    console.log('  tahta harf ve rakamları:', bad.length ? 'KAYIK ' + bad.join(', ') : 'yerinde'); need(!bad.length, 'tahta harfleri kaymış: ' + bad.join(', ')); await shot(y, '67-tahta-harfleri');
  }
  for (let i = 0; i < 12 && !(await y.locator('.pz-host button:has-text("Tekrar dene")').count()); i++) {
    const m = await y.evaluate(() => { const p = window.__currentPuzzle; return { moves: p.moves, white: (p.fen.split(' ')[1] === 'w') !== !!p.firstAuto, first: p.firstAuto ? 1 : 0 }; });
    const u = m.moves[m.first + 2 * i]; if (!u) break;
    await play(y, u, m.white); await y.waitForTimeout(1300);
  }
  console.log('  bulmaca:', await y.locator('.pz-title').textContent(), '· kutlama:', (await y.locator('.toast').allTextContents()).join(' | '));
  need((await y.locator('.toast').allTextContents()).some((x) => /10 doğru! Grubuna/.test(x)), '10. doğruda kutlama');
  await y.waitForTimeout(1500); await nav(y, 'Ana Sayfa'); await y.waitForSelector('.race-panel'); await y.waitForTimeout(500);
  t = await text(y); need(/Bugün 10 doğru/.test(t) && /1\/5 puan/.test(t), 'puan yazılmalı'); need(/Yarış A\s*Senin grubun\s*%20/.test(t), 'grup yüzdesi 2/10 = %20');
  console.log('  sonra:', t.slice(0, 330));
  await y.locator('.race-panel').scrollIntoViewIfNeeded(); await y.waitForTimeout(3500); await y.locator('.race-panel').screenshot({ path: `${OUT}/55-yaris-telefon.png` });
  await y.click('.race-panel button:has-text("Nasıl işliyor?")'); await y.waitForTimeout(300); console.log('  yardım maddesi:', await y.locator('.race-help li').count()); await shot(y, '56-yaris-yardim');
  await y.context().close();
  const co = await newPage();
  await co.goto(URL); await co.waitForTimeout(1200);
  await co.fill('input[placeholder="Kullanıcı adı"]', MOCK.db.profiles[0].username); await co.fill('input[placeholder="Şifre"]', 'testsifre123'); await co.click('button:has-text("Giriş yap")');
  await co.waitForSelector('.race-panel', { timeout: 20000 }); t = await text(co); console.log('  hoca:', t.slice(0, 420));
  need((t.match(/Yarış 1\/5/g) || []).length === 3, 'hoca her öğrencinin puanını görmeli'); need((t.match(/Yarış –/g) || []).length === 2, 'başlamayan ve ara veren öğrenci – ile görünmeli'); need(/Yarış B✓ hedef|Yarış B\s*%20/.test(t), 'başlamayan yüzdeyi düşürmemeli (1/5)');
  await co.locator('.race-panel').screenshot({ path: `${OUT}/57-yaris-hoca.png` });
  await co.context().close();
  MOCK.db.profiles = MOCK.db.profiles.filter((x) => !x.username.startsWith('yaris.'));
}
step('haftalık ödev taslakları: gözden geçir, düzenle, atla, gönder, öğrenci görür');
{
  const need = (ok, what) => { if (!ok) errors.push('HAFTALIK ÖDEV: ' + what); };
  const coachId = MOCK.db.profiles[0].id;
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const key = (n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; };
  const addSt = (u, name, days, themes) => { const id = MOCK.addUser(u, 'testsifre123', { role: 'student', display_name: name, coach_id: coachId, group_name: 'Hafta', leaderboard_ok: true });
    if (days) MOCK.db.reports.push({ student_id: id, updated_at: new Date().toISOString(), report: { format: 'koroglu-rapor', v: 1, student: { id, name }, createdAt: Date.now(), ratings: { puzzles: { r: 1700, rd: 60, history: [] }, gtm: { r: 1500, rd: 350, history: [] } },
      puzzles: { total: 40, rated: 40, ok: 20, last7: 30, last7ok: 18, themes, weakest: [], reviewDue: 0, reviewTotal: 0, graduated: 0 }, openings: [], gtm: { games: [], played: 0 }, play: { w: 0, d: 0, l: 0, total: 0, recent: [] },
      activity: { days: days.map((k) => ({ key: k, puzzles: 9 })), streak: { current: 0, best: 0 }, goal: null }, points: { total: 0, by: {} }, assignments: [], badges: {}, exams: {}, videos: {}, endgame: {} } });
    return id; };
  const themes = [{ theme: 'fork', n: 12, ok: 4, diff: -200, verdict: 'zayif' }, { theme: 'pin', n: 10, ok: 5, diff: -100, verdict: 'normal' }];
  const a = addSt('hafta.bir', 'Hafta Bir', [key(-1)], themes), b2 = addSt('hafta.iki', 'Hafta İki', [key(-20)], themes), c3 = addSt('hafta.uc', 'Hafta Üç', [key(-1)], themes); addSt('hafta.dort', 'Hafta Dört', null);
  const w = await newPage({ width: 390, height: 844 });
  await w.goto(URL); await w.waitForTimeout(1200);
  await w.fill('input[placeholder="Kullanıcı adı"]', MOCK.db.profiles[0].username); await w.fill('input[placeholder="Şifre"]', 'testsifre123'); await w.click('button:has-text("Giriş yap")');
  await w.waitForSelector('.home', { timeout: 20000 }); await w.waitForTimeout(2500);
  if ([5, 6, 0].includes(d.getDay())) { console.log('  cuma–pazar: taslak kartı yok'); need(!(await w.locator('.wk-panel').count()), 'hafta sonu kart olmamalı'); }
  else {
    const before = MOCK.db.assignments.length;
    const t = async () => (await w.locator('.wk-panel').textContent()).replace(/\s+/g, ' ');
    await w.click('.wk-panel button:has-text("Gözden geçir")'); await w.waitForTimeout(800);
    console.log('  kart:', (await t()).slice(0, 420));
    need(/Hafta BirÇatal \+ Açmaz · 16 bulmaca/.test(await t()), 'normal taslak'); need(/Hafta İkiÇatal · 8 bulmaca[^·]*· 1 oyunsonuhafifara verdi/.test(await t()), 'ara verene hafif taslak'); need(/taslağı yok: .*Hafta/.test(await t()), 'girmeyen öğrenci');
    await w.locator('.wk-panel').screenshot({ path: `${OUT}/58-haftalik-telefon.png` });
    await w.click('.wk-row:has-text("Hafta Bir")'); await w.waitForTimeout(500); await shot(w, '59-haftalik-duzenle');
    await w.fill('.modal textarea', 'Elle yazılmış not'); await w.fill('.modal .wk-set input >> nth=0', '5'); await w.press('.modal .wk-set input >> nth=0', 'Tab');
    await w.click('.modal button:text-is("Kaydet")'); await w.waitForTimeout(1200); need(/düzenlendi/.test(await t()), 'düzenleme saklanmalı'); need(MOCK.db.assignments.length === before, 'kaydetmek göndermemeli');
    await w.click('.wk-row:has-text("Hafta Üç")'); await w.waitForTimeout(400); await w.click('.modal button:has-text("Bu hafta verme")'); await w.waitForTimeout(1200); need(!/Hafta Üç/.test(await t()), 'atlanan kalkmalı');
    await w.click('.wk-panel button.primary'); await w.waitForTimeout(500);
    for (const x of await w.locator('.modal .pick').all()) if (!/Hafta/.test(await x.textContent())) await x.locator('input').uncheck();
    await w.click('.modal button:text-is("Gönder")'); await w.waitForFunction(() => !document.querySelector('.wk-status'), null, { timeout: 60000 }); await w.waitForTimeout(1500);
    const auto = MOCK.db.assignments.filter((x) => x.package.auto); const of = (id) => auto.filter((x) => MOCK.db.assignment_targets.some((q) => q.assignment_id === x.id && q.student_id === id));
    const p1 = of(a)[0] && of(a)[0].package;
    console.log('  gönderilen:', auto.map((x) => `${x.title}: ${x.package.sets.map((q) => q.name + ' ' + q.puzzles.length).join(', ')} + ${x.package.endgames.length} oyunsonu`).join(' | '));
    need(auto.length === 2 && of(a).length === 1 && of(b2).length === 1 && !of(c3).length, 'iki öğrenciye birer ödev'); need(p1 && p1.note === 'Elle yazılmış not' && p1.sets[0].puzzles.length === 5 && !p1.goal, 'düzenlenen içerik gitmeli, günlük hedef olmamalı');
    await w.reload(); await w.waitForSelector('.home', { timeout: 20000 }); await w.waitForTimeout(2500);
    need(!(await w.locator('.wk-panel').count()) || !/Hafta (Bir|İki)Ç/.test(await t()), 'gönderilen taslak yenilenince de çıkmamalı');
    const o = await newPage({ width: 390, height: 844 });
    await o.goto(URL); await o.waitForTimeout(1200);
    await o.fill('input[placeholder="Kullanıcı adı"]', 'hafta.bir'); await o.fill('input[placeholder="Şifre"]', 'testsifre123'); await o.click('button:has-text("Giriş yap")');
    await o.waitForSelector('.asg-panel', { timeout: 20000 });
    console.log('  öğrenci:', (await o.locator('.asg-panel').textContent()).replace(/\s+/g, ' ').slice(0, 200)); need(/Haftalık ödev ·/.test(await o.locator('.asg-panel').textContent()), 'öğrenci ödevi görmeli');
    await o.click('.continue-card'); await o.waitForSelector('.pz-host', { timeout: 20000 }); console.log('  açılan set:', (await o.locator('.pz-bar').textContent()).slice(0, 60));
    await o.context().close();
  }
  await w.context().close();
  MOCK.db.profiles = MOCK.db.profiles.filter((x) => !x.username.startsWith('hafta.'));
}
step('otomatik not: seri, Tamam deyince gider ve geri gelmez; dönen öğrenciye hoş geldin');
{
  const need = (ok, what) => { if (!ok) errors.push('OTOMATİK NOT: ' + what); };
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const key = (n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; };
  const add = (u, name, offs) => { const id = MOCK.addUser(u, 'testsifre123', { role: 'student', display_name: name, coach_id: MOCK.db.profiles[0].id, group_name: null }); MOCK.db.kv.push({ user_id: id, key: 'activity', value: { days: Object.fromEntries(offs.map((n) => [key(n), { puzzles: 6 }])) } }); };
  add('not.seri', 'Notlu Seri', [-1, -2, -3, -4, -5, -6, -7]); add('not.donen', 'Dönen Öğrenci', [-20, -21]);
  const login = async (u) => { const v = await newPage({ width: 390, height: 844 }); await v.goto(URL); await v.waitForTimeout(1200); await v.fill('input[placeholder="Kullanıcı adı"]', u); await v.fill('input[placeholder="Şifre"]', 'testsifre123'); await v.click('button:has-text("Giriş yap")'); await v.waitForSelector('.home', { timeout: 20000 }); await v.waitForTimeout(2500); return v; };
  const v = await login('not.seri'); const text = async (pg) => (await pg.locator('.cheer-card').textContent().catch(() => 'yok')).replace(/\s+/g, ' ');
  console.log('  seri:', await text(v)); need(/7 gün üst üste!/.test(await text(v)), 'seri notu'); await v.locator('.cheer-card').screenshot({ path: `${OUT}/60-not-seri.png` });
  while (await v.locator('.cheer-card').count()) { await v.click('.cheer-card button:has-text("Tamam")'); await v.waitForTimeout(400); }
  await v.waitForTimeout(1500); await v.reload(); await v.waitForSelector('.home', { timeout: 20000 }); await v.waitForTimeout(2500); need(!(await v.locator('.cheer-card').count()), 'Tamam denen not geri gelmemeli'); await v.context().close();
  const w = await login('not.donen'); console.log('  dönen:', await text(w)); need(/Tekrar hoş geldin Dönen!/.test(await text(w)), 'hoş geldin notu'); await w.locator('.cheer-card').screenshot({ path: `${OUT}/61-not-donen.png` });
  await w.click('.cheer-card button.primary'); await w.waitForSelector('.pz-host', { timeout: 60000 }); console.log('  bulmacaya gitti: true'); await w.context().close();
  MOCK.db.profiles = MOCK.db.profiles.filter((x) => !x.username.startsWith('not.'));
}
step('Bugünü başlat: sırayla götürür, bitince sıradaki, menüden çıkınca durur; ödev önce; aradan dönene küçük plan');
{
  const need = (ok, what) => { if (!ok) errors.push('BUGÜNÜ BAŞLAT: ' + what); };
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const key = (n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; };
  const add = (u, name, days) => { const id = MOCK.addUser(u, 'testsifre123', { role: 'student', display_name: name, coach_id: MOCK.db.profiles[0].id, group_name: null }); MOCK.db.kv.push({ user_id: id, key: 'activity', value: { days } }); return id; };
  const a = add('gun.bir', 'Günlük Bir', { [key(-1)]: { puzzles: 3 }, [key(0)]: { puzzles: 20, okPuzzles: 9 } }); add('gun.iki', 'Günlük İki', { [key(-9)]: { puzzles: 3 } });
  const pz = JSON.parse(fs.readFileSync('resources/puzzles.json', 'utf8')); const ex = pz.puzzles[500];
  MOCK.db.assignments.push({ id: 'gunodev', coach_id: MOCK.db.profiles[0].id, title: 'Gün ödevi', created_at: new Date().toISOString(), package: { format: 'koroglu-paket', v: 1, id: 'gunodev', title: 'Gün ödevi', note: '', due: Date.now() + 3 * 864e5, goal: null, teacher: 'T', createdAt: Date.now(), gtm: { games: [], analysis: {} }, reps: [], links: [], exam: null, videos: [], endgames: [],
    sets: [{ name: 'Ödev seti', lichess: true, puzzles: [0, 1].map((i) => { const r = pz.puzzles[500 + i]; return { id: r[0], fen: r[1], moves: Array.isArray(r[2]) ? r[2] : String(r[2]).split(' '), rating: r[3], themes: [], firstAuto: true, title: 'x' }; }) }] } });
  MOCK.db.assignment_targets.push({ assignment_id: 'gunodev', student_id: a });
  const login = async (u) => { const v = await newPage({ width: 390, height: 844 }); await v.goto(URL); await v.waitForTimeout(1200); await v.fill('input[placeholder="Kullanıcı adı"]', u); await v.fill('input[placeholder="Şifre"]', 'testsifre123'); await v.click('button:has-text("Giriş yap")'); await v.waitForSelector('.plan-start', { timeout: 30000 }); await v.waitForTimeout(1500); return v; };
  const v = await login('gun.bir'); const bar = async () => (await v.locator('.session-bar').textContent().catch(() => 'yok')).replace(/\s+/g, ' ');
  const card = (await v.locator('.plan-card').textContent()).replace(/\s+/g, ' '); console.log('  kart:', card.slice(0, 330));
  need(/9\/10 doğru/.test(card), 'plan yalnız doğruları saymalı'); need(/Devam et/.test(card), 'başlanmış gün: Devam et'); need(/Önce ödevindeki bulmacalar/.test(card), 'ödev önce');
  await v.locator('.plan-card').screenshot({ path: `${OUT}/62-bugunu-baslat.png` });
  await v.click('.plan-start'); await v.waitForSelector('.pz-host', { timeout: 60000 }); await v.waitForTimeout(1300); need(/Ödev seti/.test(await v.locator('.pz-bar').textContent()), 'ödev seti açılmalı'); console.log('  çubuk:', await bar());
  for (let i = 0; i < 12 && !(await v.locator('.pz-host button:has-text("Tekrar dene")').count()); i++) {
    const m = await v.evaluate(() => { const p = window.__currentPuzzle; return { moves: p.moves, white: (p.fen.split(' ')[1] === 'w') !== !!p.firstAuto, first: p.firstAuto ? 1 : 0 }; });
    const u = m.moves[m.first + 2 * i]; if (!u) break; await play(v, u, m.white); await v.waitForTimeout(1300);
  }
  console.log('  10. doğru:', await bar()); need(/✓ tamam.*Sıradaki: Oyunsonu/.test(await bar()), '10 doğruda sıradaki oyunsonu'); await shot(v, '63-oturum-cubugu');
  await v.click('.session-bar button'); await v.waitForSelector('.egp', { timeout: 20000 }); await v.waitForTimeout(800); console.log('  sonra:', await bar()); need(/Oyunsonu/.test(await bar()), 'oyunsonu açılmalı');
  await v.click('.session-bar button:has-text("Geç")'); await v.waitForSelector('.st-choice', { timeout: 20000 }); await v.waitForTimeout(600); console.log('  geçince:', await bar()); need(/Strateji/.test(await bar()) && !/null/.test(await bar()), 'geçince strateji');
  await v.locator('.egp-back').first().click(); await v.waitForSelector('.plan-start', { timeout: 20000 }); need(!(await v.locator('.session-bar').count()), 'bitirmeden geri = ana sayfa, çubuk yok');
  await v.click('.plan-start'); await v.waitForSelector('.egp', { timeout: 20000 }); await nav(v, 'Program'); await v.waitForTimeout(800); need(!(await v.locator('.session-bar').count()), 'menüden çıkınca oturum bitmeli');
  await v.context().close();
  const w = await login('gun.iki'); const lc = (await w.locator('.plan-card').textContent()).replace(/\s+/g, ' '); console.log('  dönen:', lc.slice(0, 260)); need(/Küçük bir başlangıç yap/.test(lc) && /0\/5 doğru/.test(lc) && !/Strateji/.test(lc), 'aradan dönene küçük plan'); await w.context().close();
  MOCK.db.profiles = MOCK.db.profiles.filter((x) => !x.username.startsWith('gun.')); MOCK.db.assignments = MOCK.db.assignments.filter((x) => x.id !== 'gunodev');
}
step('Günlük Takip (antrenör): gün, hafta, öğrenci; kazanılan/kaybedilen puan, Lichess maçları');
{
  const need = (ok, what) => { if (!ok) errors.push('GÜNLÜK TAKİP: ' + what); };
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const noon = (n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 0, 5).getTime(), key = (n) => { const x = new Date(noon(n)); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; };
  const add = (u, name, days, history, lichess) => { const id = MOCK.addUser(u, 'testsifre123', { role: 'student', display_name: name, coach_id: MOCK.db.profiles[0].id, group_name: 'Takip' });
    MOCK.db.kv.push({ user_id: id, key: 'profile', value: { ratings: { puzzles: { r: 1500, rd: 60, history }, gtm: { r: 1500, rd: 350, history: [] } } } });
    MOCK.db.reports.push({ student_id: id, updated_at: new Date().toISOString(), report: { format: 'koroglu-rapor', v: 1, student: { id, name }, createdAt: Date.now(), ratings: { puzzles: { r: 1500, rd: 60, history: [] }, gtm: { r: 1500, rd: 350, history: [] } }, puzzles: { total: 0, rated: 0, ok: 0, last7: 0, last7ok: 0, themes: [], weakest: [], reviewDue: 0, reviewTotal: 0, graduated: 0 }, openings: [], gtm: { games: [], played: 0 }, play: { w: 0, d: 0, l: 0, total: 0, recent: [] }, activity: { days, streak: { current: 0, best: 0 }, goal: null }, points: { total: 0, by: {} }, assignments: [], badges: {}, exams: {}, videos: {}, endgame: {}, lichess: lichess ? { username: lichess, perfs: {} } : null } }); };
  add('takip.bir', 'Takip Bir', [{ key: key(-1), puzzles: 8 }, { key: key(0), puzzles: 20, reviews: 4, strategy: 3, playGames: 1 }], [[noon(-1), 1600], [noon(0), 1620], [noon(0) + 1, 1590], [noon(0) + 2, 1602]], 'TakipBir');
  add('takip.iki', 'Takip İki', [{ key: key(-1), puzzles: 5 }], [], null);
  const g = (t, r, diff, winner) => ({ id: 'g' + t, rated: true, perf: 'rapid', speed: 'rapid', createdAt: t, status: 'mate', winner, players: { white: { user: { name: 'TakipBir', id: 'takipbir' }, rating: r, ratingDiff: diff }, black: { user: { name: 'X', id: 'x' }, rating: 1800, ratingDiff: -diff } } });
  const c = await newPage({ width: 390, height: 844 }); let asked = 0;
  await c.route('https://lichess.org/api/games/user/**', (r) => { const mine = /TakipBir/.test(r.request().url()); if (mine) asked++; r.fulfill({ status: 200, contentType: 'application/x-ndjson', headers: { 'access-control-allow-origin': '*' }, body: mine ? [g(noon(0), 1800, 9, 'white'), g(noon(0) + 60e3, 1809, -7, 'black'), g(noon(-1), 1792, 8, 'white')].map((x) => JSON.stringify(x)).join('\n') : '' }); });
  await c.goto(URL); await c.waitForTimeout(1200);
  await c.fill('input[placeholder="Kullanıcı adı"]', MOCK.db.profiles[0].username); await c.fill('input[placeholder="Şifre"]', 'testsifre123'); await c.click('button:has-text("Giriş yap")'); await c.waitForSelector('.home', { timeout: 20000 });
  await nav(c, 'Günlük Takip'); await c.waitForSelector('.dp-cards', { timeout: 20000 }); await c.waitForTimeout(2500);
  const card = (await c.locator('.dp-card:has-text("Takip Bir")').textContent()).replace(/\s+/g, ' '); console.log('  gün:', card);
  need(/1600 → 1602 ▲ \+2/.test(card), 'günün puan değişimi'); need(/24 soru · puanlı: 2 doğru, 1 yanlış/.test(card), 'soru sayısı'); need(/\+32 kazandı · −30 kaybetti/.test(card), 'kazanılan ve kaybedilen'); need(/2 maç · 1 galibiyet, 0 beraberlik, 1 mağlubiyet/.test(card) && /Rapid 1802 ▲ \+2/.test(card), 'Lichess maçları');
  need(/Takip/.test(await c.locator('.dp-off').textContent()), 'çalışmayan listesi'); await shot(c, '64-gunluk-gun');
  await c.click('.dp-nav button[title="Önceki"]'); await c.waitForTimeout(500); need(/Dün · /.test(await c.locator('.dp-nav').textContent()) && /Takip İki/.test(await c.locator('.dp-cards').textContent()), 'önceki gün'); need(/1500 → 1600/.test(await c.locator('.dp-card:has-text("Takip Bir")').textContent()), 'dünün puanı');
  await c.click('.dp-nav button[title="Sonraki"]'); await c.click('.dp-bar button:has-text("Hafta")'); await c.waitForSelector('.dp-week'); await c.waitForTimeout(400); console.log('  hafta:', (await c.locator('.dp-week tr:has-text("Takip Bir")').textContent()).replace(/\s+/g, ' ')); await shot(c, '65-gunluk-hafta');
  await c.click('.dp-week button:has-text("Takip Bir")'); await c.waitForSelector('.dp-student'); await c.waitForTimeout(500); console.log('  öğrenci:', (await c.locator('.dp-card.static').textContent()).replace(/\s+/g, ' ')); need((await c.locator('.dp-student tbody tr').count()) === 14, '14 gün'); need(/2\/14 gün çalıştı · 32 soru · 3 maç/.test(await c.locator('.dp-card.static').textContent()), 'dönem toplamı'); await shot(c, '66-gunluk-ogrenci');
  need(asked === 1, 'gezinirken Lichess\'e yeniden sorulmamalı: ' + asked); need(!/null|undefined|NaN/.test(await c.locator('.module-body').textContent()), 'bozuk yazı');
  await c.context().close();
  MOCK.db.profiles = MOCK.db.profiles.filter((x) => !x.username.startsWith('takip.')); 
}
step('veli linki: hoca oluşturur, veli şifresiz görür; bitmemiş dersin notu gizli; yenileyince eski link ölür');
{
  const need = (ok, what) => { if (!ok) errors.push('VELİ LİNKİ: ' + what); };
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const key = (n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; };
  const coach = MOCK.db.profiles[0], keep = { s: MOCK.db.sessions, a: MOCK.db.attendance, n: MOCK.db.session_notes };
  const sid = MOCK.addUser('veli.cocuk', 'testsifre123', { role: 'student', display_name: 'Velili Soyadgizli', coach_id: coach.id, group_name: 'Veli' });
  MOCK.db.kv.push({ user_id: sid, key: 'activity', value: { days: { [key(0)]: { puzzles: 14 } } } });
  const ses = (id, n, o) => ({ id, academy_id: coach.id, class_id: null, date: key(n), start_time: '16:00:00', duration_min: 60, title: 'Ders', coach_ids: [coach.id], student_ids: [sid], status: 'planned', makeup: false, topic: null, note: null, next_plan: null, critical: null, finished_at: null, ...o });
  MOCK.db.sessions = [...keep.s, ses('v1', 0, { note: 'GİZLİ TASLAK NOT' }), ses('v2', -2, { topic: 'Çatal', note: 'At çatalı çalıştık <b>x</b>', next_plan: 'Açmaz', critical: { fen: '4k3/8/8/3N4/8/8/8/4K3 w - - 0 1', comment: 'Beyaz çatal atar' }, finished_at: new Date().toISOString() }), ses('v3', -5, {})];
  MOCK.db.attendance = [...keep.a, { session_id: 'v1', student_id: sid, status: 'geldi' }, { session_id: 'v2', student_id: sid, status: 'geldi' }, { session_id: 'v3', student_id: sid, status: 'gelmedi' }]; MOCK.db.session_notes = [...keep.n, { session_id: 'v2', student_id: sid, note: 'Çok dikkatliydi' }];
  const c = await newPage({ width: 390, height: 844 });
  await c.goto(URL); await c.waitForTimeout(1200); await c.fill('input[placeholder="Kullanıcı adı"]', coach.username); await c.fill('input[placeholder="Şifre"]', 'testsifre123'); await c.click('button:has-text("Giriş yap")'); await c.waitForSelector('.home', { timeout: 20000 });
  await nav(c, 'Antrenör'); await c.click('button:has-text("Hesaplar")'); await c.click('button:has-text("Veli linkleri")'); await c.waitForSelector('.modal .lr-share-row'); await c.waitForTimeout(400);
  const row = c.locator('.modal .lr-share-row:has-text("Velili Soyadgizli")'); await row.locator('button:has-text("Link oluştur")').click(); await row.locator('a:has-text("WhatsApp")').waitFor({ timeout: 8000 });
  const href = await row.locator('a:has-text("Gör")').getAttribute('href'); const wa = decodeURIComponent(await row.locator('a:has-text("WhatsApp")').getAttribute('href'));
  need(/#veli=[0-9a-f]{32}$/.test(href) && wa.includes(href) && !/Soyadgizli/.test(wa), 'link ve mesaj'); await shot(c, '68-veli-linkleri');
  const v = await newPage({ width: 390, height: 844 }); await v.goto(href); await v.waitForSelector('.pv-lesson', { timeout: 15000 });
  const t = (await v.locator('.pv-page').textContent()).replace(/\s+/g, ' '); console.log('  veli:', t.slice(0, 620));
  need(/Velili/.test(t) && !/Soyadgizli/.test(t), 'yalnız ilk ad'); need(/1 gün çalıştı · 14 bulmaca/.test(t), 'haftalık çalışma'); need(/At çatalı çalıştık <b>x<\/b>/.test(t) && /Çok dikkatliydi/.test(t) && /Beyaz çatal atar/.test(t) && /Açmaz/.test(t), 'bitmiş ders raporu'); need(!/GİZLİ TASLAK/.test(t) && (t.match(/birazdan eklenecek/g) || []).length === 1, 'bitmemiş dersin notu görünmemeli'); need(!/null|undefined/.test(t), 'bozuk yazı'); need(/3 dersin 2 tanesine katıldı/.test(t) && /Katılmadı/.test(t), 'yoklama'); need(!(await v.locator('input').count()), 'giriş istememeli');
  await v.screenshot({ path: `${OUT}/69-veli-sayfasi.png` }); await v.mouse.move(195, 500); await v.mouse.wheel(0, 4000); await v.waitForTimeout(500); // the page must scroll to its end
  const end = await v.locator('.pv-foot').boundingBox(); console.log('  sayfa sonu görünüyor:', !!end && end.y + end.height <= 844); need(end && end.y + end.height <= 844, 'sayfa aşağı kaymalı'); await v.screenshot({ path: `${OUT}/70-veli-sonu.png` });
  await row.locator('button:has-text("Yenile")').click(); await c.locator('.modal button:text-is("Yenile")').last().click(); await c.waitForTimeout(1500); const href2 = await row.locator('a:has-text("Gör")').getAttribute('href'); need(href2 !== href, 'yeni link');
  await v.reload(); await v.waitForSelector('text=Bu link geçerli değil', { timeout: 10000 }); await v.goto(href2); await v.waitForSelector('.pv-lesson', { timeout: 15000 }); console.log('  eski link kapandı, yenisi açılıyor');
  await v.context().close(); await c.context().close();
  MOCK.db.sessions = keep.s; MOCK.db.attendance = keep.a; MOCK.db.session_notes = keep.n; MOCK.db.profiles = MOCK.db.profiles.filter((x) => x.username !== 'veli.cocuk');
}
step('bildirim tetikleri');
const kinds = MOCK.pushes.filter((b) => b.action === 'gonder').map((b) => b.title + ' → ' + b.ids.length);
console.log('  gönderilen bildirimler:', kinds.join(' | '));
console.log('  uyarılar paneli (antrenör ana sayfa):', await (async () => { await nav(c, 'Ana Sayfa'); await c.waitForTimeout(2500); await shot(c, '36-uyarilar'); return (await c.locator('.alerts-panel').textContent().catch(() => 'yok')).replace(/\s+/g, ' ').slice(0, 300); })());

console.log('\nHATALAR:', errors.length ? errors.join('\n') : 'yok');
await browser.close();
