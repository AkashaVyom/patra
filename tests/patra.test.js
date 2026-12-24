import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import vm from 'node:vm';
import jsqr from 'jsqr';
import { money, moneyWords, addUp, parseText, newCode, cleanCode, readable, contrast, fileName, sha256 } from '../public/js/core.js';
import { build, coverArt, upiLink, summary } from '../public/js/build.js';
import { KINDS, LABELS } from '../public/js/kinds.js';
import { SAMPLES } from '../public/js/samples.js';
import { missingLetters } from '../public/js/glyphs.js';
import { qrSvg } from '../public/js/qr.js';
import { startEngine } from '../public/engine/engine.js';

const ENGINE = new URL('../public/engine/', import.meta.url);
const engine = await startEngine(async (n) => (n === 'compiler.wasm' ? zlib.gunzipSync(fs.readFileSync(new URL('compiler.wasm.gz', ENGINE))) : fs.readFileSync(new URL(n, ENGINE))));
const company = { name: 'AkashaVyom Labs', address: '1, Orbit Street', phone: '', email: '', signer: 'Pavan', upi: 'akvl@example', bank: '' };
const product = { name: 'Suchi', line: '', color: '#1d56d8' };
const files = (d, light) => ({ '/cover.svg': coverArt(d.color, light), ...(d.verify ? { '/qr.svg': qrSvg(d.verify.url) } : {}), ...(d.payQr ? { '/pay.svg': qrSvg('upi://pay?pa=a@b') } : {}) });

