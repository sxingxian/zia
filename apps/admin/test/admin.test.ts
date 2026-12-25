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
    for (const path of ['/admin', '/admin/history', '/admin/bus', '/admin/bus/SG', '/admin/keys/lta', '/admin/style.css', '/admin/files/mark.webp', '/admin/nothing']) {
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

describe('bus switches', () => {
  const turn = (place: string, body: Record<string, string>, who: Who = admin, origin = SITE) => app.request(`${SITE}/admin/bus/${place}`, {
    method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body),
  }, {}, ctx(who));
  const off = async () => (await pg.query<any>('select place, why from app.bus_switches order by place')).rows;
  it('turns a state off after asking, and on again at once', async () => {
    expect(await (await get('/admin/bus/MY.johor')).text()).toContain('Turn off bus times in Johor?');
    expect(await off()).toEqual([]); // looking changes nothing
    const r = await turn('MY.johor', { why: 'timetable' });
    expect([r.status, r.headers.get('location')]).toEqual([303, '/admin/bus?changed=MY.johor']);
    expect(await off()).toEqual([{ place: 'MY.johor', why: 'timetable' }]);
    const text = await (await get('/admin/bus?changed=MY.johor')).text();
    for (const says of ['Johor: bus times are off', 'Off since', 'Families see: “The timetable is being fixed.”', 'Turn on bus times in Johor', 'Turn off bus times in Kedah']) expect(text).toContain(says);
    await turn('MY.johor', { on: '1' });
    expect(await off()).toEqual([]);
    const history = await (await get('/admin/history')).text();
    expect(history).toContain('Johor: bus times turned off');
    expect(history).toContain('Johor: bus times turned on');
  });
  it('keeps what each state was set to when the country goes off', async () => {
    await turn('MY.kedah', { why: 'off' });
    await turn('MY', { why: 'service' });
    expect((await (await get('/admin/bus')).text()).match(/Off with Malaysia/g)).toHaveLength(11);
    await turn('MY', { on: '1' });
    expect(await off()).toEqual([{ place: 'MY.kedah', why: 'off' }]);
  });
  it('changes nothing for others, for no place and for no reason', async () => {
    expect((await turn('SG', { why: 'off' }, null)).status).toBe(403);
    expect((await turn('SG', { why: 'off' }, admin, 'https://evil.example')).status).toBe(403);
    expect((await turn('FR', { why: 'off' })).status).toBe(404);
    expect((await turn('SG', { why: 'constructor' })).headers.get('location')).toBe('/admin/bus/SG');
    expect(await off()).toEqual([]);
  });
  it('says which places wait for a key', async () => {
    expect((await (await get('/admin/bus')).text()).match(/Needs its key/g)).toHaveLength(2);
    await post(KEY);
    expect((await (await get('/admin/bus')).text()).match(/Needs its key/g)).toHaveLength(1);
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
