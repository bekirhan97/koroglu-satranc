import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Every h('…') tag must give createElement a valid element name. New Chrome accepts almost anything,
// older Safari (iPad, Safari 16) throws "InvalidCharacterError" — e.g. h('datalist#x') once broke "Maç ekle".
const roots = ['src/renderer', 'web/src'];
const files = [];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
roots.forEach(walk);

test('h() etiket adları her tarayıcıda geçerli', () => {
  const bad = [];
  let n = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bh\('([^']*)'/g)) {
      n++;
      const name = m[1].split(/(?=[.#])/)[0];
      if (/^[.#]/.test(name) || name === '') continue;
      if (!/^[a-z][a-z0-9-]*$/.test(name)) bad.push(`${f}: h('${m[1]}')`);
    }
  }
  assert.ok(n > 500, 'h() çağrıları bulunamadı');
  assert.deepEqual(bad, []);
});

test('h(): sınıf ve kimlik ayrıştırma', async () => {
  const made = [];
  globalThis.document = { createElement: (name) => { if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('InvalidCharacterError: ' + name); const el = { tag: name, id: '', className: '', append() {}, setAttribute() {}, addEventListener() {}, style: {} }; made.push(el); return el; }, createTextNode: (t) => ({ t }) };
  globalThis.Node = class {};
  const { h } = await import('../src/renderer/core/dom.js');
  const a = h('datalist#tg-opps');
  assert.equal(a.tag, 'datalist'); assert.equal(a.id, 'tg-opps'); assert.equal(a.className, '');
  const b = h('button.btn.small');
  assert.equal(b.tag, 'button'); assert.equal(b.className, 'btn small'); assert.equal(b.id, '');
  const c = h('.only-class');
  assert.equal(c.tag, 'div'); assert.equal(c.className, 'only-class');
  const d = h('div#x.a.b');
  assert.equal(d.id, 'x'); assert.equal(d.className, 'a b');
});
