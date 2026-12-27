import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import type { Db } from '@zia/api/src/db';
import { open } from '@zia/api/src/keys';
import { asUser, freshDb, h, signIn } from '../../../db/test/helpers';
import { createAdmin, type Deps } from '../src/app';

const SECRET = 'ab'.repeat(32);
const KEY = 'AbC+secret/key==7Q2f';
const SITE = 'https://zia.midnightpoetry.studio';
let pg: PGlite;
let tried: string[], did: string[];
let answer: Awaited<ReturnType<Deps['tryKey']>>;
let app: ReturnType<typeof createAdmin>;
const db: Db = { run: (_, text, params = []) => pg.transaction(async (tx) => { await tx.query('set local role app_admin'); return (await tx.query(text, params)).rows as never; }) };

beforeEach(async () => {
  pg = await freshDb();
  tried = [];
  did = [];
  answer = 'works';
  app = createAdmin(() => ({ db, rooms, secret: SECRET, tryKey: async (name, key) => { tried.push(`${name} ${key}`); return answer; } }), { 'mark.webp': new ArrayBuffer(3) });
});

type Who = { email?: string } | null | undefined;
const ctx = (who: Who) => ({ waitUntil() {}, passThroughOnException() {}, props: {}, ...(who === null ? {} : { access: { aud: 'a', getIdentity: async () => who } }) }) as never;
const admin = { email: 'admin@example.com' };
const rooms = { remove: async (space: string, id: string) => void did.push(`remove ${space} ${id}`), signOut: async (space: string, person: string) => void did.push(`out ${space} ${person}`), endTrip: async (hash: string) => void did.push(`trip ${hash}`), stored: async (): Promise<{ bytes: number; more: boolean; at: number } | null> => null };
const get = (path: string, who: Who = admin) => app.request(SITE + path, {}, {}, ctx(who));
const post = (key: string, o: { who?: Who; origin?: string; name?: string } = {}) => app.request(`${SITE}/admin/keys/${o.name ?? 'lta'}`, {
  method: 'POST', headers: { origin: o.origin ?? SITE, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ key }),
}, {}, ctx(o.who === undefined ? admin : o.who));
const rows = async () => (await pg.query<any>("select name, ends, encode(iv, 'hex') as iv, encode(sealed, 'hex') as sealed from app.service_keys")).rows;

