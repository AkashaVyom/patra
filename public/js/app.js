import { KINDS } from './kinds.js';
import { cleanCode, sha256, day, today, isColor, contrast } from './core.js';
import { summary, coverArt } from './build.js';
import { readImage } from './make.js';
import * as store from './store.js';
import { download, driveScript, testDrive } from './save.js';
import { api } from './api.js';
import { warmUp } from './engine-client.js';
import { makerPage, newDocument, productOf } from './maker.js';
import { esc, icon, toast, fail, popup, ask, copyRow, agoText } from './ui.js';

const root = document.getElementById('app');
const app = { settings: null, products: [], status: { ready: false, signedIn: false }, statusChecked: false, synced: false };
let leave = () => {};
let turn = 0;
let syncPromise = null;

const handleSyncError = (err) => {
  if (err?.status === 401) {
    app.status.signedIn = false;
    app.status.user = null;
    app.statusChecked = true;
    app.synced = false;
    toast('Your session ended. Please sign in again.', 'error');
    show();
  } else {
    fail(err);
  }
};
app.saveSettings = async () => {
  await store.set('settings', app.settings);
  if (app.status.signedIn) store.syncSettings(app.settings, api).catch(handleSyncError);
};
app.saveProducts = async () => {
  await store.set('products', app.products);
  if (app.status.signedIn) store.syncProducts(app.products, api).catch(handleSyncError);
};
app.saveDoc = async (doc) => {
  await store.putDoc(doc);
  if (app.status.signedIn) store.syncDoc(doc, api).catch(handleSyncError);
};
app.deleteDoc = async (id) => {
  await store.deleteDoc(id);
  if (app.status.signedIn) store.syncDeleteDoc(id, api).catch(handleSyncError);
};
app.setPref = async (key, value) => {
  await store.set(key, value);
  if (app.status.signedIn && (key === 'lastProduct' || key === 'useDrive')) {
    store.syncPrefs({ [key]: value }, api).catch(handleSyncError);
  }
};
app.checkStatus = async () => {
  try { app.status = await api('/api/status'); } catch { app.status = { ready: false, signedIn: false, offline: true }; }
  app.statusChecked = true;
  return app.status;
};
app.signOut = async () => {
  await api('/api/sign-out', { method: 'POST', body: {} }).catch(() => {});
  app.status.signedIn = false;
  app.status.user = null;
  app.statusChecked = true;
  app.synced = false;
  syncPromise = null;
  app.settings = null;
  app.products = [];
  app.go('/', true);
};
app.go = (path, replace = false) => { history[replace ? 'replaceState' : 'pushState'](null, '', path); return show(); };

/** Asks for login credentials. Gives true when signed in. */
app.askPasscode = () => new Promise((done) => {
  const d = popup({
    title: 'Sign in',
    body: '<form id="p-form"><div class="field"><label for="p-user">Email or username</label><input id="p-user" type="text" autocomplete="username" required maxlength="200" placeholder="you@example.com or admin" /></div><div class="field"><label for="p-code">Password</label><input id="p-code" type="password" autocomplete="current-password" required maxlength="200" /></div><p class="help">This browser stays signed in for 30 days.</p></form>',
    foot: '<button type="button" class="btn" data-close>Go back</button><button type="submit" form="p-form" class="btn btn-primary">Sign in</button>',
    onClose: () => done(Boolean(app.status.signedIn)),
  });
  d.querySelector('#p-user').focus();
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/sign-in', { method: 'POST', body: { identifier: d.querySelector('#p-user').value.trim(), password: d.querySelector('#p-code').value } });
      app.status.signedIn = true;
      app.status.user = r.user || null;
      app.statusChecked = true;
      d.close();
    } catch (err) { fail(err); d.querySelector('#p-code').select(); }
  };
});

const NAV = [['/', 'New'], ['/documents', 'Documents'], ['/products', 'Products'], ['/settings', 'Settings']];
function frame(path, outside) {
  const dark = document.documentElement.dataset.theme === 'dark';
  const showNav = !outside && app.status.signedIn;
  root.innerHTML = `
    <header class="site-head navy space-bg"><div class="wide"><a class="brand" href="/"><img src="/logo.svg" alt="" width="28" height="28" />Patra</a>
      ${showNav ? `<nav class="site-nav" aria-label="Main">${NAV.map(([to, n]) => `<a href="${to}" ${path === to || (to === '/' && path.startsWith('/make')) ? 'class="active" aria-current="page"' : ''}>${n}</a>`).join('')}</nav>` : ''}
      <span class="grow"></span>
      ${showNav ? `<button type="button" class="btn-icon" id="signout" title="Sign out" aria-label="Sign out">${icon('logout', 18)}</button>` : ''}
      <button type="button" class="btn-icon" id="theme" aria-label="${dark ? 'Light colours' : 'Dark colours'}">${icon(dark ? 'sun' : 'moon', 18)}</button></div></header>
    <div id="page" style="display:contents"></div>
    ${path.startsWith('/make') ? '' : '<footer class="site-foot"><div class="wide"><span>Patra by AkashaVyom Labs</span><nav><a href="/v">Check a document</a><a href="https://akashavyomlabs.vercel.app" target="_blank" rel="noopener">AkashaVyom Labs</a></nav></div></footer>'}`;
  const signout = document.getElementById('signout');
  if (signout) signout.onclick = () => app.signOut();
  document.getElementById('theme').onclick = (e) => {
    const to = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', to);
    try { localStorage.setItem('patra_theme', to); } catch { /* storage is off */ }
    e.currentTarget.innerHTML = icon(to === 'dark' ? 'sun' : 'moon', 18);
    e.currentTarget.setAttribute('aria-label', to === 'dark' ? 'Light colours' : 'Dark colours');
  };
  return document.getElementById('page');
}

