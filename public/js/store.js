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
