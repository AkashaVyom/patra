// Turns what was typed in the form into the data that engine/doc.typ draws.
import { addUp, money, moneyWords, paise, parseText, softOf, textOn, readable, isColor, day } from './core.js';
import { KINDS, LABELS, dayIn } from './kinds.js';

const s = (v) => String(v ?? '').trim();

/** Lines and circles behind a cover, in the colour of the product. */
export function coverArt(color, light) {
  const rim = light ? color : '#8db8ff';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs><radialGradient id="a" cx=".5" cy=".5" r=".5"><stop offset=".6" stop-color="${light ? color : '#1d4ed8'}" stop-opacity="${light ? '.16' : '.6'}"/><stop offset="1" stop-color="${light ? color : '#1d4ed8'}" stop-opacity="0"/></radialGradient><radialGradient id="p" cx=".66" cy=".68" r=".85"><stop offset=".35" stop-color="${light ? '#ffffff' : '#030713'}"/><stop offset="1" stop-color="${light ? softOf(color) : '#2f6df0'}"/></radialGradient></defs><circle cx="200" cy="200" r="190" fill="url(#a)"/><circle cx="200" cy="200" r="120" fill="url(#p)" stroke="${rim}" stroke-width="2"/><g fill="none" stroke="${rim}"><ellipse cx="200" cy="200" rx="196" ry="72" transform="rotate(-28 200 200)" stroke-opacity=".7"/><ellipse cx="200" cy="200" rx="180" ry="104" transform="rotate(24 200 200)" stroke-opacity=".35"/></g></svg>`;
}

export function upiLink({ upi, name }, amount, note) {
  if (!/^[\w.-]{2,}@[\w.-]{2,}$/.test(s(upi))) return '';
  return `upi://pay?pa=${encodeURIComponent(s(upi))}&pn=${encodeURIComponent(name)}&am=${(amount / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;
}

/** What the document is about, for the file name, the list and the check page. */
export function summary(doc) {
  const f = doc.fields;
  const priced = ['quotation', 'invoice'].includes(doc.kind);
  const total = priced ? addUp(f.items || [], f).toPay : doc.kind === 'receipt' ? paise(f.paid) : null;
  const title = doc.kind === 'certificate' ? s(f.heading) || 'Certificate' : doc.kind === 'letter' ? s(f.subject) || 'Letter' : ['proposal', 'brochure', 'report'].includes(doc.kind) ? [s(f.title), s(f.mark)].filter(Boolean).join(' ') || KINDS[doc.kind].name : KINDS[doc.kind].name;
  return { title, name: s(f.toName), number: s(f.number), date: s(f.date), amount: total === null ? '' : money(total), validUntil: doc.kind === 'quotation' ? s(f.validUntil) : '' };
}