async function show() {
  const mine = ++turn;
  leave();
  leave = () => {};
  const path = location.pathname.replace(/\/+$/, '') || '/';
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const outside = path === '/v' || path.startsWith('/v/');
  if (outside) {
    const page = frame(path, true);
    document.title = 'Check a document | Patra';
    try { await checkPage(page, path.slice(3)); } catch (err) { console.error(err); page.innerHTML = `<main class="wide"><p class="empty">${esc(err.message)}</p></main>`; }
    return;
  }
  // Start loading the PDF engine immediately on editor links, in parallel with auth/data checks.
  if (path.startsWith('/make/')) warmUp();
  try {
    // Only check auth status on initial load or after sign-out/expiry, not on every tab click.
    if (!app.statusChecked || !app.status.signedIn) {
      await app.checkStatus();
      if (mine !== turn) return;
    }
    if (!app.status.signedIn) {
      document.title = 'Sign in | Patra';
      const page = frame(path, false);
      loginPage(page);
      return;
    }
    if (!app.settings) await start();
    if (mine !== turn) return;
    const activePage = frame(path, false);
    if (path === '/') { document.title = 'Patra | AkashaVyom Labs'; await homePage(activePage); } else if (path.startsWith('/make/')) {
      document.title = 'Write | Patra';
      const off = await makerPage(activePage, path.slice(6), app);
      if (mine === turn) leave = off; else off();
      return;
    } else if (path === '/documents') { document.title = 'Documents | Patra'; await documentsPage(activePage); } else if (path === '/products') { document.title = 'Products | Patra'; productsPage(activePage); } else if (path === '/settings') { document.title = 'Settings | Patra'; await settingsPage(activePage); } else activePage.innerHTML = '<main class="wide"><p class="empty">This page does not exist. <a href="/">Go to the start</a></p></main>';
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); else scrollTo(0, 0);
  } catch (err) {
    console.error(err);
    const page = frame(path, false);
    page.innerHTML = `<main class="wide"><p class="empty">${esc(err.message)}</p></main>`;
  }
}
async function start() {
  const [localSettings, localProducts] = await Promise.all([store.get('settings'), store.get('products')]);
  const hasCache = Boolean(localSettings && localProducts);
  if (hasCache) {
    app.settings = { ...store.FIRST_SETTINGS, ...localSettings, company: { ...store.FIRST_SETTINGS.company, ...localSettings.company } };
    app.products = localProducts;
  }
  const syncNow = () => {
    syncPromise ??= store.pullFromCloud(api).then((synced) => {
      app.settings = synced.settings;
      app.products = synced.products;
      app.synced = true;
      return synced;
    }).catch((err) => {
      syncPromise = null;
      if (err?.status === 401) {
        app.status.signedIn = false;
        app.statusChecked = true;
        app.synced = false;
        throw err;
      }
      if (!hasCache) fail(err);
      return null;
    });
    return syncPromise;
  };
  if (app.status.signedIn) {
    if (hasCache) {
      // Render instantly from IndexedDB and refresh from Cloudflare in the background.
      syncNow().catch(() => {});
      navigator.storage?.persist?.().catch(() => {});
      return;
    }
    const synced = await syncNow();
    if (synced) {
      navigator.storage?.persist?.().catch(() => {});
      return;
    }
  }
  let s = localSettings;
  let p = localProducts;
  if (!s) { s = structuredClone(store.FIRST_SETTINGS); await store.set('settings', s); }
  if (!p) { p = structuredClone(store.FIRST_PRODUCTS); await store.set('products', p); }
  app.settings = { ...store.FIRST_SETTINGS, ...s, company: { ...store.FIRST_SETTINGS.company, ...s.company } };
  app.products = p;
  navigator.storage?.persist?.().catch(() => {});
}

