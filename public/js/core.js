// Numbers, text and codes. No screen code here, so the same file is used by the app, the server and the tests.

// ---------- Money. Everything is counted in paise, so nothing gets lost by rounding. ----------
export const paise = (value) => {
  const n = Number(String(value ?? '').replace(/[,\s₹]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** 1234567 paise is ₹12,345.67. Groups are written the Indian way: 12,34,567. */
export function money(p, symbol = '₹') {
  const sign = p < 0 ? '−' : '';
  const [whole, part] = (Math.abs(p) / 100).toFixed(2).split('.');
  const last = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d\d)+$)/g, ',');
  return `${sign}${symbol}${rest ? `${rest},` : ''}${last}.${part}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function words(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${words(n % 100)}` : ''}`;
  for (const [size, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']]) {
    if (n >= size) return `${words(Math.floor(n / size))} ${name}${n % size ? ` ${words(n % size)}` : ''}`;
  }
  return '';
}
export function moneyWords(p) {
  const rupees = Math.floor(Math.abs(p) / 100);
  const rest = Math.abs(p) % 100;
  return `Rupees ${rupees ? words(rupees) : 'Zero'}${rest ? ` and ${words(rest)} Paise` : ''} Only`;
}

/**
 * Adds up the items. gst: 'none', 'same' (CGST and SGST) or 'other' (IGST).
 * A discount is shared over the items before tax, so each GST rate is worked out on what is really paid.
 */
export function addUp(items, { gst = 'none', discount = 0, discountKind = 'percent', round = false } = {}) {
  const rows = items.map((it) => {
    const qty = Number(String(it.qty ?? '').replace(/,/g, '')) || 0;
    const rate = paise(it.rate);
    return { ...it, qty, rate, amount: Math.round(qty * rate), gstRate: gst === 'none' ? 0 : Math.max(0, Number(it.gst) || 0) };
  });
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const wanted = discountKind === 'percent' ? Math.round((total * Math.min(100, Math.max(0, Number(discount) || 0))) / 100) : Math.max(0, paise(discount));
  const off = Math.min(total, wanted);
  const byRate = new Map();
  let shared = 0;
  rows.forEach((r, i) => {
    const part = i === rows.length - 1 ? off - shared : Math.round(total ? (off * r.amount) / total : 0);
    shared += part;
    byRate.set(r.gstRate, (byRate.get(r.gstRate) || 0) + r.amount - part);
  });
  const taxes = [...byRate].filter(([rate, base]) => rate > 0 && base > 0).sort((a, b) => a[0] - b[0]).flatMap(([rate, base]) => {
    if (gst === 'other') return [{ name: `IGST ${rate}%`, amount: Math.round((base * rate) / 100) }];
    const half = Math.round((base * rate) / 200);
    return [{ name: `CGST ${rate / 2}%`, amount: half }, { name: `SGST ${rate / 2}%`, amount: half }];
  });
  const exact = total - off + taxes.reduce((s, t) => s + t.amount, 0);
  const toPay = round ? Math.round(exact / 100) * 100 : exact;
  return { rows, total, discount: off, beforeTax: total - off, taxes, rounding: toPay - exact, toPay };
}

// ---------- Text with simple marks: # heading, - list, 1. list, > note, | table |, ``` code, ---, **bold**, `code` ----------
export function parseRuns(text) {
  const out = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push({ s: text.slice(at, m.index) });
    if (m[1]) out.push({ s: m[1], bold: true });
    else if (m[2]) out.push({ s: m[2], code: true });
    else out.push({ s: m[3] || m[5], url: m[4] || m[5] });
    at = m.index + m[0].length;
  }
  if (at < text.length || !out.length) out.push({ s: text.slice(at) });
  return out;
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function parseText(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    let m;
    if (!line) continue;
    if (line.startsWith('```')) {
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) code.push(lines[i]);
      out.push({ t: 'code', text: code.join('\n') || ' ' });
    } else if ((m = line.match(/^(#{1,3})\s+(.+)$/))) out.push({ t: 'h', level: m[1].length, runs: parseRuns(m[2]) });
    else if (/^-{3,}$/.test(line)) out.push({ t: 'break' });
    else if (/^\[(picture|image)\]$/i.test(line)) out.push({ t: 'image' });
    else if (line.startsWith('|') && line.length > 1) {
      const rows = [];
      for (; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(cells(lines[i]));
      i--;
      const marks = rows[1]?.every((c) => /^:?-+:?$/.test(c)) ? rows.splice(1, 1)[0] : [];
      const width = Math.max(...rows.map((r) => r.length));
      const fit = (r) => Array.from({ length: width }, (_, k) => parseRuns(r[k] || ''));
      // Short columns are as wide as their words. Long ones share the rest.
      const longest = Array.from({ length: width }, (_, k) => Math.max(...rows.map((r) => (r[k] || '').length)));
      const cols = longest.map((n) => (n <= 18 && Math.max(...longest) > 18 ? 0 : Math.min(60, Math.max(12, n))));
      out.push({ t: 'table', cols, head: fit(rows[0]), rows: rows.slice(1).map(fit), aligns: Array.from({ length: width }, (_, k) => (/^-+:$/.test(marks[k] || '') ? 'right' : 'left')) });
    } else if ((m = line.match(/^([-*•]|\d+[.)])\s+(.+)$/))) {
      const numbered = /\d/.test(m[1]);
      const item = numbered ? /^\d+[.)]\s+(.+)$/ : /^[-*•]\s+(.+)$/;
      const items = [];
      for (; i < lines.length && item.test(lines[i].trim()); i++) items.push(parseRuns(lines[i].trim().match(item)[1]));
      i--;
      out.push(numbered ? { t: 'ol', start: Math.min(9999, parseInt(m[1], 10)), items } : { t: 'ul', items });
    } else {
      const note = line.startsWith('>');
      const part = [];
      const other = /^(#{1,3}\s|```|-{3,}$|\||([-*•]|\d+[.)])\s|\[(picture|image)\]$)/i;
      for (; i < lines.length && lines[i].trim() && lines[i].trim().startsWith('>') === note && (note || !other.test(lines[i].trim())); i++) part.push(lines[i].trim().replace(/^>\s?/, ''));
      i--;
      out.push({ t: note ? 'note' : 'p', runs: parseRuns(part.join(' ')) });
    }
  }
  return out;
}

// ---------- Colours ----------
export const isColor = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const hex = (v) => `#${v.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
export function luminance(c) {
  const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const softOf = (c) => hex(rgb(c).map((v) => v * 0.11 + 255 * 0.89));
export const textOn = (c) => (contrast(c, '#ffffff') >= 3.5 ? '#ffffff' : '#06122e');
/** A colour that is too light to read on white is made darker. */
export function readable(c) {
  let v = rgb(c);
  while (contrast(hex(v), '#ffffff') < 4.5) v = v.map((n) => n * 0.94);
  return hex(v);
}

// ---------- Codes ----------
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U: they are easy to mix up
/** 16 letters, 80 random bits. Nobody can guess one. */
export function newCode(bytes = crypto.getRandomValues(new Uint8Array(16))) {
  return [...bytes].map((b) => LETTERS[b & 31]).join('').replace(/(.{4})(?=.)/g, '$1-');
}
export function cleanCode(text) {
  const s = String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === 16 && [...s].every((c) => LETTERS.includes(c)) ? s.replace(/(.{4})(?=.)/g, '$1-') : null;
}
export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const day = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return y && m && d ? `${d} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}` : '';
};
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fileName = (s) => String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 110) || 'Document';
