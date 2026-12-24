// The page where a document is written. Left: the form. Right: the real pages.
import { KINDS, LANGS } from './kinds.js';
import { SAMPLES } from './samples.js';
import { addUp, money, newCode, sha256, today, fileName } from './core.js';
import { summary } from './build.js';
import { preview, pdf, readImage } from './make.js';
import { missingLetters } from './glyphs.js';
import * as store from './store.js';
import { canPickFolder, pickFolder, folderReady, saveInFolder, saveToDrive, download } from './save.js';
import { api } from './api.js';
import { esc, icon, toast, fail, popup, ask, copyRow } from './ui.js';

const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return today(d); };

/** A new document with its own number. */
export async function newDocument(kind, app, from = null) {
  const s = app.settings;
  const year = new Date().getFullYear();
  const key = `${kind}-${year}`;
  s.counters[key] = (s.counters[key] || 0) + 1;
  await app.saveSettings();
  const own = {
    number: `${KINDS[kind].prefix}-${year}-${String(s.counters[key]).padStart(3, '0')}`, date: today(),
    ...(kind === 'quotation' ? { validUntil: plusDays(30) } : {}), ...(kind === 'invoice' ? { payBefore: plusDays(15) } : {}),
  };
  const first = { gst: 'none', discountKind: 'percent', discount: '', useSignature: true, items: ['quotation', 'invoice', 'proposal'].includes(kind) ? [{ name: '', about: '', qty: '1', rate: '' }] : [], features: kind === 'brochure' ? [{ name: '', about: '' }] : [], ...(kind === 'certificate' ? { heading: 'Certificate of completion' } : {}), ...(kind === 'report' ? { contents: true } : {}) };
  const now = Date.now();
  const doc = { id: crypto.randomUUID(), kind, lang: from?.lang || s.lang, style: from?.style || s.style, productId: from?.productId || (await store.get('lastProduct')) || app.products[0]?.id, picture: from?.picture || null, qr: from?.qr ?? true, fields: { ...first, ...(from ? structuredClone(from.fields) : {}), ...own }, created: now, updated: now };
  await app.saveDoc(doc);
  return doc;
}
export const productOf = (doc, app) => app.products.find((p) => p.id === doc.productId) || { id: '', name: app.settings.company.name, line: '', color: '#1d56d8', link: '', logo: null };

const F = (label, key, { type = 'text', area = false, big = false, place = '', extra = '', max = 300 } = {}) => (f) => `<div class="field"><label for="f-${key}">${label}</label>${area ? `<textarea id="f-${key}" data-f="${key}" class="${big ? 'big' : ''}" maxlength="${big ? 200000 : 2000}" placeholder="${esc(place)}">${esc(f[key])}</textarea>` : `<input id="f-${key}" data-f="${key}" type="${type}" value="${esc(f[key])}" maxlength="${max}" placeholder="${esc(place)}" autocomplete="off" ${extra} />`}</div>`;
const C = (label, key, small = '') => (f) => `<label class="check"><input type="checkbox" data-f="${key}" ${f[key] ? 'checked' : ''} /><span>${label}${small ? `<small>${small}</small>` : ''}</span></label>`;
const pair = (...x) => (f) => `<div class="pair">${x.map((g) => g(f)).join('')}</div>`;
const group = (title, ...x) => (f) => `<section class="group"><h2>${title}</h2>${x.map((g) => g(f)).join('')}</section>`;
const MARKS = '<details class="marks"><summary>How to make headings, lists and tables</summary><pre># Big heading\n## Small heading\n- A point\n1. A numbered step\n**important words**\n&gt; A note in a box\n| Name | Price |\n| Tea | 20 |\n[picture]   puts your picture here\n---   starts a new page</pre></details>';