function loginPage(page) {
  if (app.status.offline) {
    page.innerHTML = `<main class="check-page"><div class="card check-card"><div class="verdict warn"><i>${icon('alert', 28)}</i><div><h1>Cannot reach Patra</h1><p>Check your internet connection and try again.</p></div></div><button type="button" class="btn btn-primary btn-lg full" id="retry">Try again</button></div></main>`;
    page.querySelector('#retry').onclick = () => show();
    return;
  }
  page.innerHTML = `<main class="check-page"><div class="card check-card">
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px"><span class="tile-icon">${icon('lock', 22)}</span><div><h1 style="font-size:24px">Sign in to Patra</h1><p class="help">Enter your email or username and password.</p></div></div>
    <form id="login-form">
      <div class="field"><label for="login-user">Email or username</label><input id="login-user" type="text" autocomplete="username" required maxlength="200" placeholder="Email or username" /></div>
      <div class="field"><label for="login-pass">Password</label><input id="login-pass" type="password" autocomplete="current-password" required maxlength="200" placeholder="Password" /></div>
      <button type="submit" class="btn btn-primary btn-lg full" id="login-btn">Sign in</button>
    </form>
    <p class="help" style="margin-top:16px;text-align:center">This browser stays signed in for 30 days. Need to verify a PDF? <a href="/v">Check a document</a>.</p>
  </div></main>`;
  const userInput = page.querySelector('#login-user');
  const passInput = page.querySelector('#login-pass');
  const btn = page.querySelector('#login-btn');
  userInput.focus();
  page.querySelector('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const r = await api('/api/sign-in', { method: 'POST', body: { identifier: userInput.value.trim(), password: passInput.value } });
      app.status.signedIn = true;
      app.status.user = r.user || null;
      app.statusChecked = true;
      app.synced = false;
      syncPromise = null;
      await show();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Sign in';
      fail(err);
      passInput.select();
    }
  };
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/"]');
  if (!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  app.go(a.getAttribute('href'));
});
addEventListener('popstate', show);

// ---------- Start ----------
async function homePage(page) {
  const docs = (await store.allDocs()).slice(0, 5);
  page.innerHTML = `
    <section class="hero-wrap navy"><div class="wide hero"><div><h1>Your papers,<br /><em>with your logo.</em></h1><p>Choose a product and type. You see the pages while you write, and people can check with a QR code that the PDF is really from you.</p></div><div class="hero-art">${coverArt('#1d56d8', false)}</div></div></section>
    <main class="wide"><h2 style="margin-top:0">What do you want to make?</h2>
      <div class="kinds">${Object.entries(KINDS).map(([k, v]) => `<button type="button" class="kind" data-kind="${k}" style="text-align:left"><span class="tile-icon">${icon(v.icon, 20)}</span><strong>${v.name}</strong><span>${v.about}</span></button>`).join('')}</div>
      ${docs.length ? `<h2>Last ones</h2><div class="list">${docs.map(row).join('')}</div>` : ''}</main>`;
  page.querySelector('.kinds').onclick = async (e) => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    try { app.go(`/make/${(await newDocument(b.dataset.kind, app)).id}`); } catch (err) { fail(err); }
  };
  warmUp();
}
const row = (d) => {
  const s = summary(d);
  return `<div class="item"><span class="tile-icon">${icon(KINDS[d.kind].icon, 18)}</span><a class="cover grow" href="/make/${esc(d.id)}"><strong>${esc(s.name || s.title)}</strong><small>${[KINDS[d.kind].name, s.number, productOf(d, app).name, s.amount].filter(Boolean).map(esc).join(' · ')}</small></a>${d.sent ? '<span class="badge badge-ok">Saved</span>' : '<span class="badge">Not saved as PDF</span>'}`
    + '</div>';
};