test('money is written the Indian way', () => {
  assert.equal(money(123456789), '₹12,34,567.89');
  assert.equal(money(0), '₹0.00');
  assert.equal(moneyWords(1357000), 'Rupees Thirteen Thousand Five Hundred Seventy Only');
  assert.equal(moneyWords(10000000050), 'Rupees Ten Crore and Fifty Paise Only');
});
test('GST and discount add up', () => {
  const items = [{ qty: '2', rate: '1000', gst: '18' }, { qty: '1', rate: '500', gst: '5' }];
  assert.equal(addUp(items, { gst: 'same' }).toPay, 288500);
  assert.equal(addUp(items, { gst: 'other' }).toPay, 288500);
  const a = addUp(items, { gst: 'same', discount: '10' });
  assert.equal(a.toPay, a.beforeTax + a.taxes.reduce((n, t) => n + t.amount, 0));
  assert.equal(a.toPay, 259650);
  assert.equal(addUp(items, {}).toPay, 250000);
  assert.equal(addUp([{ qty: '1', rate: '99.60' }], { round: true }).toPay, 10000);
});
test('codes: 16 letters, easy to type, never the same', () => {
  const c = newCode();
  assert.match(c, /^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(cleanCode(c.toLowerCase().replaceAll('-', ' ')), c);
  assert.equal(cleanCode('abc'), null);
  assert.equal(new Set(Array.from({ length: 2000 }, () => newCode())).size, 2000);
});
test('file names and colours', () => {
  assert.equal(fileName('Invoice 1/2: "A"  B?'), 'Invoice 1 2 A B');
  assert.ok(contrast(readable('#ffe066'), '#ffffff') >= 4.5);
  assert.match(upiLink(company, 1357000, 'INV 1'), /am=13570\.00&cu=INR&tn=INV%201$/);
  assert.equal(upiLink({ upi: 'wrong', name: 'x' }, 1, ''), '');
});
test('every language has every word, and the fonts have every letter', () => {
  for (const l of Object.values(LABELS)) { assert.deepEqual(Object.keys(l).sort(), Object.keys(LABELS.en).sort()); assert.deepEqual(missingLetters(JSON.stringify(l)), []); }
  assert.deepEqual(missingLetters('₹ తెలుగు हिन्दी é 😀'), ['😀']);
});
for (const kind of Object.keys(KINDS)) {
  test(`${kind}: empty, with an example, in each language and look`, async () => {
    for (const [fields, lang, style] of [[{}, 'en', 'navy'], [SAMPLES[kind], 'en', 'navy'], [SAMPLES[kind], 'te', 'light'], [SAMPLES[kind], 'hi', 'navy']]) {
      const doc = { kind, lang, style, fields: { date: '2026-12-24', number: 'X-1', watermark: 'DRAFT', ...structuredClone(fields) } };
      const d = build(doc, { product, company, verify: { origin: 'https://patra.example', code: newCode() } });
      const pdf = engine.pdf(d, files(d, style === 'light'));
      assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), '%PDF-');
      const p = await engine.preview(d, files(d, style === 'light'));
      assert.ok(p.pages.length > 0);
      assert.ok(!/<script|<foreignObject/.test(p.svg));
      assert.ok(summary(doc).title);
    }
  });
}
test('typed text can never become commands of the engine', () => {
  const bad = '#read("/data.json") $x$ #let a = 1 \\ *b* <x> @y "]) #panic()';
  const d = build({ kind: 'letter', fields: { toName: bad, subject: bad, text: `# ${bad}\n${bad}\n| ${bad} | b |\n- ${bad}` } }, { product: { ...product, name: bad }, company });
  assert.ok(engine.pdf(d, files(d)).length > 1000);
});
test('a very long invoice goes over many pages', async () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ name: `Item ${i + 1}`, about: 'More words about it', qty: '3', rate: '10.10', gst: '18' }));
  const d = build({ kind: 'invoice', lang: 'en', fields: { items, gst: 'other' } }, { product, company });
  assert.ok((await engine.preview(d, files(d))).pages.length > 5);
});
test('a camera can read the QR code, and a changed file has another fingerprint', async () => {
  const url = `https://patra.akashavyomlabs.workers.dev/v/${newCode()}`;
  const svg = qrSvg(url);
  const n = Number(svg.match(/viewBox="0 0 (\d+)/)[1]);
  const k = 6;
  const px = new Uint8ClampedArray((n * k) ** 2 * 4).fill(255);
  for (const [, x, y] of svg.matchAll(/M(\d+) (\d+)h1v1/g)) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { const i = ((y * k + a) * n * k + x * k + b) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
  assert.equal(jsqr(px, n * k, n * k)?.data, url);
  assert.notEqual(await sha256(new Uint8Array([1, 2])), await sha256(new Uint8Array([1, 3])));
});
test('the Google script: checks the passcode, only takes PDFs, only shares the public folder', async () => {
  globalThis.window ??= {};
  const { driveScript } = await import('../public/js/save.js');
  const KEY = 'a-long-test-passcode';
  const made = [];
  const folders = {};
  const folder = (name) => ({ createFile: (f) => { const x = { folder: name, name: f.name, shared: false, setSharing: (a) => { x.shared = a; }, getUrl: () => 'https://drive.google.com/file/d/1/view' }; made.push(x); return x; } });
  const box = vm.createContext({
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { base64Decode: (s) => [...Buffer.from(s, 'base64')].map((b) => (b > 127 ? b - 256 : b)), newBlob: (bytes, type, name) => ({ bytes, type, name }) },
    DriveApp: { Access: { ANYONE_WITH_LINK: 'link' }, Permission: { VIEW: 'view' }, getFoldersByName: (n) => ({ hasNext: () => Boolean(folders[n]), next: () => folders[n] }), createFolder: (n) => (folders[n] = folder(n)) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => t }) },
  });
  vm.runInContext(driveScript(KEY), box);
  const post = (q) => JSON.parse(box.doPost({ postData: { contents: JSON.stringify(q) } }));
  const pdf = Buffer.from(`%PDF-${'x'.repeat(200)}`).toString('base64');
  assert.match(post({ key: 'wrong', folder: 'public', data: pdf }).error, /passcode/);
  assert.match(post({ key: KEY, folder: 'constructor', data: pdf }).error, /folder/);
  assert.match(post({ key: KEY, folder: 'public', data: Buffer.from('<html>'.repeat(50)).toString('base64') }).error, /not a PDF/);
  assert.equal(post({ key: KEY, folder: 'private', test: true }).ok, true);
  assert.equal(made.length, 0);
  assert.match(post({ key: KEY, folder: 'public', name: 'a/b.pdf', data: pdf }).link, /^https:\/\/drive/);
  post({ key: KEY, folder: 'private', name: 'c.pdf', data: pdf });
  assert.deepEqual(made.map((m) => [m.folder, m.name, m.shared]), [['AKVL Public', 'a b.pdf', 'link'], ['AKVL Private', 'c.pdf', false]]);
});
test('Markdown marks', () => {
  assert.deepEqual(parseText('# A\n- b\n- c\n\n1. d\n> n\n---\n[picture]').map((b) => b.t), ['h', 'ul', 'ol', 'note', 'break', 'image']);
});