const number = pair(F('Number', 'number', { max: 60 }), F('Date', 'date', { type: 'date' }));
const customer = group('Who it is for', F('Name', 'toName', { place: 'Person or company', extra: 'list="people"' }), F('Address', 'toAddress', { area: true }), pair(F('Phone', 'toPhone', { max: 40 }), F('GSTIN, if they have one', 'toGstin', { max: 15 })));
const itemsBox = () => '<div id="items"></div><button type="button" class="btn btn-sm" data-add="items">' + icon('plus', 15) + ' Add an item</button>';
const prices = (f) => `<div class="pair" style="margin-top:16px"><div class="field"><label for="f-gst">GST</label><select id="f-gst" data-f="gst"><option value="none">No GST</option><option value="same">Same state (CGST + SGST)</option><option value="other">Other state (IGST)</option></select></div><div class="field"><label for="f-discount">Discount</label><div style="display:flex;gap:6px"><input id="f-discount" data-f="discount" inputmode="decimal" value="${esc(f.discount)}" placeholder="0" maxlength="12" /><select data-f="discountKind" aria-label="Kind of discount" style="width:74px"><option value="percent">%</option><option value="amount">₹</option></select></div></div></div>${C('Round to full rupees', 'round')(f)}<p class="help" id="total"></p>`;
const text = (label, title = 'Text') => group(title, F(label, 'text', { area: true, big: true }), () => MARKS);
const cover = group('First page', F('Title', 'title', { max: 120 }), F('Second line, in colour', 'mark', { max: 120 }), F('Short text', 'intro', { area: true }));
const picture = () => '<section class="group"><h2>Picture</h2><div id="picture"></div></section>';

const FORMS = {
  quotation: [number, F('Valid until', 'validUntil', { type: 'date' }), customer, group('Items', itemsBox, prices), text('Terms or notes', 'Good to know')],
  invoice: [number, F('Pay before', 'payBefore', { type: 'date' }), customer, group('Items', itemsBox, prices, C('Show how to pay', 'showPayment', 'UPI and bank from your settings')), text('Notes', 'Good to know')],
  receipt: [number, customer, group('Payment', pair(F('Amount in ₹', 'paid', { extra: 'inputmode="decimal"', max: 15 }), F('Paid by', 'paidBy', { place: 'UPI, cash, bank', max: 60 })), F('For what', 'forWhat', { place: 'Course fee, 2 days' })), text('Notes', 'More')],
  proposal: [number, F('Who it is for', 'toName', { extra: 'list="people"' }), cover, text('Your proposal'), group('Price, if you want it', itemsBox, prices), picture, C('Add a page with the contents', 'contents')],
  brochure: [number, group('Top part', F('Title', 'title', { max: 80 }), F('Second line, in colour', 'mark', { max: 80 }), F('Short text', 'intro', { area: true })), picture, () => `<section class="group"><h2>Good points</h2><div id="features"></div><button type="button" class="btn btn-sm" data-add="features">${icon('plus', 15)} Add a point</button></section>`],
  letter: [number, group('Who it is for', F('Name', 'toName', { extra: 'list="people"' }), F('Address', 'toAddress', { area: true })), group('Letter', F('Subject', 'subject'), F('Text', 'text', { area: true, big: true }), () => MARKS)],
  certificate: [number, F('Heading', 'heading', { max: 100 }), F('Name of the person', 'toName', { extra: 'list="people"' }), F('Line before the name', 'before', { place: 'This is to certify that' }), F('What they did', 'after', { area: true }), F('Second person who signs, if any', 'signer2', { place: 'Name, position' })],
  report: [number, cover, text('Your report'), picture, C('Add a page with the contents', 'contents')],
};