// ---------- Documents ----------
async function documentsPage(page) {
  const online = new URLSearchParams(location.search).get('list') === 'qr';
  page.innerHTML = `<main class="wide"><h1>Documents</h1><p class="lead">${online ? 'Every PDF with a QR code, also from your other computers.' : 'What you wrote on this computer. Open one to change it or save it again.'}</p>
    <div style="display:flex;gap:8px;margin:18px 0;flex-wrap:wrap"><a class="btn ${online ? '' : 'btn-primary'}" href="/documents">On this computer</a><a class="btn ${online ? 'btn-primary' : ''}" href="/documents?list=qr">With a QR code</a><span class="grow"></span><input id="q" type="search" placeholder="Search" aria-label="Search" style="width:220px" /></div><div id="list"></div></main>`;
  const box = page.querySelector('#list');
  const q = page.querySelector('#q');
  if (online) { await onlineList(box, q); return; }
  const docs = await store.allDocs();
  const draw = () => {
    const w = q.value.trim().toLowerCase();
    const found = docs.filter((d) => { const s = summary(d); return !w || `${s.title} ${s.name} ${s.number} ${KINDS[d.kind].name} ${productOf(d, app).name}`.toLowerCase().includes(w); });
    box.innerHTML = found.length ? `<div class="list">${found.map((d) => row(d).replace(/<\/div>$/, `${d.sent ? `<button type="button" class="btn-icon" data-do="get" data-id="${esc(d.id)}" title="Get the PDF" aria-label="Get the PDF">${icon('download')}</button>` : ''}${d.sent?.link ? `<button type="button" class="btn-icon" data-copy="${esc(d.sent.link)}" title="Copy the Google Drive link" aria-label="Copy the Google Drive link">${icon('cloud')}</button>` : ''}<button type="button" class="btn-icon" data-do="copy" data-id="${esc(d.id)}" title="Make a new one like this" aria-label="Make a new one like this">${icon('copy')}</button><button type="button" class="btn-icon" data-do="drop" data-id="${esc(d.id)}" title="Delete" aria-label="Delete">${icon('trash')}</button></div>`)).join('')}</div>` : `<div class="card empty">${docs.length ? 'Nothing found' : 'Nothing here yet. <a href="/">Make the first one</a>'}</div>`;
  };
  q.oninput = draw;
  draw();
  box.onclick = async (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const d = docs.find((x) => x.id === b.dataset.id);
    try {
      if (b.dataset.do === 'copy') app.go(`/make/${(await newDocument(d.kind, app, d)).id}`);
      else if (b.dataset.do === 'get') { const f = await store.getFile(d.id); if (f) download(f.name, f.bytes); else toast('The PDF is not on this computer. Open the document and save it again.', 'error'); } else if (await ask('Delete this document?', 'It is deleted from Cloudflare and this computer. Files in your folder and in Google Drive stay. Its QR code keeps working.', 'Delete', true)) { await app.deleteDoc(d.id); docs.splice(docs.indexOf(d), 1); draw(); }
    } catch (err) { fail(err); }
  };
}
async function onlineList(box, q) {
  await app.checkStatus();
  if (!app.status.ready) { box.innerHTML = `<div class="card empty">${app.status.offline ? 'Patra cannot be reached. Check your internet.' : 'This needs one setting in Cloudflare. Look at <a href="/settings#qr">Settings</a>.'}</div>`; return; }
  if (!app.status.signedIn && !await app.askPasscode()) { box.innerHTML = '<div class="card empty">Type your passcode to see the list.</div>'; return; }
  let docs = []; let more = false; let timer; let asked = 0;
  const badge = (d) => (d.status === 'cancelled' ? '<span class="badge badge-bad">Cancelled</span>' : d.validUntil && d.validUntil < today() ? '<span class="badge">Date is over</span>' : '<span class="badge badge-ok">Valid</span>');
  const draw = () => {
    box.innerHTML = docs.length ? `<div class="list">${docs.map((d) => `<div class="item"><span class="tile-icon">${icon(KINDS[d.kind].icon, 18)}</span><span class="grow"><strong>${esc(d.name || d.title)}</strong><small>${[KINDS[d.kind].name, d.number, d.product, d.amount, `checked ${d.checks} ${d.checks === 1 ? 'time' : 'times'}`].filter(Boolean).map(esc).join(' · ')}</small></span>${badge(d)}
      <a class="btn-icon" href="/v/${d.code}" title="See the check page" aria-label="See the check page">${icon('eye')}</a><button type="button" class="btn-icon" data-copy="${esc(`${location.origin}/v/${d.code}`)}" title="Copy the check link" aria-label="Copy the check link">${icon('copy')}</button>
      <button type="button" class="btn btn-sm ${d.status === 'cancelled' ? '' : 'btn-danger'}" data-code="${d.code}">${d.status === 'cancelled' ? 'Make valid' : 'Cancel'}</button></div>`).join('')}</div>${more ? '<p style="text-align:center;margin-top:14px"><button type="button" class="btn" id="more">Show more</button></p>' : ''}` : `<div class="card empty">${q.value ? 'Nothing found' : 'No PDF with a QR code yet'}</div>`;
  };
  const load = async (next) => {
    const n = ++asked;
    const r = await api(`/api/documents?q=${encodeURIComponent(q.value)}${next && docs.length ? `&before=${docs.at(-1).createdAt}` : ''}`);
    if (n !== asked) return;
    docs = next ? [...docs, ...r.documents] : r.documents;
    more = r.more;
    draw();
  };
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load().catch(fail), 250); };
  box.onclick = async (e) => {
    if (e.target.id === 'more') { load(true).catch(fail); return; }
    const b = e.target.closest('[data-code]');
    if (!b) return;
    const d = docs.find((x) => x.code === b.dataset.code);
    const set = async (status, reason = '') => { try { await api(`/api/documents/${d.code}`, { method: 'PATCH', body: { status, reason } }); Object.assign(d, { status, reason }); draw(); toast(status === 'valid' ? 'It is valid again' : 'Cancelled'); return true; } catch (err) { fail(err); return false; } };
    if (d.status === 'cancelled') { set('valid'); return; }
    const p = popup({ title: 'Cancel this document?', body: '<p style="margin-bottom:14px">Everybody who scans the QR code will see that it is cancelled.</p><div class="field"><label for="why">Reason. People can read it.</label><input id="why" maxlength="200" placeholder="Wrong amount" /></div>', foot: '<button type="button" class="btn" data-close>Go back</button><button type="button" class="btn btn-danger" id="yes">Cancel the document</button>' });
    p.querySelector('#yes').onclick = async () => { if (await set('cancelled', p.querySelector('#why').value)) p.close(); };
  };
  await load();
}

