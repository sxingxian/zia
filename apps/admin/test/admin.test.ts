import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import type { Db } from '@zia/api/src/db';
import { open } from '@zia/api/src/keys';
import { freshDb } from '../../../db/test/helpers';
import { createAdmin, type Deps } from '../src/app';

const SECRET = 'ab'.repeat(32);
const KEY = 'AbC+secret/key==7Q2f';
const SITE = 'https://zia.midnightpoetry.studio';
let pg: PGlite;
let tried: string[];
let answer: Awaited<ReturnType<Deps['tryKey']>>;
let app: ReturnType<typeof createAdmin>;
const db: Db = { run: (_, text, params = []) => pg.transaction(async (tx) => { await tx.query('set local role app_admin'); return (await tx.query(text, params)).rows as never; }) };

beforeEach(async () => {
  pg = await freshDb();
  tried = [];
  answer = 'works';
  app = createAdmin(() => ({ db, secret: SECRET, tryKey: async (name, key) => { tried.push(`${name} ${key}`); return answer; } }), { 'mark.webp': new ArrayBuffer(3) });
});

type Who = { email?: string } | null | undefined;
const ctx = (who: Who) => ({ waitUntil() {}, passThroughOnException() {}, props: {}, ...(who === null ? {} : { access: { aud: 'a', getIdentity: async () => who } }) }) as never;
const admin = { email: 'admin@example.com' };
const get = (path: string, who: Who = admin) => app.request(SITE + path, {}, {}, ctx(who));
const post = (key: string, o: { who?: Who; origin?: string; name?: string } = {}) => app.request(`${SITE}/admin/keys/${o.name ?? 'lta'}`, {
  method: 'POST', headers: { origin: o.origin ?? SITE, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ key }),
}, {}, ctx(o.who === undefined ? admin : o.who));
const rows = async () => (await pg.query<any>("select name, ends, encode(iv, 'hex') as iv, encode(sealed, 'hex') as sealed from app.service_keys")).rows;

describe('who gets in', () => {
  it('answers nobody that Cloudflare Access did not sign in', async () => {
    for (const path of ['/admin', '/admin/history', '/admin/keys/lta', '/admin/style.css', '/admin/files/mark.webp', '/admin/nothing']) {
      expect((await get(path, null)).status, path).toBe(403);
      expect((await get(path, undefined as never)).status).not.toBe(403);
      expect((await get(path, {})).status, path).toBe(403); // a machine's token
    }
    expect((await post(KEY, { who: null })).status).toBe(403);
    expect((await app.request(SITE + '/admin')).status).toBe(403);
    expect((await app.request(SITE + '/admin', { headers: { 'cf-access-authenticated-user-email': 'x@y.z', 'cf-access-jwt-assertion': 'a.b.c' } }, {}, ctx(null))).status).toBe(403);
    expect(tried).toEqual([]);
  });
  it('takes no form from another site', async () => {
    expect((await post(KEY, { origin: 'https://evil.example' })).status).toBe(403);
    expect(tried).toEqual([]);
    expect(await rows()).toEqual([]);
  });
  it('allows no script, no frame and no keeping', async () => {
    const h = (await get('/admin')).headers;
    expect(h.get('content-security-policy')).toMatch(/default-src 'none'.*frame-ancestors 'none'/);
    expect(h.get('content-security-policy')).not.toMatch(/script|unsafe/);
    expect(h.get('cache-control')).toBe('no-store');
  });
});

describe('keys', () => {
  it('tests, locks and saves one, and never shows it again', async () => {
    const r = await post(` ${KEY}\n`);
    expect([r.status, r.headers.get('location')]).toEqual([303, '/admin?saved=lta']);
    expect(tried).toEqual([`lta ${KEY}`]);
    const [k] = await rows();
    expect(await open(SECRET, 'lta', k.iv, k.sealed)).toBe(KEY);
    for (const path of ['/admin?saved=lta', '/admin/keys/lta', '/admin/history']) {
      const text = await (await get(path)).text();
      expect(text).not.toContain('secret/key');
      expect(text).toContain('key added');
    }
    expect(await (await get('/admin')).text()).toContain('Ends in 7Q2f, added');
  });
  it('saves nothing when the key is refused, cannot be tested or is no key', async () => {
    for (const [a, key, status, says] of [['refused', KEY, 422, 'LTA DataMall didn’t accept this key'], ['down', KEY, 503, 'isn’t answering'], ['works', 'two words here', 422, 'doesn’t look like a key'], ['works', 'x', 422, 'doesn’t look like a key']] as const) {
      answer = a;
      const r = await post(key);
      expect(r.status).toBe(status);
      const text = await r.text();
      expect(text).toContain(says);
      expect(text).not.toContain(KEY);
    }
    expect(tried).toHaveLength(2);
    expect(await rows()).toEqual([]);
  });
  it('knows only the services there are', async () => {
    expect((await post(KEY, { name: 'constructor' })).status).toBe(404);
    expect((await get('/admin/keys/other')).status).toBe(404);
    expect((await get('/admin/files/constructor')).status).toBe(404);
  });
  it('says when a key stopped working', async () => {
    await post(KEY);
    await pg.query("select app.service_key_works('lta', 1, false)");
    const text = await (await get('/admin')).text();
    expect(text).toContain('Not working');
    expect(text).toContain('key stopped working');
  });
  it('shows an address as text', async () => {
    expect(await (await get('/admin', { email: '<img src=x>@a.b' })).text()).toContain('&lt;img src=x&gt;@a.b');
  });
});