describe('who gets in', () => {
  it('answers nobody that Cloudflare Access did not sign in', async () => {
    for (const path of ['/admin', '/admin/spaces', '/admin/reports', '/admin/reports/6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a11/photo', '/admin/keys', '/admin/history', '/admin/bus', '/admin/bus/SG', '/admin/keys/lta', '/admin/style.css', '/admin/files/mark.webp', '/admin/nothing']) {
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

describe('families', () => {
  const M = '6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a11';
  let mum: string, kid: string, space: string;
  const send = (path: string, body: Record<string, string> = {}, who: Who = admin, origin = SITE) => app.request(SITE + path, {
    method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body),
  }, {}, ctx(who));
  const text = async (path: string) => (await get(path)).text();
  const report = (words = '<b>rude</b>', picture: Uint8Array | null = null, drawing: string | null = null, message = M) => asUser(pg, mum, 'select app.report_message($1, $2, $3, $4, 5000, $5, $6)', [space, message, kid, words, picture, drawing]);
  beforeEach(async () => {
    [mum, kid] = await Promise.all(['mum', 'kid'].map(async (n) => (await signIn(pg, `${n}@x.co`)).id)) as [string, string];
    await pg.query(`update app.users set display_name = initcap(split_part(email, '@', 1))`);
    space = (await asUser(pg, mum, `select app.create_space('The <Tans>') id`))[0].id;
    await asUser(pg, mum, `select app.create_invite($1, $2, 'child', 1)`, [space, h('i')]);
    await asUser(pg, kid, 'select app.accept_invite($1)', [h('i')]);
  });

  it('counts, and lists the newest spaces', async () => {
    const t = await text('/admin');
    for (const says of ['of 1, in the last 7 days', '2 new this week', '0% of all people', 'Nothing waits', 'The &lt;Tans&gt;', 'within the hour']) expect(t).toContain(says);
    expect(t.match(/class="hear">\w+day/g)).toHaveLength(14);
    expect(t).not.toContain('@x.co');
  });
  it('finds a space by name, owner or a whole email address', async () => {
    for (const q of ['tan', 'MUM', 'kid@x.co', '']) expect(await text(`/admin/spaces?q=${encodeURIComponent(q)}`), q).toContain('The &lt;Tans&gt;');
    for (const q of ['kid@', '%', '_', "'"]) expect(await text(`/admin/spaces?q=${encodeURIComponent(q)}`), q).toContain('No space found');
    expect((await get('/admin/spaces?from=-5&q=')).status).toBe(200);
    expect(await text('/admin/spaces?from=1e9')).toContain('Newer');
  });
  it('shows what was reported, and nothing in it can act', async () => {
    await report('<b>rude</b>', new Uint8Array([255, 216, 9]), JSON.stringify([{ c: 1, p: [10, 20, 30, 40, '"/><script>', 5] }]));
    const t = await text('/admin/reports');
    for (const says of ['&lt;b&gt;rude&lt;/b&gt;', 'Child', 'Reported by Mum', 'd="M10 20 L30 40 NaN 5"', 'stroke="#C7315F"']) expect(t).toContain(says);
    expect(t).not.toContain('<script');
    const photo = await get(`/admin/reports/${M}/photo`);
    expect([photo.headers.get('content-type'), photo.headers.get('cache-control'), [...new Uint8Array(await photo.arrayBuffer())]]).toEqual(['image/jpeg', 'no-store', [255, 216, 9]]);
    expect((await get('/admin/reports/nothing/photo')).status).toBe(404);
  });
  it('removes it from the family, and forgets the copy', async () => {
    await report();
    expect(await text(`/admin/reports/${M}`)).toContain('What should happen?');
    expect(did).toEqual([]);
    expect((await send(`/admin/reports/${M}`, { what: 'remove' })).headers.get('location')).toBe('/admin/reports?did=remove');
    expect(did).toEqual([`remove ${space} ${M}`]);
    expect((await pg.query<any>('select text, done_at is not null done from app.reports')).rows).toEqual([{ text: '-', done: true }]);
    expect(await text('/admin/history')).toContain('A report: removed from the family');
    expect((await send(`/admin/reports/${M}`, { what: 'remove' })).headers.get('location')).toBe('/admin/reports?did=gone');
    expect(did).toHaveLength(1);
  });
  it('closes an account and opens it again', async () => {
    await report();
    await pg.query(`insert into app.trips (hash, user_id) values (decode(repeat('ab', 32), 'hex'), $1)`, [kid]);
    await send(`/admin/reports/${M}`, { what: 'close' });
    expect(did).toEqual([`remove ${space} ${M}`, `out ${space} ${kid}`, `trip ${'ab'.repeat(32)}`]);
    expect(await text('/admin/reports')).toContain('kid@x.co. Closed');
    await send(`/admin/closed/${kid}`);
    expect(await text('/admin/reports')).not.toContain('kid@x.co');
    expect(await text('/admin/history')).toMatch(/An account: opened again[^]*A report: removed, and the account closed/);
  });
  it('shows how full the storage for moments is, and opens without that too', async () => {
    const { stored } = rooms;
    expect(await text('/admin')).toContain('Not counted yet');
    rooms.stored = async () => ({ bytes: 3.21e9, more: false, at: 0 });
    expect(await text('/admin')).toMatch(/3\.2 GB<[^]*of 10 GB free/);
    rooms.stored = async () => ({ bytes: 9e9, more: false, at: 0 });
    expect(await text('/admin')).toContain('Nearly at the free 10 GB');
    rooms.stored = async () => ({ bytes: 25e9, more: true, at: 0 });
    expect(await text('/admin')).toMatch(/Over 25\.0 GB<[^]*Backblaze bills what is over 10 GB/);
    rooms.stored = async () => { throw new Error('down'); };
    expect(await text('/admin')).toContain('Not counted yet');
    rooms.stored = stored;
  });
  it('decides nothing for others, without a choice, or when a room does not answer', async () => {
    await report();
    expect((await send(`/admin/reports/${M}`, { what: 'close' }, null)).status).toBe(403);
    expect((await send(`/admin/reports/${M}`, { what: 'close' }, admin, 'https://evil.example')).status).toBe(403);
    expect((await send(`/admin/closed/${kid}`, {}, null)).status).toBe(403);
    expect((await send(`/admin/reports/${M}`, { what: 'constructor' })).headers.get('location')).toBe(`/admin/reports/${M}`);
    const { remove } = rooms;
    rooms.remove = async () => { throw new Error('down'); };
    expect((await send(`/admin/reports/${M}`, { what: 'close' })).status).toBe(500);
    rooms.remove = remove;
    expect(did).toEqual([]);
    expect((await pg.query('select 1 from app.reports where done_at is null')).rows).toHaveLength(1);
    expect((await pg.query('select 1 from app.users where blocked_at is not null')).rows).toHaveLength(0);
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
    expect([r.status, r.headers.get('location')]).toEqual([303, '/admin/keys?saved=lta']);
    expect(tried).toEqual([`lta ${KEY}`]);
    const [k] = await rows();
    expect(await open(SECRET, 'lta', k.iv, k.sealed)).toBe(KEY);
    for (const path of ['/admin/keys?saved=lta', '/admin/keys/lta', '/admin/history']) {
      const text = await (await get(path)).text();
      expect(text).not.toContain('secret/key');
      expect(text).toContain('key added');
    }
    expect(await (await get('/admin/keys')).text()).toContain('Ends in 7Q2f, added');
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
  it('takes the key file of Google Play, and keeps only what it needs of it', async () => {
    const pem = `-----BEGIN PRIVATE KEY-----\n${'A'.repeat(1_600)}\n-----END PRIVATE KEY-----\n`;
    const file = { type: 'service_account', project_id: 'x', private_key_id: 'ab12cd34ef', private_key: pem, client_email: 'p@x-1.iam.gserviceaccount.com', client_x509_cert_url: 'https://x' };
    expect(await (await post(KEY, { name: 'play' })).text()).toContain('doesn’t look like a key file');
    expect(await (await get('/admin/keys/play')).text()).toContain('<textarea');
    expect((await post(JSON.stringify(file, null, 2), { name: 'play' })).headers.get('location')).toBe('/admin/keys?saved=play');
    const [k] = await rows();
    expect(k.ends).toBe('34ef');
    expect(JSON.parse(await open(SECRET, 'play', k.iv, k.sealed))).toEqual({ client_email: file.client_email, private_key: pem, private_key_id: file.private_key_id });
  });
  it('knows only the services there are', async () => {
    expect((await post(KEY, { name: 'constructor' })).status).toBe(404);
    expect((await get('/admin/keys/other')).status).toBe(404);
    expect((await get('/admin/files/constructor')).status).toBe(404);
  });
  it('says when a key stopped working', async () => {
    await post(KEY);
    await pg.query("select app.service_key_works('lta', 1, false)");
    const text = await (await get('/admin/keys')).text();
    expect(text).toContain('Not working');
    expect(text).toContain('key stopped working');
  });
  it('shows an address as text', async () => {
    expect(await (await get('/admin', { email: '<img src=x>@a.b' })).text()).toContain('&lt;img src=x&gt;@a.b');
  });
});