// ---------- Products ----------
const logoOf = (p) => p.logo || p.ready || '';
function productsPage(page) {
  page.innerHTML = `<main class="wide"><div style="display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap"><div style="flex:1 1 300px"><h1>Products</h1><p class="lead">Logo, name and colour of each product. Choose one in a document, and the rest comes by itself.</p></div><button type="button" class="btn btn-primary" id="add">${icon('plus', 16)} Add a product</button></div>
    <div class="cards">${app.products.map((p) => `<article class="card product"><div style="height:54px">${logoOf(p) ? `<img src="${esc(logoOf(p))}" alt="" />` : `<span class="tile-icon" style="width:54px;height:54px;font:600 22px var(--display)">${esc([...p.name][0] || '')}</span>`}</div><h3>${esc(p.name)}</h3><p>${esc(p.line)}${p.line && p.link ? '<br />' : ''}${esc(p.link.replace(/^https?:\/\//, ''))}</p><div style="display:flex;align-items:center;gap:8px"><span class="swatch" style="background:${isColor(p.color) ? p.color : '#1d56d8'}"></span><small style="font-family:var(--mono);color:var(--text-muted)">${esc(p.color)}</small><span class="grow"></span><button type="button" class="btn btn-sm" data-edit="${esc(p.id)}">${icon('edit', 14)} Change</button></div></article>`).join('')}</div></main>`;
  page.querySelector('#add').onclick = () => editProduct(null, page);
  page.querySelector('.cards').onclick = (e) => { const b = e.target.closest('[data-edit]'); if (b) editProduct(app.products.find((p) => p.id === b.dataset.edit), page); };
}
function editProduct(p, page) {
  const now = p ? { ...p } : { id: crypto.randomUUID(), name: '', line: 'by AkashaVyom Labs', color: '#1d56d8', link: '', logo: null };
  const d = popup({
    title: p ? 'Change product' : 'Add a product',
    body: `<form id="pf"><div class="field"><span class="label">Logo</span><div style="display:flex;align-items:center;gap:12px"><span id="pl"></span><label class="btn btn-sm">Choose SVG or PNG<input type="file" id="pi" accept="image/svg+xml,image/png,image/jpeg,image/webp" class="sr-only" /></label><button type="button" class="btn btn-sm" id="px">Remove</button></div></div>
      <div class="field"><label for="pn">Name</label><input id="pn" required maxlength="60" value="${esc(now.name)}" /></div><div class="field"><label for="ps">Small line below the name</label><input id="ps" maxlength="80" value="${esc(now.line)}" /></div>
      <div class="field"><label for="pk">Website</label><input id="pk" maxlength="200" placeholder="https://" value="${esc(now.link)}" /></div>
      <div class="field"><label for="pc">Main colour</label><div style="display:flex;gap:10px;align-items:center"><input type="color" id="pc" value="${isColor(now.color) ? now.color : '#1d56d8'}" style="width:54px;height:36px;padding:3px" /><span class="help" id="ch"></span></div></div></form>`,
    foot: `${p ? '<button type="button" class="btn btn-danger" id="pd" style="margin-right:auto">Delete</button>' : ''}<button type="button" class="btn" data-close>Go back</button><button type="submit" form="pf" class="btn btn-primary">Save</button>`,
  });
  const $ = (s) => d.querySelector(s);
  const draw = () => { $('#pl').innerHTML = logoOf(now) ? `<img src="${esc(logoOf(now))}" alt="Logo" width="54" height="54" style="object-fit:contain" />` : '<span class="help">No logo</span>'; $('#px').hidden = !logoOf(now); $('#ch').textContent = contrast($('#pc').value, '#ffffff') < 4.5 ? 'This is a light colour. In the PDF it gets a bit darker, so people can read it.' : ''; };
  draw();
  $('#pc').oninput = draw;
  $('#pi').onchange = async (e) => { try { now.logo = await readImage(e.target.files[0], { max: 700, logo: true }); draw(); } catch (err) { fail(err); } };
  $('#px').onclick = () => { now.logo = null; delete now.ready; draw(); };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    let link = $('#pk').value.trim();
    if (link && !/^https?:\/\//.test(link)) link = `https://${link}`;
    Object.assign(now, { name: $('#pn').value.trim(), line: $('#ps').value.trim(), color: $('#pc').value, link });
    if (!now.name) return;
    if (p) app.products[app.products.indexOf(p)] = now; else app.products.push(now);
    try { await app.saveProducts(); d.close(); productsPage(page); toast('Saved'); } catch (err) { fail(err); }
  };
  if (p) $('#pd').onclick = async () => {
    if (app.products.length < 2) { toast('Keep at least one product', 'error'); return; }
    if (!await ask(`Delete ${p.name}?`, 'PDFs that you already made do not change.', 'Delete', true)) return;
    app.products.splice(app.products.indexOf(p), 1);
    await app.saveProducts();
    d.close();
    productsPage(page);
  };
}

// ---------- Settings ----------
async function settingsPage(page) {
  const c = app.settings.company;
  const I = (label, k, { area = false, place = '' } = {}) => `<div class="field"><label for="c-${k}">${label}</label>${area ? `<textarea id="c-${k}" data-c="${k}" maxlength="400" placeholder="${esc(place)}">${esc(c[k])}</textarea>` : `<input id="c-${k}" data-c="${k}" maxlength="200" value="${esc(c[k])}" placeholder="${esc(place)}" />`}</div>`;
  page.innerHTML = `<main class="wide"><h1>Settings</h1><p class="lead">Fill this one time. It is stored in Cloudflare and synced to every device you sign in on.</p>
    <section class="card panel"><h2>Your company</h2><p class="help">Comes on every quotation, invoice, receipt and letter.</p>
      ${I('Name', 'name')}${I('Address', 'address', { area: true })}<div class="pair">${I('Phone', 'phone')}${I('Email', 'email')}${I('Website', 'website')}${I('GSTIN', 'gstin', { place: 'Leave empty if you have none' })}${I('Who signs', 'signer')}${I('UPI ID, for the pay QR code', 'upi', { place: 'name@bank' })}</div>${I('Bank details, for invoices', 'bank', { area: true, place: 'Bank, account number, IFSC' })}
      <div class="pair"><div class="field"><label for="g-style">Look of new documents</label><select id="g-style"><option value="navy">Dark blue</option><option value="light">White, needs less ink</option></select></div><div class="field"><label for="g-lang">Language of new documents</label><select id="g-lang"><option value="en">English</option><option value="te">తెలుగు</option><option value="hi">हिन्दी</option></select></div></div></section>
    <section class="card panel"><h2>Your signature</h2><p class="help">Draw it with a finger or the mouse, or choose a picture with a white background.</p><div id="sign"></div></section>
    <section class="card panel" id="qr"><h2>Account &amp; login</h2>
      ${app.status.user ? `<p class="help" style="margin-bottom:12px">Signed in as <strong>${esc(app.status.user.email)}</strong> (${esc(app.status.user.username)} · ${esc(app.status.user.role)}).</p>` : ''}
      <form id="pw-form" style="margin-bottom:14px">
        <div class="pair">
          <div class="field"><label for="pw-cur">Current password</label><input id="pw-cur" type="password" autocomplete="current-password" required maxlength="200" /></div>
          <div class="field"><label for="pw-new">New password</label><input id="pw-new" type="password" autocomplete="new-password" required minlength="8" maxlength="200" placeholder="At least 8 characters" /></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="submit" class="btn btn-primary" id="pw-save">Change password</button>
          <button type="button" class="btn" id="qr-in">Sign out</button>
        </div>
      </form></section>
    <section class="card panel" id="drive"><h2>Google Drive</h2><p class="help">A small script in your own Google account saves the PDFs. It only adds files to the folders AKVL Public and AKVL Private.</p>
      <div class="field"><label for="g-key">Passcode for Drive</label><div class="copy-row" style="margin:0"><input id="g-key" value="${esc(app.settings.drive.key)}" maxlength="80" placeholder="Click “Make one”" autocomplete="off" /><button type="button" class="btn" id="g-new">Make one</button></div></div>
      <ol class="steps"><li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> and sign in. A new project opens.</li><li>Delete the text there, and paste this script:</li></ol>
      <div class="codebox"><button type="button" class="btn btn-sm" id="g-copy">${icon('copy', 14)} Copy</button><pre id="g-code"></pre></div>
      <ol class="steps" start="3" style="margin-top:14px"><li>Click <b>Deploy</b>, then <b>New deployment</b>. At the wheel choose <b>Web app</b>.</li><li>Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Click <b>Deploy</b>.</li><li>Google asks for permission. It may say that the app is not verified, because it is your own script. Click <b>Advanced</b>, then go on.</li><li>Copy the <b>Web app URL</b> and paste it here:</li></ol>
      <div class="field"><label for="g-url">Web app URL</label><input id="g-url" value="${esc(app.settings.drive.url)}" placeholder="https://script.google.com/macros/s/…/exec" maxlength="300" autocomplete="off" /></div>
      <button type="button" class="btn btn-primary" id="g-test">Save and test</button></section>
    <section class="card panel"><h2>Backup</h2><p class="help">One file with your products and settings. Open it on another computer, and everything is there. The two passcodes are not in the file.</p>
      <label class="check"><input type="checkbox" id="b-docs" /><span>Also my documents</span></label><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="b-make">${icon('download', 15)} Save a backup</button><label class="btn">Open a backup<input type="file" id="b-read" accept=".json,application/json" class="sr-only" /></label></div></section></main>`;
  const $ = (s) => page.querySelector(s);
  let t;
  const keep = () => { clearTimeout(t); t = setTimeout(() => app.saveSettings().catch(fail), 250); };
  page.addEventListener('input', (e) => { const k = e.target.dataset.c; if (k) { c[k] = e.target.value; keep(); } });
  $('#g-style').value = app.settings.style; $('#g-lang').value = app.settings.lang;
  $('#g-style').onchange = (e) => { app.settings.style = e.target.value; keep(); };
  $('#g-lang').onchange = (e) => { app.settings.lang = e.target.value; keep(); };
  signature($('#sign'), c, keep);
  if ($('#qr-in')) $('#qr-in').onclick = () => app.signOut();
  if ($('#pw-form')) $('#pw-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#pw-save');
    btn.disabled = true;
    try {
      await api('/api/change-password', { method: 'POST', body: { currentPassword: $('#pw-cur').value, newPassword: $('#pw-new').value } });
      $('#pw-cur').value = '';
      $('#pw-new').value = '';
      toast('Password changed');
    } catch (err) { fail(err); } finally { btn.disabled = false; }
  };
  const code = () => { $('#g-code').textContent = driveScript($('#g-key').value.trim()); };
  code();
  $('#g-key').oninput = () => { app.settings.drive.key = $('#g-key').value.trim(); keep(); code(); };
  $('#g-new').onclick = async () => {
    if ($('#g-key').value && !await ask('Make a new passcode?', 'You must then paste the script in Google again and deploy it again.', 'Make a new one')) return;
    $('#g-key').value = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 32);
    $('#g-key').oninput();
  };
  $('#g-copy').onclick = () => { if ($('#g-key').value.trim().length < 12) { toast('First make a passcode, above', 'error'); return; } navigator.clipboard.writeText($('#g-code').textContent).then(() => toast('Copied'), () => toast('Please mark the text and copy it', 'error')); };
  $('#g-test').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    app.settings.drive.url = $('#g-url').value.trim();
    try { await app.saveSettings(); await testDrive(app.settings.drive); toast('Google Drive is ready'); } catch (err) { fail(err); } finally { b.disabled = false; }
  };
  $('#b-make').onclick = async () => { try { download(`Patra backup ${today()}.json`, await store.makeBackup($('#b-docs').checked), 'application/json'); } catch (err) { fail(err); } };
  $('#b-read').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !await ask('Open this backup?', 'Your products and company details here are replaced by the ones in the file. Your documents stay.', 'Open it')) return;
    try { const r = await store.readBackup(await file.text()); app.settings = null; app.synced = false; await start(); if (app.status.signedIn) { await app.saveSettings(); await app.saveProducts(); for (const d of await store.allDocs()) await app.saveDoc(d); } await show(); toast(`${r.products} products and ${r.docs} documents came in`); } catch (err) { fail(err); }
  };
}
function signature(box, c, keep) {
  let lines = [];
  box.innerHTML = `<div id="s-now"></div><svg class="pad" viewBox="0 0 600 150" preserveAspectRatio="none" aria-label="Draw your signature here"></svg><div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button type="button" class="btn btn-primary" id="s-use">Use this</button><button type="button" class="btn" id="s-clear">Clear</button><label class="btn">Choose a picture<input type="file" id="s-file" accept="image/png,image/jpeg,image/svg+xml,image/webp" class="sr-only" /></label></div>`;
  const pad = box.querySelector('.pad');
  const path = (l) => (l.length === 1 ? `M${l[0]}h.1` : `M${l.map((p) => p.join(' ')).join('L')}`);
  const draw = () => { pad.innerHTML = lines.map((l) => `<path d="${path(l)}" fill="none" stroke="#1d3a8a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join(''); };
  const now = () => { box.querySelector('#s-now').innerHTML = c.signature ? `<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px"><img class="thumb" style="max-height:70px;padding:6px" src="${esc(c.signature)}" alt="Your signature" /><button type="button" class="btn btn-sm" id="s-drop">Remove</button></div>` : ''; const x = box.querySelector('#s-drop'); if (x) x.onclick = () => { c.signature = null; keep(); now(); }; };
  // Real points on the screen, so that a wide pad does not stretch the drawing
  const at = (e) => { const r = pad.getBoundingClientRect(); return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top)]; };
  const size = () => { const r = pad.getBoundingClientRect(); if (r.width) pad.setAttribute('viewBox', `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`); };
  pad.onpointerdown = (e) => { size(); pad.setPointerCapture(e.pointerId); lines.push([at(e)]); draw(); };
  pad.onpointermove = (e) => { if (!pad.hasPointerCapture(e.pointerId)) return; const l = lines.at(-1); const p = at(e); if (Math.hypot(p[0] - l.at(-1)[0], p[1] - l.at(-1)[1]) > 1.5) { l.push(p); draw(); } };
  box.querySelector('#s-clear').onclick = () => { lines = []; draw(); };
  box.querySelector('#s-use').onclick = () => {
    const all = lines.flat();
    if (all.length < 5) { toast('Draw your signature first', 'error'); return; }
    const [x0, y0, x1, y1] = [Math.min(...all.map((p) => p[0])) - 4, Math.min(...all.map((p) => p[1])) - 4, Math.max(...all.map((p) => p[0])) + 4, Math.max(...all.map((p) => p[1])) + 4];
    c.signature = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${x1 - x0}" height="${y1 - y0}" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}"><g fill="none" stroke="#1d3a8a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${lines.map((l) => `<path d="${path(l)}"/>`).join('')}</g></svg>`)}`;
    keep(); now(); lines = []; draw(); toast('Signature saved');
  };
  box.querySelector('#s-file').onchange = async (e) => { try { c.signature = await readImage(e.target.files[0], { max: 800, logo: true }); keep(); now(); } catch (err) { fail(err); } };
  now();
}