export async function makerPage(root, id, app) {
  const doc = await store.getDoc(id);
  if (!doc) { root.innerHTML = '<main class="wide"><p class="empty">This document is not on this computer.</p></main>'; return () => {}; }
  const f = doc.fields;
  if (f.showPayment === undefined) f.showPayment = true;
  const K = KINDS[doc.kind];
  const people = new Map();
  for (const d of await store.allDocs()) if (d.id !== id && d.fields.toName && !people.has(d.fields.toName)) people.set(d.fields.toName, d.fields);

  root.innerHTML = `
    <div class="maker" data-tab="edit">
      <div class="maker-tabs" role="group" aria-label="View"><button type="button" class="active" data-tab="edit">Write</button><button type="button" data-tab="view">Pages</button></div>
      <form class="maker-form" autocomplete="off">
        <h1 style="font-size:23px;margin-bottom:14px">${esc(K.name)}</h1>
        <div id="hint"></div>
        <div class="field"><label for="d-product">Product</label><select id="d-product" data-d="productId">${app.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>
        <div class="pair"><div class="field"><label for="d-lang">Language of the fixed words</label><select id="d-lang" data-d="lang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="field"><label for="d-style">Look</label><select id="d-style" data-d="style"><option value="navy">Dark blue</option><option value="light">White, needs less ink</option></select></div></div>
        ${FORMS[doc.kind].map((g) => g(f)).join('')}
        <section class="group"><h2>Safety and signature</h2>
          <label class="check"><input type="checkbox" data-d="qr" ${doc.qr ? 'checked' : ''} /><span>QR code to check if it is real<small>Anybody can scan it and see the name, date and amount</small></span></label>
          ${doc.kind === 'brochure' ? '' : C('Put my signature', 'useSignature', app.settings.company.signature ? '' : 'You can draw it one time in Settings')(f)}
          <div class="field"><label for="f-watermark">Big light word across the page</label><input id="f-watermark" data-f="watermark" list="marks" maxlength="20" value="${esc(f.watermark)}" placeholder="Nothing" /></div>
        </section>
        <datalist id="people">${[...people.keys()].map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist><datalist id="marks"><option value="DRAFT"></option><option value="CONFIDENTIAL"></option><option value="COPY"></option></datalist>
      </form>
      <section class="maker-view" aria-label="Pages">
        <div class="maker-bar"><span class="grow" id="state" role="status">Starting…</span><button type="button" class="btn btn-primary" id="save">${icon('download', 16)} Save PDF</button></div>
        <div class="sheets" id="sheets" tabindex="0"><p class="loading">Making the pages… The first time takes a few seconds.</p></div>
      </section>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const form = $('.maker-form');
  form.addEventListener('submit', (e) => e.preventDefault());
  root.querySelectorAll('select[data-d]').forEach((s) => { s.value = doc[s.dataset.d]; if (s.selectedIndex < 0) s.selectedIndex = 0; });
  root.querySelectorAll('select[data-f]').forEach((s) => { s.value = f[s.dataset.f]; });

  // ---------- Lists: items and good points ----------
  function drawItems() {
    const box = $('#items');
    if (!box) return;
    box.innerHTML = f.items.map((it, i) => `<div class="line-item"><button type="button" class="btn-icon" data-drop="items" data-i="${i}" aria-label="Remove item ${i + 1}">${icon('trash', 15)}</button>
      <div class="field" style="padding-right:34px"><input data-l="items" data-i="${i}" data-k="name" value="${esc(it.name)}" placeholder="Item ${i + 1}" aria-label="Name of item ${i + 1}" maxlength="200" /></div>
      <div class="field"><input data-l="items" data-i="${i}" data-k="about" value="${esc(it.about)}" placeholder="More about it, if needed" aria-label="More about item ${i + 1}" maxlength="400" /></div>
      <div class="${f.gst === 'none' ? 'pair' : 'pair three-gst'}"><div class="field"><label>Qty<input data-l="items" data-i="${i}" data-k="qty" value="${esc(it.qty)}" inputmode="decimal" maxlength="12" /></label></div><div class="field"><label>Rate ₹<input data-l="items" data-i="${i}" data-k="rate" value="${esc(it.rate)}" inputmode="decimal" maxlength="15" /></label></div>
      ${f.gst === 'none' ? '' : `<div class="field"><label>GST %<select data-l="items" data-i="${i}" data-k="gst">${['0', '5', '12', '18', '28', '40'].map((g) => `<option ${String(it.gst ?? '18') === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label></div><div class="field"><label>HSN / SAC<input data-l="items" data-i="${i}" data-k="hsn" value="${esc(it.hsn)}" maxlength="10" /></label></div>`}</div><p class="sum-of" data-sum="${i}"></p></div>`).join('');
    sums();
  }
  function sums() {
    if (!$('#total')) return;
    const a = addUp(f.items, f);
    a.rows.forEach((r, i) => { const el = root.querySelector(`[data-sum="${i}"]`); if (el) el.textContent = money(r.amount); });
    $('#total').innerHTML = `To pay: <strong>${money(a.toPay)}</strong>`;
  }
  function drawFeatures() {
    const box = $('#features');
    if (box) box.innerHTML = f.features.map((it, i) => `<div class="line-item"><button type="button" class="btn-icon" data-drop="features" data-i="${i}" aria-label="Remove point ${i + 1}">${icon('trash', 15)}</button><div class="field" style="padding-right:34px"><input data-l="features" data-i="${i}" data-k="name" value="${esc(it.name)}" placeholder="Point ${i + 1}" aria-label="Point ${i + 1}" maxlength="80" /></div><div class="field"><input data-l="features" data-i="${i}" data-k="about" value="${esc(it.about)}" placeholder="One short sentence" aria-label="About point ${i + 1}" maxlength="200" /></div></div>`).join('');
    const add = root.querySelector('[data-add="features"]');
    if (add) add.hidden = f.features.length >= 9;
  }
  function drawPicture() {
    const box = $('#picture');
    if (box) box.innerHTML = `${doc.picture ? `<img class="thumb" src="${esc(doc.picture)}" alt="Your picture" />` : ''}<div style="display:flex;gap:8px;margin:8px 0 4px"><label class="btn btn-sm">${doc.picture ? 'Change' : 'Choose a picture'}<input type="file" id="pic" accept="image/png,image/jpeg,image/webp,image/svg+xml" class="sr-only" /></label>${doc.picture ? '<button type="button" class="btn btn-sm" id="pic-off">Remove</button>' : ''}</div>${doc.kind !== 'brochure' ? '<p class="help">Write [picture] on its own line in the text, where it should be.</p>' : ''}`;
  }
  function drawHint() {
    const empty = !['toName', 'title', 'text', 'subject'].some((k) => String(f[k] || '').trim()) && !f.items.some((i) => i.name) && !f.features.some((i) => i.name);
    $('#hint').innerHTML = empty ? '<div class="card" style="padding:12px 14px;margin-bottom:16px"><p class="help" style="margin-bottom:8px">First time? See a finished one, then write over it.</p><button type="button" class="btn btn-sm" id="example">Fill in an example</button></div>' : '';
  }

  // ---------- Preview ----------
  let timer; let busy = false; let again = false; let gone = false; let picUrl;
  const info = (verify) => ({ product: productOf(doc, app), company: app.settings.company, verify });
  const later = () => { clearTimeout(timer); timer = setTimeout(draw, 350); $('#sheets').classList.add('is-old'); };
  async function draw() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      const out = await preview(doc, info(doc.qr ? { origin: location.origin, code: '0000-0000-0000-0000' } : null));
      if (gone) return;
      const url = URL.createObjectURL(new Blob([out.svg], { type: 'image/svg+xml' }));
      const box = $('#sheets');
      const at = box.scrollTop;
      const shown = document.createDocumentFragment();
      out.pages.forEach((p, i) => {
        const s = document.createElement('div');
        s.className = 'sheet';
        s.style.cssText = `aspect-ratio:${p.width}/${p.height};max-width:${p.width > p.height ? 1000 : 780}px`;
        const img = Object.assign(new Image(), { src: url, alt: `Page ${i + 1} of ${out.pages.length}` });
        img.style.top = `${(-p.top / p.height) * 100}%`;
        s.append(img);
        shown.append(s);
      });
      await shown.querySelector('img')?.decode().catch(() => { throw new Error('The preview could not be shown. Saving the PDF still works.'); });
      if (gone) return;
      box.replaceChildren(shown);
      box.scrollTop = at;
      box.classList.remove('is-old');
      if (picUrl) URL.revokeObjectURL(picUrl);
      picUrl = url;
      const odd = missingLetters(JSON.stringify([f, productOf(doc, app).name, app.settings.company.name, app.settings.company.address]));
      $('#state').textContent = odd.length ? `These letters cannot be shown in the PDF: ${odd.slice(0, 8).join(' ')}` : `${out.pages.length} ${out.pages.length === 1 ? 'page' : 'pages'}. Saved in Cloudflare.`;
      $('#state').style.color = odd.length ? 'var(--danger)' : '';
    } catch (err) {
      if (!gone) { $('#state').textContent = err.message; $('#sheets .loading')?.replaceChildren('The pages could not be made. Please open this page again.'); }
    } finally {
      busy = false;
      if (again && !gone) { again = false; draw(); }
    }
  }
  let keep;
  function changed() {
    doc.updated = Date.now();
    clearTimeout(keep);
    keep = setTimeout(() => app.saveDoc(doc).catch(() => {}), 400);
    drawHint();
    later();
  }

  form.addEventListener('input', (e) => {
    const t = e.target;
    const v = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.f) {
      const k = t.dataset.f;
      f[k] = v;
      if (k === 'toName' && people.has(v)) for (const x of ['toAddress', 'toPhone', 'toGstin']) if (!f[x] && $(`#f-${x}`)) { f[x] = people.get(v)[x] || ''; $(`#f-${x}`).value = f[x]; }
      if (k === 'gst') { if (v !== 'none') f.items.forEach((i) => { i.gst ??= '18'; }); drawItems(); }
      sums();
    } else if (t.dataset.d) {
      doc[t.dataset.d] = v;
      if (t.dataset.d === 'productId') app.setPref('lastProduct', v);
    } else if (t.dataset.l) { f[t.dataset.l][t.dataset.i][t.dataset.k] = v; sums(); } else return;
    changed();
  });
  form.addEventListener('change', async (e) => {
    if (e.target.id !== 'pic') return;
    try { doc.picture = await readImage(e.target.files[0]); drawPicture(); changed(); } catch (err) { fail(err); }
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.add) {
      f[b.dataset.add].push(b.dataset.add === 'items' ? { name: '', about: '', qty: '1', rate: '', ...(f.gst !== 'none' ? { gst: '18' } : {}) } : { name: '', about: '' });
      drawItems(); drawFeatures(); changed();
      root.querySelector(`[data-l="${b.dataset.add}"][data-i="${f[b.dataset.add].length - 1}"]`)?.focus();
    } else if (b.dataset.drop) { f[b.dataset.drop].splice(Number(b.dataset.i), 1); drawItems(); drawFeatures(); changed(); } else if (b.id === 'pic-off') { doc.picture = null; drawPicture(); changed(); } else if (b.id === 'example') {
      Object.assign(f, structuredClone(SAMPLES[doc.kind]));
      if (doc.kind === 'invoice') f.gst = 'same';
      app.saveDoc(doc).then(() => app.go(`/make/${doc.id}`, true));
    }
  });
  root.querySelector('.maker-tabs').addEventListener('click', (e) => {
    const t = e.target.dataset.tab;
    if (!t) return;
    $('.maker').dataset.tab = t;
    root.querySelectorAll('.maker-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  });

  // ---------- Save ----------
  $('#save').onclick = async () => {
    const sum = summary(doc);
    const names = [sum.name, ...f.items.map((i) => i.name)];
    if (names.includes('Sri Traders') || names.includes('Orion Public School')) if (!await ask('This still has example text', 'The example name is still in the document. Save it anyway?', 'Save anyway')) return;
    await app.checkStatus();
    const s = app.settings;
    const folder = await store.get('folder').catch(() => null);
    const product = productOf(doc, app);
    const name = fileName([K.name, sum.number, sum.name || (K.public ? product.name : '')].filter(Boolean).join(' '));
    const drive = Boolean(s.drive.url && s.drive.key);
    const local = /^(localhost|127\.|\[)/.test(location.hostname);
    const d = popup({
      title: 'Save PDF',
      body: `<div class="field"><label for="s-name">Name of the file</label><input id="s-name" value="${esc(name)}" maxlength="110" /></div>
        <label class="check"><input type="checkbox" id="s-here" checked /><span>On this computer<small id="s-where">${folder ? `In your folder “${esc(folder.name)}”` : 'In your downloads'}</small></span></label>
        ${canPickFolder ? `<p style="margin:-4px 0 14px 27px"><button type="button" class="btn btn-sm" id="s-folder">${icon('folder', 15)} ${folder ? 'Other folder' : 'Choose a folder'}</button></p>` : ''}
        <label class="check"><input type="checkbox" id="s-drive" ${drive ? '' : 'disabled'} ${drive && await store.get('useDrive') ? 'checked' : ''} /><span>In Google Drive<small>${drive ? '' : 'Set it up one time in <a href="/settings#drive">Settings</a>'}</small></span></label>
        <div class="field" id="s-who" ${drive ? '' : 'hidden'} style="margin-left:27px">${K.private ? '<p class="help">Goes to the folder AKVL Private. Papers with prices never get a public link.</p>' : `<select id="s-public" aria-label="Who can open it"><option value="">Only me (AKVL Private)</option><option value="1" ${K.public ? 'selected' : ''}>Anyone with the link (AKVL Public)</option></select>`}</div>
        ${doc.qr ? `<p class="help">${!app.status.ready ? `<span style="color:var(--danger)">The QR code needs one setting in Cloudflare first (PASSCODE). Without it, take away the tick at “QR code”.</span>` : local ? '<span style="color:var(--danger)">You are on a test address. The QR code will only work on this computer.</span>' : doc.sent?.code ? 'You saved this before. The new PDF gets a new QR code, and the old one is marked as cancelled.' : 'The QR code goes in your list, so people can check it.'}</p>` : ''}`,
      foot: `<button type="button" class="btn" data-close>Go back</button><button type="button" class="btn btn-primary" id="s-go">${icon('download', 16)} Save</button>`,
    });
    const q = (x) => d.querySelector(x);
    if (q('#s-folder')) q('#s-folder').onclick = async () => { try { const h = await pickFolder(); q('#s-where').textContent = `In your folder “${h.name}”`; q('#s-here').checked = true; } catch (e) { if (e.name !== 'AbortError') fail(e); } };
    q('#s-go').onclick = async () => {
      const here = q('#s-here').checked;
      const inDrive = q('#s-drive').checked;
      if (!here && !inDrive) { toast('Choose where to save it', 'error'); return; }
      const go = q('#s-go');
      const isPublic = !K.private && Boolean(q('#s-public')?.value);
      const file = fileName(q('#s-name').value || name);
      go.disabled = true;
      go.textContent = 'Saving…';
      try {
        const handle = here ? await folderReady() : null; // first, while the click still counts
        if (doc.qr) {
          if (!app.status.ready) throw new Error('Add the secret PASSCODE in Cloudflare first, or take away the tick at “QR code”.');
          if (!app.status.signedIn && !await app.askPasscode()) { go.disabled = false; go.textContent = 'Save'; return; }
        }
        const code = doc.qr ? newCode() : null;
        const bytes = await pdf(doc, info(code ? { origin: location.origin, code } : null));
        const hash = await sha256(bytes);
        if (code) {
          const send = (sameNumber) => api('/api/documents', { method: 'POST', body: { code, kind: doc.kind, title: sum.title, number: sum.number, name: sum.name, product: product.name, company: s.company.name, amount: sum.amount, issued: sum.date, validUntil: sum.validUntil, fileHash: hash, sameNumber } });
          try { await send(Boolean(doc.sent?.code)); } catch (err) {
            if (err.code !== 'SAME_NUMBER') throw err;
            if (!await ask('This number is already used', `${err.message}. Save this one too?`, 'Save it too')) { go.disabled = false; go.textContent = 'Save'; return; }
            await send(true);
          }
          if (doc.sent?.code) await api(`/api/documents/${doc.sent.code}`, { method: 'PATCH', body: { status: 'cancelled', reason: 'A newer version was made' } }).catch(() => toast('The old QR code could not be cancelled. Do it under Documents.', 'error'));
        }
        await store.putFile(doc.id, { name: `${file}.pdf`, bytes });
        doc.sent = { at: Date.now(), code, hash, file: `${file}.pdf` };
        doc.updated = Date.now();
        await app.saveDoc(doc).catch(() => {});
        const done = []; const wrong = [];
        if (here) {
          if (handle) { try { done.push(`Saved in your folder “${handle.name}” as ${await saveInFolder(handle, file, bytes)}`); } catch { download(`${file}.pdf`, bytes); done.push('The folder did not work, so it is in your downloads'); } } else { download(`${file}.pdf`, bytes); done.push('Saved in your downloads'); }
        }
        if (inDrive) {
          go.textContent = 'Sending to Google Drive…';
          try {
            const link = await saveToDrive(s.drive, { name: file, bytes, isPublic });
            Object.assign(doc.sent, { link, isPublic });
            await app.saveDoc(doc).catch(() => {});
            if (code) await api(`/api/documents/${code}`, { method: 'PATCH', body: { link } }).catch(() => {});
          } catch (err) { wrong.push(err.message); }
        }
        await app.setPref('useDrive', inDrive);
        d.close();
        ready(doc, bytes, done, wrong);
      } catch (err) { go.disabled = false; go.textContent = 'Save'; fail(err); }
    };
  };
  function ready(saved, bytes, done, wrong) {
    const s = saved.sent;
    const file = new File([bytes], s.file, { type: 'application/pdf' });
    const canShare = Boolean(navigator.canShare?.({ files: [file] }));
    const d = popup({
      title: 'Your PDF is ready',
      body: `${done.map((t) => `<p style="display:flex;gap:8px;margin-bottom:10px;overflow-wrap:anywhere"><span style="color:var(--success)">${icon('check')}</span>${esc(t)}</p>`).join('')}${wrong.map((t) => `<p style="color:var(--danger);margin-bottom:12px">${esc(t)}</p>`).join('')}
        ${s.link ? copyRow(s.isPublic ? 'Google Drive link, anyone can open it' : 'Google Drive link, only for you', s.link) : ''}${s.code ? copyRow('Link to check it', `${location.origin}/v/${s.code}`) : ''}`,
      foot: `${canShare ? `<button type="button" class="btn" id="r-share">${icon('share', 16)} Share</button>` : ''}<button type="button" class="btn" id="r-open">${icon('eye', 16)} Open</button><button type="button" class="btn btn-primary" data-close>Done</button>`,
    });
    d.querySelector('#r-open').onclick = () => { const u = URL.createObjectURL(file); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); };
    if (canShare) d.querySelector('#r-share').onclick = () => navigator.share({ files: [file], title: s.file }).catch(() => {});
  }

  drawItems(); drawFeatures(); drawPicture(); drawHint();
  draw();
  return () => { gone = true; clearTimeout(timer); if (picUrl) URL.revokeObjectURL(picUrl); clearTimeout(keep); app.saveDoc(doc).catch(() => {}); };
}