export function build(doc, { product, company, verify = null, has = {} }) {
  const f = doc.fields;
  const k = doc.kind;
  const L = LABELS[doc.lang] || LABELS.en;
  const date = (iso) => dayIn(iso, doc.lang, day(iso));
  const color = readable(isColor(product.color) ? product.color : '#1d56d8');
  const number = s(f.number);
  const kindName = L[k] || KINDS[k].name;
  const sum = summary(doc);
  const out = {
    kind: k, lang: doc.lang || 'en', style: doc.style === 'light' ? 'light' : 'navy', labels: L, heading: kindName,
    title: [KINDS[k].name, number, sum.name].filter(Boolean).join(' '), color, onColor: textOn(color), softColor: softOf(color),
    product: { name: s(product.name) || s(company.name) || 'Your company', line: s(product.line) }, company: { name: s(company.name) || 'Your company' },
    logo: has.logo || null, signature: has.signature || null, picture: has.picture || null, watermark: s(f.watermark),
    footer: [kindName, number].filter(Boolean).join(' '), date: date(f.date), blocks: [], signers: [], sums: [], outline: [], contents: false,
    to: { name: s(f.toName), address: s(f.toAddress), phone: s(f.toPhone), gstin: s(f.toGstin) && `GSTIN ${s(f.toGstin)}` },
    from: { name: s(company.name), address: s(company.address), phone: [s(company.phone), s(company.email)].filter(Boolean).join('\n'), gstin: s(company.gstin) && `GSTIN ${s(company.gstin)}` },
  };
  const own = { name: `${s(company.signer) || s(company.name)}${s(company.signer) && s(company.name) ? `, ${s(company.name)}` : ''}`, sign: Boolean(f.useSignature) };
  if (verify) Object.assign(out, { qr: true, verify: { url: `${verify.origin}/v/${verify.code}`, host: verify.origin.replace(/^https?:\/\//, ''), code: verify.code } });

  const priced = () => {
    const a = addUp(f.items || [], f);
    const tax = f.gst && f.gst !== 'none';
    out.table = {
      head: [L.no, L.item, L.qty, L.rate, ...(tax ? [L.gst] : []), L.amount], cols: ['auto', '1fr', 'auto', 'auto', ...(tax ? ['auto'] : []), 'auto'], aligns: ['left', 'left', 'right', 'right', ...(tax ? ['right'] : []), 'right'],
      rows: a.rows.map((r, i) => [String(i + 1), [s(r.name) || ' ', [s(r.about), s(r.hsn) && `HSN/SAC ${s(r.hsn)}`].filter(Boolean).join('\n')], String(r.qty), money(r.rate), ...(tax ? [`${r.gstRate}%`] : []), money(r.amount)]),
    };
    if (a.discount || a.taxes.length || a.rounding) out.sums.push([L.total, money(a.total)]);
    if (a.discount) out.sums.push([`${L.discount}${f.discountKind !== 'amount' ? ` ${Number(f.discount)}%` : ''}`, money(-a.discount)]);
    if (a.discount && a.taxes.length) out.sums.push([L.beforeTax, money(a.beforeTax)]);
    a.taxes.forEach((t) => out.sums.push([t.name, money(t.amount)]));
    if (a.rounding) out.sums.push([L.rounding, money(a.rounding)]);
    out.total = [L.toPay, money(a.toPay)];
    return a;
  };

  if (['quotation', 'invoice', 'receipt'].includes(k)) {
    const extra = k === 'quotation' ? [L.validUntil, date(f.validUntil)] : k === 'invoice' ? [L.payBefore, date(f.payBefore)] : [L.paidBy, s(f.paidBy)];
    out.facts = [[L.number, number], [L.date, out.date], extra, ...(k === 'receipt' ? [[L.forWhat, s(f.forWhat)]] : [])].filter(([, v]) => v);
    let amount = paise(f.paid);
    if (k === 'receipt') out.total = [L.amount, money(amount)];
    else amount = priced().toPay;
    if (k !== 'quotation' && amount > 0) out.words = moneyWords(amount);
    if (k === 'invoice') {
      const bank = [s(company.upi) && `UPI: ${s(company.upi)}`, s(company.bank)].filter(Boolean).join('\n');
      if (bank && f.showPayment !== false) { out.payment = bank; if (upiLink({ upi: company.upi, name: s(company.name) }, amount, number || 'Invoice') && amount > 0) out.payQr = true; }
    }
    if (f.signers !== false) out.signers = k === 'quotation' ? [{ name: L.customer, sign: false }, own] : [own];
  }
  if (k === 'letter') {
    out.subject = s(f.subject);
    if (f.signers !== false) out.signers = [own, { name: ' ', sign: false }].slice(0, 1);
  }
  if (['proposal', 'report', 'brochure'].includes(k)) {
    out.cover = { title: s(f.title) || KINDS[k].name, mark: s(f.mark), text: k === 'brochure' ? s(f.intro) : [s(f.intro), out.date].filter(Boolean).join('\n') };
    out.footer = [s(f.title), s(f.mark)].filter(Boolean).join(' ').slice(0, 70) || KINDS[k].name;
  }
  if (k === 'proposal') {
    if ((f.items || []).some((i) => s(i.name))) priced();
    if (f.signers !== false) out.signers = [{ name: L.customer, sign: false }, own];
  }
  if (k === 'brochure') {
    out.features = (f.features || []).map((x) => [s(x.name), s(x.about)]).filter((x) => x[0] || x[1]);
    out.contact = [s(product.link).replace(/^https?:\/\/|\/$/g, '') || s(company.website), [s(company.phone), s(company.email)].filter(Boolean).join('   ')];
  }
  if (k === 'certificate') {
    out.heading = s(f.heading) || 'Certificate of completion';
    out.before = s(f.before) || L.certify;
    out.after = s(f.after);
    out.footer = [number, out.date].filter(Boolean).join('   ');
    out.signers = [own, ...(s(f.signer2) ? [{ name: s(f.signer2), sign: false }] : [])];
  }
  if (['quotation', 'invoice', 'receipt', 'proposal', 'report', 'letter'].includes(k)) out.blocks = parseText(f.text);
  if (k === 'report' || k === 'proposal') {
    out.outline = out.blocks.filter((b) => b.t === 'h' && b.level < 3).map((b) => ({ level: b.level, text: b.runs.map((r) => r.s).join('') }));
    out.contents = Boolean(f.contents) && out.outline.length > 0;
  }
  return out;
}