// ---------- Check page, for everybody ----------
async function checkPage(page, given) {
  const ask1 = (message = '') => {
    page.innerHTML = `<main class="check-page"><div class="card check-card"><h1 style="font-size:24px">Check a document</h1><p class="lead" style="margin-bottom:18px">Type the code that stands beside the QR code.</p>${message}<form id="cf"><div class="field"><label for="cc">Code</label><input id="cc" required maxlength="24" placeholder="AB12-CD34-EF56-GH78" autocomplete="off" autocapitalize="characters" style="font-family:var(--mono)" /></div><button class="btn btn-primary btn-lg">Check</button></form></div></main>`;
    page.querySelector('#cf').onsubmit = (e) => { e.preventDefault(); const c = cleanCode(page.querySelector('#cc').value); if (c) app.go(`/v/${c}`); else toast('The code has 16 letters and numbers', 'error'); };
  };
  if (!given) { ask1(); return; }
  let typed = given;
  try { typed = decodeURIComponent(given); } catch { /* stays as it is */ }
  const code = cleanCode(typed);
  page.innerHTML = '<main class="check-page"><p class="loading">Checking…</p></main>';
  let r;
  try { r = code ? await api(`/api/verify/${code}`) : { found: false }; } catch (err) { ask1(`<p style="color:var(--danger);margin-bottom:14px">${esc(err.message)}</p>`); return; }
  if (!r.found) {
    page.innerHTML = `<main class="check-page"><div class="card check-card"><div class="verdict bad"><i>${icon('x', 28)}</i><div><h1>Not found</h1><p>No document has this code.</p></div></div><p>Look at the code again. If it is right, this document was not made here, so do not trust it and ask the company.</p><p style="margin-top:16px"><a class="btn" href="/v">Type the code again</a></p></div></main>`;
    return;
  }
  const d = r.document;
  const over = d.validUntil && d.validUntil < today();
  const [look, mark, title, line] = d.status === 'cancelled' ? ['bad', 'ban', 'Cancelled', `${d.company} cancelled this document.`] : over ? ['warn', 'alert', 'The date is over', `It is real, but it was valid until ${day(d.validUntil)}.`] : ['good', 'shield', 'This code is real', `${d.company} made a document with this code.`];
  const facts = [['Document', d.title === KINDS[d.kind].name ? d.title : `${KINDS[d.kind].name}: ${d.title}`], ['Number', d.number], ['Date', day(d.issued)], ['For', d.name], ['Amount', d.amount], ['Valid until', day(d.validUntil)], ['Product', d.product], ['From', d.company], ['Reason', d.status === 'cancelled' ? d.reason : ''], ['Code', d.code]].filter(([, v]) => v);
  page.innerHTML = `<main class="check-page"><div class="card check-card"><div class="verdict ${look}"><i>${icon(mark, 28)}</i><div><h1>${title}</h1><p>${esc(line)}</p></div></div>
    <p style="margin-bottom:14px">Compare this with your paper. Every line must be the same.</p><dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <section class="group"><h2 style="margin-bottom:6px">Do you have the PDF file?</h2><p class="help" style="margin-bottom:12px">Patra can see if even one letter in it was changed. The file stays on your device.</p><label class="drop" id="drop"><input type="file" id="cf2" accept="application/pdf,.pdf" /><b>Choose the PDF</b> or drop it here</label><div id="cr" role="status" style="margin-top:14px"></div></section></div></main>`;
  const test = async (file) => {
    if (!file) return;
    if (file.size > 100e6) { toast('This file is too big', 'error'); return; }
    const same = await sha256(await file.arrayBuffer()) === d.fileHash;
    page.querySelector('#cr').innerHTML = `<div class="verdict ${same ? 'good' : 'bad'}" style="margin:0"><i>${icon(same ? 'check' : 'x', 26)}</i><div><b style="color:var(--text)">${same ? 'The file is the original' : 'This is not the original file'}</b><p>${same ? 'Nothing in it was changed.' : 'It was changed, or it is another file. Ask the company for the right one.'}</p></div></div>`;
  };
  const drop = page.querySelector('#drop');
  page.querySelector('#cf2').onchange = (e) => test(e.target.files[0]).catch(fail);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); test(e.dataTransfer.files[0]).catch(fail); };
}

show();
