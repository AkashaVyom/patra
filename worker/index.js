// Patra on Cloudflare. The website comes from the public folder. This code keeps the list of documents
// that can be checked: code, kind, number, date, name, amount and the fingerprint of the file. Never the PDF itself.
import { DurableObject } from 'cloudflare:workers';
import { cleanCode } from '../public/js/core.js';

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
class Refused extends Error {
  constructor(status, message, code) { super(message); Object.assign(this, { status, code }); }
}
const DAY = 24 * 60 * 60 * 1000;
const SESSION = 30 * DAY;
const KINDS = new Set(['quotation', 'invoice', 'receipt', 'proposal', 'brochure', 'letter', 'certificate', 'report']);
const encode = (s) => new TextEncoder().encode(s);
const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', encode(s)));
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

function text(value, max, name) {
  const s = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (s.length > max) throw new Refused(400, `${name} is too long`);
  return s;
}
const date = (v, name) => {
  const s = text(v, 10, name);
  if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Refused(400, `${name} must be a date`);
  return s;
};

export class Register extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.tries = new Map();
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        code TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, number TEXT NOT NULL, name TEXT NOT NULL,
        product TEXT NOT NULL, company TEXT NOT NULL, amount TEXT NOT NULL, issued TEXT NOT NULL, valid_until TEXT NOT NULL,
        file_hash TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'valid', reason TEXT NOT NULL DEFAULT '',
        checks INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS documents_created ON documents (created_at);
      CREATE INDEX IF NOT EXISTS documents_number ON documents (kind, number);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, until INTEGER NOT NULL);
    `);
  }

  /** Slows down guessing: at most `limit` in `ms` for one key. */
  slow(key, limit, ms) {
    const now = Date.now();
    if (this.tries.size > 5000) for (const [k, t] of this.tries) if (t.until < now) this.tries.delete(k);
    const t = this.tries.get(key);
    if (!t || t.until < now) { this.tries.set(key, { n: 1, until: now + ms }); return; }
    t.n += 1;
    if (t.n > limit) throw new Refused(429, 'Too many tries. Please wait a few minutes.', 'SLOW_DOWN');
  }

  async signedIn(request) {
    const id = (request.headers.get('cookie') || '').match(/(?:^|;\s*)patra=([a-f0-9]{64})/)?.[1];
    if (!id) return false;
    const key = hex(await digest(id));
    // Changing the passcode signs everybody out
    const row = this.sql.exec('SELECT until FROM sessions WHERE id = ?', `${await this.passMark()}:${key}`).toArray()[0];
    return Boolean(row && row.until > Date.now());
  }
  async passMark() { return hex(await digest(`mark:${this.env.PASSCODE || ''}`)).slice(0, 16); }

  async fetch(request) {
    try {
      return await this.answer(request);
    } catch (err) {
      if (err instanceof Refused) return json({ error: err.message, code: err.code }, err.status);
      console.error('[patra]', err);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  }

  async answer(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const who = request.headers.get('cf-connecting-ip') || 'local';
    const ready = String(this.env.PASSCODE || '').length >= 10;

    // ---- Everybody ----
    if (method === 'GET' && path === '/api/status') return json({ ready, signedIn: ready && await this.signedIn(request) });
    if (method === 'GET' && path.startsWith('/api/verify/')) {
      this.slow(`v:${who}`, 60, 60 * 1000);
      const code = cleanCode(decodeURIComponent(path.slice(12)));
      const row = code && this.sql.exec('SELECT * FROM documents WHERE code = ?', code).toArray()[0];
      if (!row) return json({ found: false }, 404);
      this.sql.exec('UPDATE documents SET checks = checks + 1 WHERE code = ?', code);
      return json({ found: true, document: this.show(row) });
    }

    // Only our own pages may change something
    if (method !== 'GET' && request.headers.get('origin') !== url.origin) throw new Refused(403, 'This request did not come from Patra');
    const body = method === 'GET' ? {} : await request.json().catch(() => { throw new Refused(400, 'The request could not be read'); });

    if (method === 'POST' && path === '/api/sign-in') {
      if (!ready) throw new Refused(503, 'Verify is not set up yet. Add the secret PASSCODE in Cloudflare, with 10 letters or more.', 'NOT_SET_UP');
      this.slow(`p:${who}`, 8, 15 * 60 * 1000);
      this.slow('p:all', 60, 15 * 60 * 1000);
      const [a, b] = await Promise.all([digest(String(body.passcode || '')), digest(this.env.PASSCODE)]);
      if (!crypto.subtle.timingSafeEqual(a, b)) throw new Refused(401, 'This passcode is not right');
      const id = hex(crypto.getRandomValues(new Uint8Array(32)));
      this.sql.exec('DELETE FROM sessions WHERE until < ?', Date.now());
      this.sql.exec('INSERT INTO sessions (id, until) VALUES (?, ?)', `${await this.passMark()}:${hex(await digest(id))}`, Date.now() + SESSION);
      this.tries.delete(`p:${who}`);
      const secure = url.protocol === 'https:' ? '; Secure' : '';
      return json({ ok: true }, 200, { 'Set-Cookie': `patra=${id}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${SESSION / 1000}${secure}` });
    }
    if (method === 'POST' && path === '/api/sign-out') {
      const id = (request.headers.get('cookie') || '').match(/(?:^|;\s*)patra=([a-f0-9]{64})/)?.[1];
      if (id) this.sql.exec('DELETE FROM sessions WHERE id = ?', `${await this.passMark()}:${hex(await digest(id))}`);
      return json({ ok: true }, 200, { 'Set-Cookie': 'patra=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0' });
    }

    // ---- Only with the passcode ----
    if (!ready || !await this.signedIn(request)) throw new Refused(401, 'Type your passcode first', 'SIGN_IN');

    if (path === '/api/documents' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 80);
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      const rows = this.sql.exec(`SELECT * FROM documents WHERE created_at < ? AND (? = '' OR instr(lower(title || ' ' || number || ' ' || name || ' ' || product || ' ' || code), ?) > 0)
        ORDER BY created_at DESC LIMIT 51`, before, q, q).toArray();
      return json({ documents: rows.slice(0, 50).map((r) => ({ ...this.show(r), link: r.link, checks: r.checks, createdAt: r.created_at })), more: rows.length > 50 });
    }
    if (path === '/api/documents' && method === 'POST') {
      const code = cleanCode(body.code);
      if (!code) throw new Refused(400, 'The code is not right');
      if (!KINDS.has(body.kind)) throw new Refused(400, 'This kind of document is not known');
      if (!/^[a-f0-9]{64}$/.test(String(body.fileHash || ''))) throw new Refused(400, 'The fingerprint of the file is missing');
      const number = text(body.number, 60, 'The number');
      const same = number && body.sameNumber !== true && this.sql.exec("SELECT 1 FROM documents WHERE kind = ? AND number = ? AND status = 'valid'", body.kind, number).toArray()[0];
      if (same) throw new Refused(409, `There is already a valid ${body.kind} with the number ${number}`, 'SAME_NUMBER');
      if (this.sql.exec('SELECT 1 FROM documents WHERE code = ?', code).toArray()[0]) throw new Refused(409, 'This code is already used. Please save again.', 'SAME_CODE');
      this.sql.exec('INSERT INTO documents (code, kind, title, number, name, product, company, amount, issued, valid_until, file_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        code, body.kind, text(body.title, 200, 'The title'), number, text(body.name, 200, 'The name'), text(body.product, 100, 'The product'), text(body.company, 100, 'The company'),
        text(body.amount, 40, 'The amount'), date(body.issued, 'The date'), date(body.validUntil, 'The last date'), body.fileHash, this.nextTime());
      return json({ ok: true, code }, 201);
    }
    const one = path.match(/^\/api\/documents\/([^/]+)$/);
    if (one && method === 'PATCH') {
      const code = cleanCode(decodeURIComponent(one[1]));
      if (!code || !this.sql.exec('SELECT 1 FROM documents WHERE code = ?', code).toArray()[0]) throw new Refused(404, 'This document is not in the list');
      if (body.status !== undefined) {
        if (!['valid', 'cancelled'].includes(body.status)) throw new Refused(400, 'The status is not known');
        this.sql.exec('UPDATE documents SET status = ?, reason = ? WHERE code = ?', body.status, body.status === 'cancelled' ? text(body.reason, 200, 'The reason') : '', code);
      }
      if (body.link !== undefined) {
        const link = text(body.link, 500, 'The link');
        if (link && !/^https:\/\/(drive|docs)\.google\.com\//.test(link)) throw new Refused(400, 'This is not a Google Drive link');
        this.sql.exec('UPDATE documents SET link = ? WHERE code = ?', link, code);
      }
      return json({ ok: true });
    }
    throw new Refused(404, 'This address does not exist');
  }

  /** Two documents never get the same time, so the list can go on from the last one. */
  nextTime() {
    const last = this.sql.exec('SELECT MAX(created_at) AS t FROM documents').one().t || 0;
    return Math.max(Date.now(), last + 1);
  }

  show(r) {
    return { code: r.code, kind: r.kind, title: r.title, number: r.number, name: r.name, product: r.product, company: r.company, amount: r.amount, issued: r.issued, validUntil: r.valid_until, fileHash: r.file_hash, status: r.status, reason: r.reason };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      // Files that exist are sent before this code runs. What is left is a page of the app or a missing file.
      if (/\.[^/]+$/.test(url.pathname)) return new Response('Not found', { status: 404 });
      return env.ASSETS.fetch(new Request(new URL('/', url), { method: request.method === 'HEAD' ? 'HEAD' : 'GET' }));
    }
    if (Number(request.headers.get('content-length')) > 20000) return json({ error: 'This is too big' }, 413);
    try {
      return await env.REGISTER.get(env.REGISTER.idFromName('main')).fetch(request);
    } catch (err) {
      console.error('[patra]', err);
      return json({ error: 'Patra cannot answer right now. Please try again in a minute.' }, 503);
    }
  },
};
