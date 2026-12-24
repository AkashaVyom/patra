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
const PBKDF2_ITERS = 100000;
const DEFAULT_ADMIN = {
  id: 'admin',
  username: 'admin',
  email: 'chsubhash92@gmail.com',
  // Salted PBKDF2-SHA256 hash (100000 iterations). Plaintext password is never stored in code.
  passwordHash: 'e95649f1d93b8bba2c6de94307f3a46c:d641b92f48aad99692793bb8dfb84caed6f8bd19b83fdbe25d3125abc74903e5',
  role: 'admin',
};
const KINDS = new Set(['quotation', 'invoice', 'receipt', 'proposal', 'brochure', 'letter', 'certificate', 'report']);
const encode = (s) => new TextEncoder().encode(s);
const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', encode(s)));
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (s) => Uint8Array.from(s.match(/.{1,2}/g) || [], (b) => parseInt(b, 16));

async function hashPassword(password, saltHex = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: PBKDF2_ITERS }, key, 256);
  return `${saltHex}:${hex(new Uint8Array(bits))}`;
}
async function verifyPassword(password, stored) {
  const [saltHex, expectedHex] = String(stored || '').split(':');
  if (!saltHex || !expectedHex || expectedHex.length !== 64) return false;
  const derived = (await hashPassword(String(password || ''), saltHex)).split(':')[1];
  return crypto.subtle.timingSafeEqual(fromHex(derived), fromHex(expectedHex));
}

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
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS user_sessions (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mark TEXT NOT NULL, until INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_data (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS drafts_updated ON drafts (updated_at);
    `);
    this.ensureAdmin();
  }

  ensureAdmin() {
    const count = this.sql.exec('SELECT COUNT(*) AS n FROM users').one().n;
    if (count === 0) {
      this.sql.exec(
        'INSERT INTO users (id, username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        DEFAULT_ADMIN.id, DEFAULT_ADMIN.username, DEFAULT_ADMIN.email, DEFAULT_ADMIN.passwordHash, DEFAULT_ADMIN.role, Date.now(),
      );
    }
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

  async currentUser(request) {
    const id = (request.headers.get('cookie') || '').match(/(?:^|;\s*)patra=([a-f0-9]{64})/)?.[1];
    if (!id) return null;
    const key = hex(await digest(id));
    const sess = this.sql.exec('SELECT user_id, mark, until FROM user_sessions WHERE id = ?', key).toArray()[0];
    if (!sess || sess.until <= Date.now()) return null;
    const user = this.sql.exec('SELECT id, username, email, password_hash, role FROM users WHERE id = ?', sess.user_id).toArray()[0];
    if (!user) return null;
    // Changing a user's password signs out old sessions
    if (sess.mark !== await this.passMark(user.password_hash)) return null;
    return user;
  }
  async passMark(passwordHash) { return hex(await digest(`mark:${passwordHash}`)).slice(0, 16); }
  publicUser(u) { return { id: u.id, username: u.username, email: u.email, role: u.role }; }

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

    // ---- Everybody ----
    if (method === 'GET' && path === '/api/status') {
      const user = await this.currentUser(request);
      return json({ ready: true, signedIn: Boolean(user), user: user ? this.publicUser(user) : null });
    }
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
      this.slow(`p:${who}`, 10, 15 * 60 * 1000);
      this.slow('p:all', 80, 15 * 60 * 1000);
      const identifier = text(body.identifier ?? body.email ?? body.username, 200, 'Email or username').toLowerCase();
      const password = String(body.password || '');
      if (!identifier || !password) throw new Refused(400, 'Enter your email or username and password');
      const user = this.sql.exec('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ?', identifier, identifier).toArray()[0];
      if (!user || !await verifyPassword(password, user.password_hash)) {
        throw new Refused(401, 'Invalid email/username or password');
      }
      const id = hex(crypto.getRandomValues(new Uint8Array(32)));
      this.sql.exec('DELETE FROM user_sessions WHERE until < ?', Date.now());
      this.sql.exec('INSERT INTO user_sessions (id, user_id, mark, until) VALUES (?, ?, ?, ?)', hex(await digest(id)), user.id, await this.passMark(user.password_hash), Date.now() + SESSION);
      this.tries.delete(`p:${who}`);
      const secure = url.protocol === 'https:' ? '; Secure' : '';
      return json({ ok: true, user: this.publicUser(user) }, 200, { 'Set-Cookie': `patra=${id}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${SESSION / 1000}${secure}` });
    }
    if (method === 'POST' && path === '/api/sign-out') {
      const id = (request.headers.get('cookie') || '').match(/(?:^|;\s*)patra=([a-f0-9]{64})/)?.[1];
      if (id) this.sql.exec('DELETE FROM user_sessions WHERE id = ?', hex(await digest(id)));
      return json({ ok: true }, 200, { 'Set-Cookie': 'patra=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0' });
    }

    // ---- Signed-in users only ----
    const user = await this.currentUser(request);
    if (!user) throw new Refused(401, 'Please sign in first', 'SIGN_IN');

    if (method === 'POST' && path === '/api/change-password') {
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 8) throw new Refused(400, 'New password must be at least 8 characters');
      if (newPassword.length > 200) throw new Refused(400, 'New password is too long');
      if (!await verifyPassword(currentPassword, user.password_hash)) throw new Refused(401, 'Current password is not right');
      const nextHash = await hashPassword(newPassword);
      this.sql.exec('UPDATE users SET password_hash = ? WHERE id = ?', nextHash, user.id);
      this.sql.exec('DELETE FROM user_sessions WHERE user_id = ?', user.id);
      const id = hex(crypto.getRandomValues(new Uint8Array(32)));
      this.sql.exec('INSERT INTO user_sessions (id, user_id, mark, until) VALUES (?, ?, ?, ?)', hex(await digest(id)), user.id, await this.passMark(nextHash), Date.now() + SESSION);
      const secure = url.protocol === 'https:' ? '; Secure' : '';
      return json({ ok: true }, 200, { 'Set-Cookie': `patra=${id}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${SESSION / 1000}${secure}` });
    }

    // ---- Cloud storage for settings, products, preferences, and draft documents ----
    if (path === '/api/data' && method === 'GET') {
      const kv = new Map(this.sql.exec('SELECT key, value FROM app_data').toArray().map((r) => [r.key, r.value]));
      const parse = (k) => { try { return kv.has(k) ? JSON.parse(kv.get(k)) : null; } catch { return null; } };
      const docs = this.sql.exec('SELECT id, data, updated_at, deleted FROM drafts ORDER BY updated_at DESC').toArray().map((r) => {
        if (r.deleted) return { id: r.id, updated: r.updated_at, deleted: true };
        try { return JSON.parse(r.data); } catch { return null; }
      }).filter(Boolean);
      return json({
        settings: parse('settings'),
        products: parse('products'),
        prefs: parse('prefs') || {},
        docs: docs.filter((d) => !d.deleted),
        deletedDocs: docs.filter((d) => d.deleted).map((d) => ({ id: d.id, updated: d.updated })),
      });
    }
    if (path === '/api/data/settings' && method === 'PUT') {
      if (!body || typeof body !== 'object' || !body.company || typeof body.company !== 'object') throw new Refused(400, 'Settings are not valid');
      const clean = structuredClone(body);
      if (clean.drive && typeof clean.drive === 'object') clean.drive.key = ''; // Drive passcode never goes to Cloudflare
      const now = Date.now();
      this.sql.exec('INSERT INTO app_data (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', 'settings', JSON.stringify(clean), now);
      return json({ ok: true, updatedAt: now });
    }
    if (path === '/api/data/products' && method === 'PUT') {
      if (!Array.isArray(body.products)) throw new Refused(400, 'Products must be a list');
      const clean = body.products.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.name.trim());
      if (!clean.length) throw new Refused(400, 'Keep at least one product');
      const now = Date.now();
      this.sql.exec('INSERT INTO app_data (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', 'products', JSON.stringify(clean), now);
      return json({ ok: true, updatedAt: now });
    }
    if (path === '/api/data/prefs' && method === 'PUT') {
      const existing = this.sql.exec("SELECT value FROM app_data WHERE key = 'prefs'").toArray()[0];
      let prefs = {};
      try { prefs = existing ? JSON.parse(existing.value) : {}; } catch { prefs = {}; }
      if (body.lastProduct !== undefined) prefs.lastProduct = text(body.lastProduct, 80, 'Product');
      if (body.useDrive !== undefined) prefs.useDrive = Boolean(body.useDrive);
      const now = Date.now();
      this.sql.exec('INSERT INTO app_data (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', 'prefs', JSON.stringify(prefs), now);
      return json({ ok: true, updatedAt: now });
    }
    const draft = path.match(/^\/api\/data\/docs\/([a-zA-Z0-9_-]{1,80})$/);
    if (draft && method === 'PUT') {
      const id = draft[1];
      if (!body || body.id !== id || !KINDS.has(body.kind) || !body.fields || typeof body.fields !== 'object') throw new Refused(400, 'This document is not valid');
      const updated = Number(body.updated) || Date.now();
      const existing = this.sql.exec('SELECT updated_at FROM drafts WHERE id = ?', id).toArray()[0];
      if (existing && existing.updated_at > updated) return json({ ok: true, skipped: true, updatedAt: existing.updated_at });
      this.sql.exec('INSERT INTO drafts (id, data, updated_at, deleted) VALUES (?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, deleted = 0', id, JSON.stringify({ ...body, updated }), updated);
      return json({ ok: true, updatedAt: updated });
    }
    if (draft && method === 'DELETE') {
      const id = draft[1];
      const now = Date.now();
      this.sql.exec("INSERT INTO drafts (id, data, updated_at, deleted) VALUES (?, '{}', ?, 1) ON CONFLICT(id) DO UPDATE SET data = '{}', updated_at = excluded.updated_at, deleted = 1", id, now);
      return json({ ok: true, updatedAt: now });
    }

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
    const maxBytes = url.pathname.startsWith('/api/data') ? 5 * 1024 * 1024 : 20000;
    if (Number(request.headers.get('content-length')) > maxBytes) return json({ error: 'This is too big' }, 413);
    try {
      return await env.REGISTER.get(env.REGISTER.idFromName('main')).fetch(request);
    } catch (err) {
      console.error('[patra]', err);
      return json({ error: 'Patra cannot answer right now. Please try again in a minute.' }, 503);
    }
  },
};
