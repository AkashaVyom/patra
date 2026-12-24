// Collects the pictures of a document and asks the engine for a preview or a PDF.
import { build, coverArt, upiLink, summary } from './build.js';
import { qrSvg } from './qr.js';
import { addUp, readable, isColor } from './core.js';
import { engine } from './engine-client.js';
import { base64 } from './store.js';

const TYPES = { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg' };
/** data:image/png;base64,… becomes bytes and the ending of the file. */
export function unpackImage(url) {
  const m = String(url || '').match(/^data:(image\/(?:svg\+xml|png|jpeg));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  return { ext: TYPES[m[1]], bytes: Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)) };
}
const ready = new Map();
async function readyLogo(path) {
  if (!ready.has(path)) ready.set(path, fetch(path).then((r) => { if (!r.ok) throw new Error('The logo could not be loaded'); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)).catch((e) => { ready.delete(path); throw e; }));
  return ready.get(path);
}

export async function parts(doc, { product, company, verify }) {
  const files = {};
  const has = {};
  const logo = unpackImage(product.logo);
  if (logo) { has.logo = `/logo.${logo.ext}`; files[has.logo] = logo.bytes; } else if (product.ready) { has.logo = '/logo.svg'; files[has.logo] = await readyLogo(product.ready); }
  const sign = unpackImage(company.signature);
  if (sign) { has.signature = `sign.${sign.ext}`; files[`/${has.signature}`] = sign.bytes; }
  const picture = unpackImage(doc.picture);
  if (picture) { has.picture = `/picture.${picture.ext}`; files[has.picture] = picture.bytes; }
  const data = build(doc, { product, company, verify, has });
  files['/cover.svg'] = coverArt(readable(isColor(product.color) ? product.color : '#1d56d8'), doc.style === 'light');
  if (data.verify) files['/qr.svg'] = qrSvg(data.verify.url);
  if (data.payQr) files['/pay.svg'] = qrSvg(upiLink({ upi: company.upi, name: company.name }, addUp(doc.fields.items || [], doc.fields).toPay, summary(doc).number || 'Invoice'));
  return { data, files };
}
export async function preview(doc, info) { const p = await parts(doc, info); return engine('preview', p.data, p.files); }
export async function pdf(doc, info) { const p = await parts(doc, info); return engine('pdf', p.data, p.files); }

/** Reads a picture from the person. Photos are made smaller, so the PDF stays small. */
export async function readImage(file, { max = 1800, logo = false } = {}) {
  if (!file) return null;
  if (file.type === 'image/svg+xml') {
    if (file.size > 600000) throw new Error('This SVG is too big. The most is 600 KB.');
    const text = await file.text();
    if (/<(script|foreignObject)|xlink:href\s*=\s*["'](?!#|data:)|<!ENTITY/i.test(text)) throw new Error('This SVG has parts that a PDF cannot show safely. Please use a PNG.');
    return `data:image/svg+xml;base64,${base64(new TextEncoder().encode(text))}`;
  }
  if (file.size > 25e6) throw new Error('This picture is too big. The most is 25 MB.');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('This file is not a picture that Patra can read. Use PNG, JPG or SVG.'); });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * scale)), height: Math.max(1, Math.round(bmp.height * scale)) });
  const x = c.getContext('2d');
  const png = logo || file.type === 'image/png' && file.size < 1.5e6;
  if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88);
}
