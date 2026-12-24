// Everything that is kept on this computer: settings, products, documents and finished PDFs.
let open;
function db() {
  open ??= new Promise((ok, no) => {
    const r = indexedDB.open('patra', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('files'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(new Error('This browser does not let Patra save anything. Private windows can cause this.'));
  });
  return open;
}
async function run(store, mode, fn) {
  const t = (await db()).transaction(store, mode);
  const req = fn(t.objectStore(store));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(new Error(t.error?.name === 'QuotaExceededError' ? 'This computer has no more space for Patra. Delete old documents first.' : 'Saving on this computer did not work'));
  });
}
export const get = (key) => run('kv', 'readonly', (s) => s.get(key));
export const set = (key, value) => run('kv', 'readwrite', (s) => s.put(value, key));
export const allDocs = async () => (await run('docs', 'readonly', (s) => s.getAll())).sort((a, b) => b.updated - a.updated);
export const getDoc = (id) => run('docs', 'readonly', (s) => s.get(id));
export const putDoc = (doc) => run('docs', 'readwrite', (s) => s.put(doc));
export async function deleteDoc(id) { await run('docs', 'readwrite', (s) => s.delete(id)); await run('files', 'readwrite', (s) => s.delete(id)); }
export const getFile = (id) => run('files', 'readonly', (s) => s.get(id));
export const putFile = (id, bytes) => run('files', 'readwrite', (s) => s.put(bytes, id));

const product = (id, name, link = '') => ({ id, name, line: 'by AkashaVyom Labs', color: '#1d56d8', link, logo: null, ready: `/logos/${id}.svg` });
export const FIRST_PRODUCTS = [
  { id: 'akvl', name: 'AkashaVyom Labs', line: '', color: '#1d56d8', link: 'https://akashavyomlabs.vercel.app', logo: null },
  product('suchi', 'Suchi', 'https://suchi.akashavyomlabs.workers.dev'), product('vkr36', 'VKR36', 'https://vkr36-with-sarvam.akashavyomlabs.workers.dev'), product('titan', 'Titan', 'https://titan.akashavyomlabs.workers.dev'),
  product('tejas', 'Tejas', 'https://tejas.akashavyomlabs.workers.dev'), product('europa', 'Europa', 'https://europa-liart-kappa.vercel.app'), product('rekha', 'Rekha', 'https://rekha-nine.vercel.app'),
  product('pseudoverse', 'PseudoVerse', 'https://pseudoverse.vercel.app'), product('ganita', 'Ganita'), product('kaala', 'Kaala'), product('callisto', 'Callisto'),
];
export const FIRST_SETTINGS = { company: { name: 'AkashaVyom Labs', address: '', phone: '', email: '', website: 'akashavyomlabs.vercel.app', gstin: '', signer: 'Pavan', upi: '', bank: '', signature: null }, style: 'navy', lang: 'en', drive: { url: '', key: '' }, counters: {} };

// ---------- Backup ----------
const toText = (bytes) => { let s = ''; const b = new Uint8Array(bytes); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
export const base64 = toText;
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function makeBackup(withDocs) {
  const settings = structuredClone(await get('settings'));
  settings.drive.key = ''; // the Drive passcode never leaves this computer
  const out = { patra: 1, made: new Date().toISOString(), settings, products: await get('products'), docs: [] };
  if (withDocs) out.docs = await allDocs();
  return JSON.stringify(out);
}
export async function readBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { b = null; }
  if (b?.patra !== 1 || !Array.isArray(b.products) || !b.settings?.company) throw new Error('This is not a Patra backup file');
  const mine = await get('settings');
  await set('settings', { ...FIRST_SETTINGS, ...b.settings, company: { ...FIRST_SETTINGS.company, ...b.settings.company }, drive: { url: b.settings.drive?.url || mine.drive.url, key: mine.drive.key } });
  await set('products', b.products.filter((p) => p?.id && p?.name));
  for (const d of b.docs || []) if (d?.id && d?.kind && d?.fields) await putDoc(d);
  return { products: b.products.length, docs: (b.docs || []).length };
}

// ---------- Cloudflare sync ----------
const cleanSettings = (settings) => {
  const s = structuredClone(settings);
  if (s.drive) s.drive.key = '';
  return s;
};
export const syncSettings = (settings, api) => api('/api/data/settings', { method: 'PUT', body: cleanSettings(settings) });
export const syncProducts = (products, api) => api('/api/data/products', { method: 'PUT', body: { products } });
export const syncPrefs = (prefs, api) => api('/api/data/prefs', { method: 'PUT', body: prefs });
export const syncDoc = (doc, api) => api(`/api/data/docs/${encodeURIComponent(doc.id)}`, { method: 'PUT', body: doc });
export const syncDeleteDoc = (id, api) => api(`/api/data/docs/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** Pulls settings, products, preferences and documents from Cloudflare and merges with IndexedDB. */
export async function pullFromCloud(api) {
  const remote = await api('/api/data');
  const localSettings = await get('settings');
  const localProducts = await get('products');
  const localDocs = await allDocs();

  let settings;
  if (remote.settings) {
    settings = {
      ...FIRST_SETTINGS,
      ...remote.settings,
      company: { ...FIRST_SETTINGS.company, ...remote.settings.company },
      drive: { url: remote.settings.drive?.url || localSettings?.drive?.url || '', key: localSettings?.drive?.key || '' },
    };
    await set('settings', settings);
  } else {
    settings = localSettings
      ? { ...FIRST_SETTINGS, ...localSettings, company: { ...FIRST_SETTINGS.company, ...localSettings.company } }
      : structuredClone(FIRST_SETTINGS);
    await set('settings', settings);
    await syncSettings(settings, api);
  }

  let products;
  if (Array.isArray(remote.products) && remote.products.length) {
    products = remote.products;
    await set('products', products);
  } else {
    products = Array.isArray(localProducts) && localProducts.length ? localProducts : structuredClone(FIRST_PRODUCTS);
    await set('products', products);
    await syncProducts(products, api);
  }

  if (remote.prefs?.lastProduct !== undefined) await set('lastProduct', remote.prefs.lastProduct);
  if (remote.prefs?.useDrive !== undefined) await set('useDrive', remote.prefs.useDrive);

  const deletedMap = new Map((remote.deletedDocs || []).map((d) => [d.id, d.updated || 0]));
  const remoteDocs = new Map((remote.docs || []).map((d) => [d.id, d]));

  const localWrites = [];
  const cloudWrites = [];
  for (const d of remoteDocs.values()) {
    const mine = localDocs.find((x) => x.id === d.id);
    if (!mine || (d.updated || 0) >= (mine.updated || 0)) localWrites.push(putDoc(d));
  }
  for (const mine of localDocs) {
    const delAt = deletedMap.get(mine.id);
    if (delAt && delAt >= (mine.updated || 0)) {
      localWrites.push(deleteDoc(mine.id));
      continue;
    }
    const theirs = remoteDocs.get(mine.id);
    if (!theirs || (mine.updated || 0) > (theirs.updated || 0)) {
      cloudWrites.push(syncDoc(mine, api));
    }
  }
  await Promise.all([...localWrites, ...cloudWrites]);

  return { settings, products };
}
