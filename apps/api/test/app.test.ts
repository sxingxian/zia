import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb } from '../../../db/test/helpers';
import { createApp, renewPlus, upkeep, type Deps } from '../src/app';
import { reviewer } from '../src/keys';
import type { Bought } from '../src/plus';
import type { Db } from '../src/db';
import { PHOTO_PATTERN, type Live, type Place, type Rules, type SosAct } from '@zia/shared';
import { PHOTO, TOO_TALL } from './photo.fixtures';

let pg: PGlite;
let sent: Record<string, string>;
let app: ReturnType<typeof createApp>;
let room: Rules[]; // what the live room was told
let roomDown: number; // how many calls to it fail
let passes: { space: string; user: string; session: string; pass: string; until: number }[];
let places: Record<string, Place | null>; let ride: Live['ride']; // what the room knows
let shots: { space: string; user: string; id: string; small: Uint8Array; big: Uint8Array }[];
let helped: { space: string; user: string; act: SosAct }[]; let sosDown: number; // SOS messages to the room
let cleared: string[]; // rooms that were emptied
let asked: number; // queries to the database

const testDb = (pg: PGlite): Db => ({
  run: (userId, text, params = []) =>
    pg.transaction(async (tx) => {
      await tx.query('set local role app_user');
      await tx.query("select set_config('app.user_id', $1, true)", [userId ?? '']);
      return (await tx.query(text, params)).rows as never;
    }),
});

let said: { id: string; by: string; text: string; print?: string } | null = null; // a message in the room

let given: { user: string; id: string; bytes: number }[], wide: number;
let full: { id: string; bytes: number }[], asks: { by: string; whom: string }[], bin: Record<string, Uint8Array>;
let deps: Deps, known: Record<string, Bought>, told: string[], shopDown = false;
beforeEach(async () => {
  pg = await freshDb();
  sent = {};
  room = [];
  roomDown = 0;
  passes = []; given = []; wide = 1e9; full = []; asks = []; bin = {};
  helped = []; sosDown = 0; shots = [];
  said = null; cleared = [];
  places = {}; ride = undefined;
  const db = testDb(pg);
  known = {}; told = []; shopDown = false;
  const down = () => { if (shopDown) throw new Error('down'); };
  deps = { db: { run: (...a) => { asked++; return db.run(...a); } }, pepper: 'p'.repeat(32), mail: async (to, code, why) => void (sent[why === 'delete' ? `delete ${to}` : to] = code),
    rooms: {
      sync: async (_, rules) => { if (roomDown-- > 0) throw new Error('down'); room.push(rules); },
      connect: async (space, user) => Response.json({ space, user }),
      grant: async (space, user, session, pass, until) => {
        const ok = !!room.at(-1)?.people.some((p) => p.id === user && p.sharing);
        if (ok) passes.push({ space, user, session, pass, until });
        return ok;
      },
      report: async (space, pass) => (passes.some((p) => p.space === space && p.pass === pass) ? { pausedUntil: null } : null),
      live: async () => room.at(-1)!.people.map((p) => ({ ...p, place: p.sharing && !p.pausedUntil ? places[p.id] ?? null : null, ...(ride && places[p.id] && { ride }) })),
      sos: async (space, user, act) => { if (sosDown-- > 0) throw new Error('down'); helped.push({ space, user, act }); return act.do === 'start' ? !act.practice : false; },
      pastSos: async () => [],
      clear: async (space) => void cleared.push(space),
      message: async (_, user, id) => (said && said.id === id && said.by !== user ? { by: said.by, at: 5_000, text: said.text, picture: null, print: said.print ?? null, drawing: null } : null),
      give: async (_, user, id, ask, photo) => { if (ask !== 'asked') return false; given.push({ user, id, bytes: photo.length }); return true; },
      keepPicture: async (space, user, id, small, big) => { shots.push({ space, user, id, small, big }); return 'ok'; },
      picture: async (space, user, id) => (shots.some((x) => x.space === space && x.id === id) && room.at(-1)?.people.some((p) => p.id === user) ? { name: `room/${id}/big` } : null),
      mayFull: async (_, __, id) => (room.at(-1)?.plan?.plus && room.at(-1)!.plan!.full ? { put: `room/${id}/full`, bytes: 6_000_000, pixels: wide } : 'no'),
      keptFull: async (_, __, id, bytes) => { full.push({ id, bytes }); },
      asked: async (_, by, whom) => { asks.push({ by, whom }); },
      end: async (_, session) => { if (roomDown-- > 0) throw new Error('down'); passes = passes.filter((p) => p.session !== session); },
    },
    photos: { put: async (name: string, b: Uint8Array) => { bin[name] = b; }, get: async (name: string) => (name.endsWith('big') ? new TextEncoder().encode('ab') : null) } as never,
    secret: 'ab'.repeat(32),
    shop: { ready: async () => true, look: async (t) => { down(); return known[t] ?? null; }, tell: async (t) => { down(); told.push(t); known[t]!.told = true; } },
  };
  app = createApp(() => deps);
});

type Opts = { token?: string; body?: unknown; method?: string; csrf?: boolean; native?: boolean };
async function call(path: string, o: Opts = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (o.csrf !== false) headers['x-zia-csrf'] = '1';
  if (o.token) headers.authorization = `Bearer ${o.token}`;
  if (o.native) headers['x-zia-client'] = 'native';
  const res = await app.request('/api/v1' + path, {
    method: o.method ?? (o.body === undefined ? 'GET' : 'POST'),
    headers,
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
  return { status: res.status, json: (await res.json()) as any, res };
}

async function signIn(email: string) {
  await call('/auth/start', { body: { email } });
  const r = await call('/auth/verify', { body: { email, code: sent[email] }, native: true });
  return r.json.token as string;
}

describe('sign-in', () => {
  it('signs in with an emailed code and reads /me', async () => {
    expect((await call('/auth/start', { body: { email: 'Mum@Example.com ' } })).status).toBe(200);
    expect(sent['mum@example.com']).toMatch(/^\d{6}$/);
    const t = await signIn('mum@example.com');
    const me = await call('/me', { token: t });
    expect(me.json).toMatchObject({ email: 'mum@example.com', displayName: null });
  });

  it('web sign-in sets a host-only, http-only, strict cookie and returns no token', async () => {
    await call('/auth/start', { body: { email: 'a@b.co' } });
    const r = await call('/auth/verify', { body: { email: 'a@b.co', code: sent['a@b.co'] } });
    expect(r.json).toEqual({ ok: true });
    const c = r.res.headers.get('set-cookie')!;
    expect(c).toMatch(/^__Host-zia_session=/);
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/Secure/);
    expect(c).toMatch(/SameSite=Strict/);
  });

  it('rejects a wrong code, and a used code', async () => {
    await call('/auth/start', { body: { email: 'a@b.co' } });
    const bad = sent['a@b.co'] === '000000' ? '111111' : '000000';
    expect((await call('/auth/verify', { body: { email: 'a@b.co', code: bad } })).json.error.code).toBe('wrong_code');
    const code = sent['a@b.co'];
    expect((await call('/auth/verify', { body: { email: 'a@b.co', code } })).status).toBe(200);
    expect((await call('/auth/verify', { body: { email: 'a@b.co', code } })).json.error.code).toBe('expired');
  });

  it('lets Google’s reviewers in with a code that stays the same, and nobody else', async () => {
    const it = 'long-secret-name@zia.invalid', body = { email: it, code: '482913' };
    const start = () => call('/auth/start', { body: { email: it } });
    await start(); expect((await call('/auth/verify', { body })).json.error.code).toBe('wrong_code'); // no admin has set it
    deps.reviewer = reviewer((ask) => ask('482913:long-secret-name@zia.invalid'));
    await start(); expect((await call('/auth/verify', { body: { ...body, code: '482914' } })).json.error.code).toBe('wrong_code');
    const t = (await call('/auth/verify', { body, native: true })).json.token;
    expect((await call('/auth/verify', { body })).json.error.code).toBe('expired'); // each time it is asked for, once
    await start(); expect((await call('/auth/verify', { body })).status).toBe(200);
    const other = { email: 'another-name@zia.invalid', code: '482913' };
    await call('/auth/start', { body: { email: other.email } }); expect((await call('/auth/verify', { body: other })).json.error.code).toBe('wrong_code');
    expect(sent).toEqual({}); // no email goes to an address that cannot be
    await signIn('a@b.co'); expect(sent['a@b.co']).not.toBeUndefined();
    await call('/me/delete/code', { token: t, body: {} });
    expect((await call('/me/delete', { token: t, body: { code: '482913', families: {} } })).status).toBe(200);
    expect((await call('/me', { token: t })).status).toBe(401);
  });

  it('rate limits code requests per email', async () => {
    for (let i = 0; i < 5; i++) await call('/auth/start', { body: { email: 'a@b.co' } });
    expect((await call('/auth/start', { body: { email: 'a@b.co' } })).status).toBe(429);
  });

  it('needs the CSRF header on writes', async () => {
    expect((await call('/auth/start', { body: { email: 'a@b.co' }, csrf: false })).status).toBe(403);
  });

  it('refuses requests without a valid session, and after sign-out', async () => {
    expect((await call('/me')).status).toBe(401);
    expect((await call('/me', { token: 'nope' })).status).toBe(401);
    const t = await signIn('a@b.co');
    expect((await call('/auth/sign-out', { token: t, body: {} })).status).toBe(200);
    expect((await call('/me', { token: t })).status).toBe(401);
  });

  it('validates input', async () => {
    expect((await call('/auth/start', { body: { email: 'not-an-email' } })).status).toBe(400);
    const t = await signIn('a@b.co');
    expect((await call('/me', { token: t, method: 'PATCH', body: { avatar: '<script>' } })).status).toBe(400);
    const ok = await call('/me', { token: t, method: 'PATCH', body: { displayName: 'Mum', avatar: 'pal:bunny' } });
    expect(ok.json).toMatchObject({ displayName: 'Mum', avatar: 'pal:bunny' });
  });
});

describe('spaces and invites', () => {
  it('runs the family flow: create, invite a child, join, see members', async () => {
    const mum = await signIn('mum@x.co');
    const kid = await signIn('kid@x.co');
    const space = await call('/spaces', { token: mum, body: { name: 'Tan family' } });
    expect(space.status).toBe(201);
    const inv = await call(`/spaces/${space.json.id}/invites`, { token: mum, body: { role: 'child' } });
    expect(inv.json.code).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);
    // codes are typed loosely: lower case with a dash still works
    const loose = inv.json.code.toLowerCase().replace(/^(.{5})/, '$1-');
    expect((await call('/invites/accept', { token: kid, body: { code: loose } })).json.spaceId).toBe(space.json.id);
    const members = await call(`/spaces/${space.json.id}/members`, { token: kid });
    expect(members.json.map((m: any) => m.role).sort()).toEqual(['child', 'owner']);
    expect(JSON.stringify(members.json)).not.toContain('@');
    expect((await call('/spaces', { token: kid })).json).toEqual([
      { id: space.json.id, name: 'Tan family', role: 'child', members: 2, home: null, ends: null, place: null, plus: false, full: true, keep: null, offer: null },
    ]);
  });

  it('keeps families apart', async () => {
    const a = await signIn('a@x.co');
    const b = await signIn('b@x.co');
    const s = await call('/spaces', { token: a, body: { name: 'A' } });
    expect((await call(`/spaces/${s.json.id}/members`, { token: b })).status).toBe(404);
    expect((await call(`/spaces/${s.json.id}/invites`, { token: b, body: { role: 'adult' } })).status).toBe(403);
    expect((await call('/spaces', { token: b })).json).toEqual([]);
    expect((await call('/spaces/not-a-uuid/members', { token: a })).status).toBe(404);
  });

  it('lets nobody in whose account an admin closed, and says so only with the right code', async () => {
    const t = await signIn('a@x.co');
    await pg.query('update app.users set blocked_at = now()');
    await pg.query('update app.sessions set revoked_at = now()');
    expect((await call('/me', { token: t })).status).toBe(401);
    await call('/auth/start', { body: { email: 'a@x.co' } });
    const right = sent['a@x.co'];
    expect((await call('/auth/verify', { body: { email: 'a@x.co', code: right === '000000' ? '111111' : '000000' } })).json.error.code).toBe('wrong_code');
    expect(await call('/auth/verify', { body: { email: 'a@x.co', code: right } })).toMatchObject({ status: 403, json: { error: { code: 'closed' } } });
  });

  it('asks for a plan for a second owned space', async () => {
    const a = await signIn('a@x.co');
    await call('/spaces', { token: a, body: { name: 'One' } });
    const r = await call('/spaces', { token: a, body: { name: 'Two' } });
    expect(r.status).toBe(402);
    expect(r.json.error.code).toBe('plan_required');
  });

  describe('Zia Plus', () => {
    const TOKEN = 'purchase-token.of-google-play_1', soon = () => new Date(Date.now() + 86_400_000).toISOString();
    const own = async (t: string, name: string) => (await call('/spaces', { token: t, body: { name } })).status;
    const buy = async (t: string, more: Partial<Bought> = {}, token = TOKEN) => {
      const { account } = (await call('/me/plus', { token: t })).json;
      known[token] = { state: 'on', until: soon(), renews: true, told: false, account, ...more };
      return call('/me/plus', { token: t, body: { token } });
    };
    const age = () => pg.query(`update app.plus set checked_at = now() - interval '2 hours'`);

    it('opens up to ten spaces, and Google hears that we have it', async () => {
      const a = await signIn('a@x.co');
      await own(a, 'One');
      expect((await call('/me/plus', { token: a })).json).toMatchObject({ state: 'none', until: null, ready: true, account: expect.stringMatching(/^[0-9a-f]{64}$/) });
      expect((await buy(a)).json).toMatchObject({ state: 'on', renews: true });
      expect(told).toEqual([TOKEN]);
      expect((await pg.query<any>('select told, sealed from app.plus')).rows[0].told).toBe(true);
      for (let i = 2; i <= 10; i++) expect(await own(a, `${i}`)).toBe(201);
      expect((await call('/spaces', { token: a, body: { name: '11' } })).json.error.code).toBe('too_many_spaces');
    });
    it('is nobody else’s, and not for a made-up purchase', async () => {
      const [a, b] = [await signIn('a@x.co'), await signIn('b@x.co')];
      await buy(a);
      expect((await call('/me/plus', { token: b, body: { token: TOKEN } })).json.error.code).toBe('not_yours');
      expect((await call('/me/plus', { token: b, body: { token: 'made-up-but-long-enough' } })).status).toBe(404);
      expect((await call('/me/plus', { token: b, body: { token: '../../x' } })).status).toBe(400);
      expect((await call('/me/plus', { token: b })).json.state).toBe('none');
      shopDown = true;
      expect((await call('/me/plus', { token: b, body: { token: TOKEN } })).json.error.code).toBe('shop_off');
    });
    it('counts from the payment on, and ends without taking anything away', async () => {
      const a = await signIn('a@x.co');
      await own(a, 'One');
      expect((await buy(a, { state: 'pending', until: null })).json.state).toBe('pending');
      expect(told).toEqual([]);
      expect(await own(a, 'Two')).toBe(402);
      known[TOKEN] = { ...known[TOKEN]!, state: 'on', until: soon() };
      await age();
      await renewPlus(deps);
      expect(told).toEqual([TOKEN]);
      expect(await own(a, 'Two')).toBe(201);
      known[TOKEN] = { ...known[TOKEN]!, state: 'ended', until: new Date(0).toISOString() };
      await age();
      expect((await call('/me/plus', { token: a })).json.state).toBe('ended');
      expect(await own(a, 'Three')).toBe(402);
      expect((await call('/spaces', { token: a })).json).toHaveLength(2);
    });
    it('is asked for again when it ran out, and stays when Google does not answer', async () => {
      const a = await signIn('a@x.co');
      await own(a, 'One');
      await buy(a);
      await pg.query(`update app.plus set until = now() - interval '1 minute', checked_at = now() - interval '2 hours'`);
      expect(await own(a, 'Two')).toBe(201); // Google says it was renewed
      await age();
      shopDown = true;
      expect((await call('/me/plus', { token: a })).json).toMatchObject({ state: 'on' });
      shopDown = false;
      delete known[TOKEN]; // it is paid, so this is a fault of ours
      expect((await call('/me/plus', { token: a })).json).toMatchObject({ state: 'on' });
      expect(await own(a, 'Three')).toBe(201);
    });
    it('is not ended by an older purchase that comes late', async () => {
      const a = await signIn('a@x.co');
      await buy(a);
      expect((await buy(a, { state: 'ended' }, 'an-older-purchase-token')).json.state).toBe('on');
    });
  });

  it('answers a wrong invite code with 404', async () => {
    const a = await signIn('a@x.co');
    expect((await call('/invites/accept', { token: a, body: { code: '2222222222' } })).status).toBe(404);
  });
});

describe('live location', () => {
  async function family() {
    const [mum, kid, other] = [await signIn('mum@x.co'), await signIn('kid@x.co'), await signIn('other@x.co')];
    const id = (await call('/spaces', { token: mum, body: { name: 'Tans' } })).json.id as string;
    const inv = await call(`/spaces/${id}/invites`, { token: mum, body: { role: 'child' } });
    await call('/invites/accept', { token: kid, body: { code: inv.json.code } });
    const ids = Object.fromEntries((await call(`/spaces/${id}/members`, { token: mum })).json.map((m: any) => [m.role, m.id]));
    return { mum, kid, other, id, ids };
  }
  const live = (id: string, headers: Record<string, string>) => app.request(`https://zia.test/api/v1/spaces/${id}/live`, { headers: { upgrade: 'websocket', ...headers } });

  it('opens the live room only for members, and only from our own page', async () => {
    const { mum, other, id, ids } = await family();
    const ok = await live(id, { authorization: `Bearer ${mum}` });
    expect(await ok.json()).toEqual({ space: id, user: ids.owner });
    expect((await live(id, { authorization: `Bearer ${other}` })).status).toBe(403);
    expect((await live(id, {})).status).toBe(403);
    expect((await live(id, { authorization: 'Bearer nope' })).status).toBe(401);
    const cookie = `__Host-zia_session=${mum}`;
    expect((await live(id, { cookie, origin: 'https://evil.test' })).status).toBe(403);
    expect((await live(id, { cookie })).status).toBe(403);
    expect((await live(id, { cookie, origin: 'https://zia.test' })).status).toBe(200);
  });

  it('tells the room about every change of the rules', async () => {
    const { mum, kid, id, ids } = await family();
    expect(room.at(-1)!.people).toHaveLength(2); // the newcomer
    await call(`/spaces/${id}/sharing`, { token: kid, body: {} });
    expect(room.at(-1)!.people.find((p) => p.id === ids.child)).toMatchObject({ id: ids.child, sharing: true, pausedUntil: null });
    expect((await call(`/spaces/${id}/members/${ids.child}/pause`, { token: kid, body: { hours: 1 } })).status).toBe(200);
    const until = room.at(-1)!.people.find((p) => p.id === ids.child)!.pausedUntil!;
    expect(Math.abs(until - Date.now() - 3600e3)).toBeLessThan(60_000);
    expect((await call(`/spaces/${id}/members`, { token: mum })).json.find((m: any) => m.role === 'child')).toMatchObject({ sharing: true, pausedUntil: until, pauseLocked: false });

    await call(`/spaces/${id}/members/${ids.child}/lock`, { token: mum, body: { locked: true } });
    expect(room.at(-1)!.people.find((p) => p.id === ids.child)!.pausedUntil).toBeNull();
    const no = await call(`/spaces/${id}/members/${ids.child}/pause`, { token: kid, body: { hours: 1 } });
    expect([no.status, no.json.error.code]).toEqual([403, 'pause_locked']);
    expect((await call(`/spaces/${id}/members/${ids.child}/pause`, { token: mum, body: { hours: 9 } })).status).toBe(400);

    await call(`/spaces/${id}/members/${ids.child}`, { token: mum, method: 'DELETE' });
    expect(room.at(-1)!.people.map((p) => p.id)).toEqual([ids.owner]);
    const revs = room.map((r) => r.rev);
    expect(revs).toEqual([...revs].sort((a, b) => a - b));
  });

  it('shares a child’s bus rides when a guardian says so', async () => {
    const { mum, kid, other, id, ids } = await family();
    const set = (token: string, who: string, on: unknown) => call(`/spaces/${id}/members/${who}/rides`, { token, body: { on } });
    expect((await set(mum, ids.child, true)).status).toBe(200);
    const mine = (await call(`/spaces/${id}/members`, { token: kid })).json.find((m: any) => m.role === 'child');
    expect(mine.shareRides).toBe(true);
    for (const [token, who] of [[kid, ids.child], [other, ids.child], [mum, ids.owner]]) expect((await set(token!, who, false)).status).toBe(403);
    expect((await set(mum, ids.child, 'yes')).status).toBe(400);
  });

  it('never says a pause worked when the room did not hear of it', async () => {
    const { mum, id, ids } = await family();
    roomDown = 1; // one hiccup is tried again
    expect((await call(`/spaces/${id}/members/${ids.owner}/pause`, { token: mum, body: { hours: 1 } })).status).toBe(200);
    roomDown = 2;
    expect((await call(`/spaces/${id}/members/${ids.owner}/pause`, { token: mum, body: { hours: 1 } })).status).toBe(500);
  });

  it('gives a pass that can only tell one family where its owner is, without the database', async () => {
    const { mum, kid, other, id, ids } = await family();
    const spot = { lon: 103.85, lat: 1.29, acc: 12, moving: true, battery: 62 };
    const ask = (token: string) => call(`/spaces/${id}/pass`, { token, body: {} });
    expect((await ask(kid)).json.error.code).toBe('not_sharing');
    expect((await ask(other)).status).toBe(403);
    await call(`/spaces/${id}/sharing`, { token: kid, body: {} });
    const got = await ask(kid);
    expect(got.status).toBe(201);
    expect(got.json.until - Date.now()).toBeGreaterThan(13.9 * 86400e3);
    expect(passes[0]).toMatchObject({ space: id, user: ids.child });
    expect(got.json.pass).not.toContain(passes[0]!.pass); // the room only knows its hash

    asked = 0;
    const pass = got.json.pass as string;
    expect((await call('/here', { token: pass, body: spot })).json).toEqual({ pausedUntil: null });
    const [space, secret, mac] = pass.split('.') as [string, string, string];
    for (const bad of ['', kid, `${space}.${secret}`, `${space}.${secret}.${'0'.repeat(64)}`, `${ids.child}.${secret}.${mac}`, `${space}.${'A'.repeat(43)}.${mac}`]) {
      expect((await call('/here', { token: bad, body: spot })).json.error.code).toBe('pass_ended');
    }
    expect((await call('/here', { token: pass, body: { ...spot, lat: 99 } })).status).toBe(400);
    expect((await call('/here', { token: pass, body: { ride: null } })).json).toEqual({ pausedUntil: null });
    expect((await call('/here', { token: pass, body: { ride: { no: 'Call me!' } } })).status).toBe(400);
    expect((await call('/here', { token: pass, body: spot, csrf: false })).status).toBe(403);
    expect(asked).toBe(0);
    // it opens nothing else
    for (const path of ['/me', '/spaces', `/spaces/${id}/members`]) expect((await call(path, { token: pass })).status).toBe(401);
    expect((await live(id, { authorization: `Bearer ${pass}` })).status).toBe(401);

    // signing out on this phone ends it, on another one does not, and one hiccup of the room is tried again
    await call('/auth/sign-out', { token: mum, body: {} });
    expect((await call('/here', { token: pass, body: spot })).status).toBe(200);
    roomDown = 1;
    await call('/auth/sign-out', { token: kid, body: {} });
    expect((await call('/here', { token: pass, body: spot })).status).toBe(401);
  });

  it('shows who looked, and keeps the home for guardians to set', async () => {
    const { mum, kid, other, id, ids } = await family();
    await call(`/spaces/${id}/members/${ids.child}/look`, { token: mum, body: {} });
    const looks = (await call(`/spaces/${id}/looks`, { token: kid })).json;
    expect(looks).toEqual([{ viewerId: ids.owner, at: expect.any(Number) }]);
    expect((await call(`/spaces/${id}/looks`, { token: other })).json).toEqual([]);
    expect((await call(`/spaces/${id}/members/${ids.child}/look`, { token: other, body: {} })).status).toBe(403);
    expect((await call(`/spaces/${id}/home`, { token: kid, method: 'PUT', body: { lon: 1, lat: 1 } })).status).toBe(403);
    await call(`/spaces/${id}/home`, { token: mum, method: 'PUT', body: { lon: 103.8, lat: 1.35 } });
    expect((await call('/spaces', { token: kid })).json[0].home).toEqual({ lon: 103.8, lat: 1.35 });
  });
});

describe('own photos', () => {
  it('are seen by the family only, and are gone once an animal is chosen again', async () => {
    const [mum, dad, other] = [await signIn('mum@x.co'), await signIn('dad@x.co'), await signIn('else@x.co')];
    const id = (await call('/spaces', { token: mum, body: { name: 'Tan family' } })).json.id;
    const { code } = (await call(`/spaces/${id}/invites`, { token: mum, body: { role: 'guardian' } })).json;
    await call('/invites/accept', { token: dad, body: { code } });

    const put = await call('/me/photo', { token: mum, method: 'PUT', body: { jpeg: PHOTO } });
    expect(put.json.avatar).toMatch(PHOTO_PATTERN);
    expect((await call(`/spaces/${id}/members`, { token: dad })).json[0].avatar).toBe(put.json.avatar);
    const get = (token: string) => app.request(`/api/v1/photos/${put.json.avatar.slice(6)}`, { headers: { authorization: `Bearer ${token}` } });
    const seen = await get(dad);
    expect([seen.status, seen.headers.get('content-type'), seen.headers.get('x-content-type-options')]).toEqual([200, 'image/jpeg', 'nosniff']);
    expect(seen.headers.get('cache-control')).toMatch(/^private/);
    expect(Buffer.from(await seen.arrayBuffer()).toString('latin1')).not.toContain('SECRET');
    expect((await get(other)).status).toBe(404);

    // a new name keeps the photo, an animal does not
    await call('/me', { token: mum, method: 'PATCH', body: { displayName: 'Mum' } });
    expect((await get(mum)).status).toBe(200);
    await call('/me', { token: mum, method: 'PATCH', body: { avatar: 'pal:bunny' } });
    expect((await get(mum)).status).toBe(404);
  });

  it('must be small, square photos, and set through their own address', async () => {
    const t = await signIn('mum@x.co');
    const put = async (jpeg: string) => (await call('/me/photo', { token: t, method: 'PUT', body: { jpeg } })).status;
    expect(await put(TOO_TALL)).toBe(400);
    expect(await put('PHN2Zz4=')).toBe(400);
    expect(await put('A'.repeat(54_004))).toBe(400);
    expect(await put('A'.repeat(60_000))).toBe(413);
    expect((await call('/me', { token: t, method: 'PATCH', body: { avatar: `photo:${'a'.repeat(32)}` } })).status).toBe(400);
  });
});

describe('deleting an account', () => {
  it('needs its own code, tells the room, and ends every sign-in', async () => {
    const [mum, tablet, dad] = [await signIn('mum@x.co'), await signIn('mum@x.co'), await signIn('dad@x.co')];
    const { id } = (await call('/spaces', { token: mum, body: { name: 'Tans' } })).json;
    const { code: invite } = (await call(`/spaces/${id}/invites`, { token: mum, body: { role: 'adult' } })).json;
    await call('/invites/accept', { token: dad, body: { code: invite } });
    const dadId = (await call('/me', { token: dad })).json.id;
    await call('/auth/start', { body: { email: 'mum@x.co' } });
    const go = (code: string, families: unknown = { [id]: dadId }) => call('/me/delete', { token: mum, body: { code, families } });
    expect((await go(sent['mum@x.co']!)).json.error.code).toBe('expired'); // the code for signing in
    expect((await call('/me/delete/code', { token: mum, body: {} })).status).toBe(200);
    const code = sent['delete mum@x.co']!;
    expect(code).toMatch(/^\d{6}$/);
    expect((await go(code === '000000' ? '111111' : '000000')).json.error.code).toBe('wrong_code');
    expect((await go(code, {})).json.error.code).toBe('heir_needed');
    expect((await go(code, { [id]: 'dad' })).status).toBe(400);
    roomDown = 2; // the third try gets through
    expect((await go(code)).status).toBe(200);
    expect(room.at(-1)!.people.map((p) => p.id)).toEqual([dadId]);
    for (const token of [mum, tablet]) expect((await call('/me', { token })).status).toBe(401);
    expect((await call('/spaces', { token: dad })).json[0]).toMatchObject({ role: 'owner', members: 1 });
  });

  it('succeeds when the room is down, and needs a session and the CSRF header', async () => {
    const t = await signIn('a@b.co');
    const { id } = (await call('/spaces', { token: t, body: { name: 'Alone' } })).json;
    expect((await call('/me/delete/code', { body: {} })).status).toBe(401);
    expect((await call('/me/delete/code', { token: t, body: {}, csrf: false })).status).toBe(403);
    await call('/me/delete/code', { token: t, body: {} });
    roomDown = 99;
    expect((await call('/me/delete', { token: t, body: { code: sent['delete a@b.co'], families: { [id]: null } } })).status).toBe(200);
    expect((await call('/me', { token: t })).status).toBe(401);
  });
});

describe('Superior Niko', () => {
  const HOME = { lon: 103.8, lat: 1.35 };
  const spot = (km: number, ago = 2, moving = true) => ({ lon: HOME.lon, lat: HOME.lat + km / 111.2, acc: 10, moving, battery: 50, at: Date.now() - ago * 60_000 });
  async function family() {
    const [mum, nora, kid] = [await signIn('mum@x.co'), await signIn('nora@x.co'), await signIn('kid@x.co')];
    for (const [t, displayName] of [[mum, 'Mum'], [nora, 'Nora Tan'], [kid, 'Aiden']]) await call('/me', { token: t, method: 'PATCH', body: { displayName } });
    const { id } = (await call('/spaces', { token: mum, body: { name: 'The Tans' } })).json;
    for (const [t, role] of [[nora, 'adult'], [kid, 'child']]) await call('/invites/accept', { token: t, body: { code: (await call(`/spaces/${id}/invites`, { token: mum, body: { role } })).json.code } });
    for (const t of [mum, nora, kid]) await call(`/spaces/${id}/sharing`, { token: t, body: {} });
    await call(`/spaces/${id}/home`, { token: mum, method: 'PUT', body: HOME });
    const ids = Object.fromEntries((await call(`/spaces/${id}/members`, { token: mum })).json.map((m: any) => [m.displayName.split(' ')[0], m.id]));
    return { mum, nora, kid, id, ids };
  }
  const link = async (token: string) => (await call('/niko/exchange', { body: { code: (await call('/me/niko', { token, body: {} })).json.code } })).json.token as string;
  const where = (token: string, who: string | null) => call('/niko/where', { token, body: { who } });

  it('swaps a code once for a token that opens nothing else, and ends', async () => {
    const f = await family();
    expect((await call('/me/niko', { token: f.mum })).json).toEqual({ linkedAt: null, may: true });
    const { code } = (await call('/me/niko', { token: f.mum, body: {} })).json;
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
    const first = await call('/niko/exchange', { body: { code: typed } });
    expect(first.status).toBe(201);
    expect((await call('/niko/exchange', { body: { code } })).json.error.code).toBe('wrong_code');
    const kept = JSON.stringify((await pg.query('select * from app.niko_links')).rows);
    expect(kept).not.toContain(first.json.token);
    expect((await call('/me/niko', { token: f.mum })).json.linkedAt).toBeGreaterThan(Date.now() - 60_000);
    for (const path of ['/me', '/spaces', `/spaces/${f.id}/members`, '/me/niko']) expect((await call(path, { token: first.json.token })).status).toBe(401);
    expect((await where(f.mum, null)).status).toBe(401); // and a session is no link
    expect((await where(first.json.token, null)).status).toBe(200);
    expect((await call('/niko', { token: first.json.token, method: 'DELETE' })).status).toBe(200);
    expect((await where(first.json.token, null)).status).toBe(401);
  });

  it('is for grown-ups only, also when one becomes a child elsewhere', async () => {
    const f = await family();
    expect((await call('/me/niko', { token: f.kid, body: {} })).status).toBe(403);
    expect((await call('/me/niko', { token: await signIn('alone@x.co'), body: {} })).status).toBe(403);
    const t = await link(f.nora);
    await pg.query(`update app.space_members set role = 'child', guardian_id = $2 where user_id = $1`, [f.ids.Nora, f.ids.Mum]);
    expect((await where(t, null)).status).toBe(401);
  });

  it('says where people are in words, never a place, and notes the look', async () => {
    const f = await family(), t = await link(f.mum);
    places = { [f.ids.Nora]: spot(3.2), [f.ids.Aiden]: spot(0.05, 6, false) };
    const all = await where(t, null);
    expect(all.json.families).toEqual([{ name: 'The Tans', people: [
      { id: f.ids.Nora, name: 'Nora Tan', me: false, state: 'out', km: 3, ago: 2, moving: true },
      { id: f.ids.Aiden, name: 'Aiden', me: false, state: 'home', ago: 6 },
    ] }]);
    expect(JSON.stringify(all.json)).not.toMatch(/lon|lat|103\.|1\.3/);
    const looks = await call(`/spaces/${f.id}/looks`, { token: f.nora });
    expect(looks.json).toMatchObject([{ viewerId: f.ids.Mum }]);
    expect((await where(t, 'nora')).json.families[0].people.map((p: any) => p.name)).toEqual(['Nora Tan']);
    expect((await where(t, 'Zed')).json.families).toEqual([]);
    ride = { cc: 'SG', no: '14e', dir: 1, from: '03031', off: '17009', on: Date.now(), next: '03032', nextAt: null, left: 5, offAt: 99, done: false, at: Date.now() };
    expect((await where(t, 'nora')).json.families[0].people[0].ride).toEqual({ no: '14e', left: 5, offAt: 99 });
  });

  it('leaves out who was not asked about, and keeps a pause', async () => {
    const f = await family(), t = await link(f.mum);
    places = { [f.ids.Nora]: spot(3) };
    await where(t, 'nora');
    expect((await call(`/spaces/${f.id}/looks`, { token: f.kid })).json).toEqual([]);
    await call(`/spaces/${f.id}/members/${f.ids.Nora}/pause`, { token: f.nora, body: { hours: 2 } });
    const [p] = (await where(t, 'nora')).json.families[0].people;
    expect(p).toMatchObject({ state: 'paused' });
    expect(p.km).toBeUndefined();
  });

  it('pauses only your own location', async () => {
    const f = await family(), t = await link(f.mum);
    expect((await call('/niko/pause', { token: t, body: { hours: 9 } })).status).toBe(400);
    expect((await call('/niko/pause', { token: t, body: { hours: 1, user: f.ids.Aiden } })).json).toEqual({ families: ['The Tans'] });
    const now = () => Object.fromEntries(room.at(-1)!.people.map((p) => [p.id, !!p.pausedUntil]));
    expect(now()).toEqual({ [f.ids.Mum]: true, [f.ids.Nora]: false, [f.ids.Aiden]: false });
    await call('/niko/pause', { token: t, body: { hours: 0 } });
    expect(now()[f.ids.Mum]).toBe(false);
  });

  it('stops after 120 questions in an hour', async () => {
    const f = await family(), t = await link(f.mum);
    await pg.query('update app.niko_links set asked = 120');
    expect((await where(t, 'nora')).status).toBe(200); // a new hour for this link
    await pg.query('update app.niko_links set asked = 120');
    expect((await where(t, 'nora')).status).toBe(429);
  });
});

describe('SOS', () => {
  const id = '0b9f4a52-7d3e-4c55-9a53-0d1c6a3f9e11', place = { lon: 103.85, lat: 1.29, acc: 9, moving: false, battery: 40 };
  const start = { do: 'start', id, place };
  const family = async (t: string, name: string) => (await call('/spaces', { token: t, body: { name } })).json.id as string;

  it('goes to every family of the sender, with one request', async () => {
    const t = await signIn('kid@x.co');
    expect((await call('/sos', { token: t, body: start })).json.error.code).toBe('no_family');
    const a = await family(t, 'A');
    const mum = await signIn('mum@x.co'), b = await family(mum, 'B');
    const { code } = (await call(`/spaces/${b}/invites`, { token: mum, body: { role: 'child' } })).json;
    await call('/invites/accept', { token: t, body: { code } });
    expect(await call('/sos', { token: t, body: start })).toMatchObject({ status: 200, json: { sent: 2, missed: 0 } });
    expect(helped.map((h) => h.space).sort()).toEqual([a, b].sort());
    expect(new Set(helped.map((h) => h.user)).size).toBe(1);
    expect(helped[0]!.act).toEqual({ ...start, practice: false });
  });

  it('tries again, and says so when nobody was told', async () => {
    const t = await signIn('kid@x.co');
    await family(t, 'A');
    sosDown = 1;
    expect((await call('/sos', { token: t, body: start })).json).toEqual({ sent: 1, missed: 0 });
    sosDown = 2;
    expect(await call('/sos', { token: t, body: start })).toMatchObject({ status: 503, json: { error: { code: 'sos_failed' } } });
    expect((await call('/sos', { token: t, body: { do: 'end', id } })).json.error.code).toBe('sos_over');
    expect((await call('/sos', { token: t, body: { ...start, practice: true } })).status).toBe(429);
  });

  it('needs a sign-in, our own page and a real message', async () => {
    const t = await signIn('kid@x.co');
    expect((await call('/sos', { body: start })).status).toBe(401);
    expect((await call('/sos', { token: t, csrf: false, body: start })).status).toBe(403);
    for (const bad of [{}, { ...start, id: 'x' }, { ...start, place: { lon: 1 } }, { do: 'cancel', id }]) expect((await call('/sos', { token: t, body: bad })).status).toBe(400);
    const other = await signIn('else@x.co'), theirs = await family(other, 'Theirs');
    expect((await call(`/spaces/${theirs}/sos`, { token: t })).status).toBe(403);
    expect((await call(`/spaces/${theirs}/sos`, { token: other })).json).toEqual([]);
  });

  it('knows where alarms go, until the phone signs out', async () => {
    const t = await signIn('mum@x.co');
    await family(t, 'A');
    const address = 'ExponentPushToken[abcdefghij_0123456789]';
    const phones = () => room.at(-1)!.people[0]!.phones;
    expect((await call('/me/phone', { token: t, method: 'PUT', body: { address, alarm: 'loud' } })).status).toBe(200);
    expect(phones()).toEqual([address]);
    expect((await call('/me/phone', { token: t, method: 'PUT', body: { address: 'https://evil.example', alarm: 'loud' } })).status).toBe(400);
    const members = await call(`/spaces/${(await call('/spaces', { token: t })).json[0].id}/members`, { token: t });
    expect(JSON.stringify(members.json)).not.toContain('PushToken');
    await call('/me/phone', { token: t, method: 'PUT', body: { address: null, alarm: 'off' } });
    expect(phones()).toEqual([]);
    await call('/me/phone', { token: t, method: 'PUT', body: { address, alarm: 'loud' } });
    await call('/auth/sign-out', { token: t, body: {} });
    expect(phones()).toEqual([]);
  });

  it('tells the family whether a phone would ring, and keeps a number for them only', async () => {
    const [mum, kid, other] = [await signIn('mum@x.co'), await signIn('kid@x.co'), await signIn('else@x.co')];
    const id = await family(mum, 'A');
    const { json: { code } } = await call(`/spaces/${id}/invites`, { token: mum, body: { role: 'child', uses: 1 } });
    await call('/invites/accept', { token: kid, body: { code } });
    const kidIs = async () => (await call(`/spaces/${id}/members`, { token: mum })).json.find((m: { role: string }) => m.role === 'child');
    const me = await kidIs();
    expect(me).toMatchObject({ number: null, alarm: null, alarmsOff: false });
    const ring = (body: unknown) => call('/me/phone', { token: kid, method: 'PUT', body });
    const address = 'ExponentPushToken[abcdefghij_0123456789]';
    for (const bad of [{ address }, { address, alarm: 'off' }, { address: null, alarm: 'loud' }, { address, alarm: 'very' }]) expect((await ring(bad)).status).toBe(400);
    await ring({ address, alarm: 'loud' });
    expect((await kidIs()).alarm).toBe('loud');
    const phones = () => room.at(-1)!.people.find((p) => p.id === me.id)!.phones;
    expect(phones()).toEqual([address]);

    const set = (number: string | null) => call('/me', { token: kid, method: 'PATCH', body: { number } });
    expect((await set('9123 4567')).status).toBe(400);
    expect((await set('+65 9123-4567')).json.number).toBe('+6591234567');
    expect((await kidIs()).number).toBe('+6591234567');
    expect((await call(`/spaces/${id}/members`, { token: other })).status).toBe(404);
    expect((await set(null)).json.number).toBeNull();

    const alarms = (token: string, on: boolean, who = me.id) => call(`/spaces/${id}/members/${who}/alarms`, { token, body: { on } });
    expect((await alarms(kid, false)).status).toBe(403);
    expect((await alarms(other, false)).status).toBe(403);
    const quiet = () => room.at(-1)!.people.find((p) => p.id === me.id)!.quiet;
    expect((await alarms(mum, false)).status).toBe(200);
    expect(quiet()).toBe(true);
    expect(await kidIs()).toMatchObject({ alarm: 'loud', alarmsOff: true });
    await alarms(mum, true);
    expect(quiet()).toBe(false);
  });
});

describe('reporting a message', () => {
  it('copies what was said, once, and only for someone who can read it', async () => {
    const [mum, gran, other] = [await signIn('mum@x.co'), await signIn('gran@x.co'), await signIn('else@x.co')];
    const space = (await call('/spaces', { token: mum, body: { name: 'Tans' } })).json.id;
    const { code } = (await call(`/spaces/${space}/invites`, { token: mum, body: { role: 'adult' } })).json;
    await call('/invites/accept', { token: gran, body: { code } });
    const me = async (token: string) => (await call('/me', { token })).json.id as string;
    said = { id: '6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a11', by: await me(mum), text: 'not nice' };
    const report = (token: string, message = said!.id) => call(`/spaces/${space}/reports`, { token, body: { message } });
    expect((await report(gran)).status).toBe(201);
    expect((await report(gran)).status).toBe(201);
    expect((await report(mum)).status).toBe(404); // their own
    expect((await report(gran, '6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a12')).status).toBe(404);
    expect((await report(other)).status).toBe(403);
    expect((await report(gran, 'x')).status).toBe(400);
    const { rows } = await pg.query<any>('select text, about, by_user from app.reports');
    expect(rows).toEqual([{ text: 'not nice', about: await me(mum), by_user: await me(gran) }]);
  });
  it('takes a photo of the chat from the phone that reports it, and only the one that was sent', async () => {
    const [mum, gran] = [await signIn('mum@x.co'), await signIn('gran@x.co')], space = (await call('/spaces', { token: mum, body: { name: 'The Tans' } })).json.id as string, id = '6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a11';
    const { code } = (await call(`/spaces/${space}/invites`, { token: mum, body: { role: 'adult' } })).json;
    await call('/invites/accept', { token: gran, body: { code } });
    const mumId = (await call('/me', { token: mum })).json.id as string;
    said = { id, by: mumId, text: '', print: createHash('sha256').update(Buffer.from(PHOTO, 'base64')).digest('hex') };
    const report = async (picture?: string) => (await call(`/spaces/${space}/reports`, { token: gran, body: { message: id, picture } })).status;
    expect(await report()).toBe(400);
    expect(await report(btoa('another one'))).toBe(400);
    expect(await report(PHOTO)).toBe(201);
    expect((await pg.query<any>("select encode(picture, 'base64') as p from app.reports")).rows[0].p.replace(/\n/g, '')).toBe(PHOTO);
    // and hands one on that someone else waits for
    const give = async (ask: string) => (await app.request(`/api/v1/spaces/${space}/pictures/${id}?ask=${ask}`, { method: 'PUT', headers: { authorization: `Bearer ${gran}`, 'x-zia-csrf': '1' }, body: Buffer.from(PHOTO, 'base64') })).status;
    expect(await give('old')).toBe(409);
    expect(await give('asked')).toBe(201);
    expect(given).toEqual([{ user: (await call('/me', { token: gran })).json.id, id, bytes: Buffer.from(PHOTO, 'base64').length }]);
  });
  it('takes the picture of a moment from the family only, without what is hidden in it', async () => {
    const [mum, other] = [await signIn('mum@x.co'), await signIn('other@x.co')];
    const space = (await call('/spaces', { token: mum, body: { name: 'The Tans' } })).json.id as string;
    const id = '6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a11', at = `/spaces/${space}/pictures/${id}`;
    const put = (token: string | undefined, body: unknown = { small: PHOTO, big: PHOTO }, path = at) => call(path, { token, method: 'PUT', body });
    expect((await put(mum)).status).toBe(201);
    expect(Buffer.from(shots[0]!.big).toString('latin1')).not.toContain('SECRET');
    expect((await put(other)).status).toBe(403);
    expect((await put(undefined)).status).toBe(401);
    expect((await put(mum, { small: PHOTO, big: btoa('<svg onload="x"/>') })).status).toBe(400);
    expect((await put(mum, { small: PHOTO, big: PHOTO }, `/spaces/${space}/pictures/x`)).status).toBe(404);
    expect(shots).toHaveLength(1);
    expect((await call(at, { token: other })).status).toBe(404);
    expect((await call(at)).status).toBe(401);
    expect(await (await app.request(`/api/v1${at}`, { headers: { authorization: `Bearer ${mum}` } })).text()).toBe('ab');
  });
});

describe('the plan of a space', () => {
  const plus = async (token: string, state: string, until: string) => {
    const id = (await call('/me', { token })).json.id;
    await pg.query(`insert into app.plus (user_id, token_hash, iv, sealed, state, until, renews, told) values ($1::uuid, sha256($1::uuid::text::bytea), '\\x00', '\\x00', $2, now() + $3::interval, true, true)
      on conflict (user_id) do update set state = excluded.state, until = excluded.until`, [id, state, until]);
    return id as string;
  };
  const two = async () => {
    const [mum, dad] = [await signIn('mum@x.co'), await signIn('dad@x.co')], space = (await call('/spaces', { token: mum, body: { name: 'The Tans' } })).json.id as string;
    const { code } = (await call(`/spaces/${space}/invites`, { token: mum, body: { role: 'guardian' } })).json;
    await call('/invites/accept', { token: dad, body: { code } });
    return { mum, dad, space, of: async (token: string) => (await call('/spaces', { token })).json[0], id: async (token: string) => (await call('/me', { token })).json.id as string };
  };
  it('is that of its owner, for everyone in it, and never of a member', async () => {
    const { mum, dad, space, of } = await two(), id = '6f0d6d0e-3e2b-4d53-9e0a-0e9b6f6d2a11', at = `/api/v1/spaces/${space}/pictures/${id}?size=full`;
    const put = async (token: string, body = Buffer.from(PHOTO, 'base64')) => (await app.request(at, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'x-zia-csrf': '1' }, body })).status;
    await plus(dad, 'on', '20 days');
    expect(await of(dad)).toMatchObject({ plus: false, full: true, keep: null, offer: null });
    expect(await put(dad)).toBe(403);
    await plus(mum, 'on', '20 days');
    expect(await of(dad)).toMatchObject({ plus: true, keep: null });
    expect(await put(dad)).toBe(201);
    expect(Buffer.from(bin[`room/${id}/full`]!).toString('latin1')).not.toContain('SECRET');
    expect(full).toEqual([{ id, bytes: bin[`room/${id}/full`]!.length }]);
    expect(await put(dad, Buffer.from('<svg/>'))).toBe(400);
    wide = 100; // the room allows no larger one
    expect(await put(dad)).toBe(400);
    expect((await call(`/spaces/${space}`, { token: dad, method: 'PATCH', body: { full: false } })).status).toBe(403);
    expect((await call(`/spaces/${space}`, { token: mum, method: 'PATCH', body: { full: false } })).status).toBe(200);
    expect(await put(dad)).toBe(403);
    await plus(mum, 'ended', '-2 days');
    const now = await of(mum);
    expect(now.plus).toBe(false);
    expect(now.keep - Date.now()).toBeGreaterThan(17 * 86_400_000);
  });
  it('goes to a new owner only after their yes', async () => {
    const { mum, dad, space, of, id } = await two(), her = await id(mum), him = await id(dad), at = `/spaces/${space}/offer`;
    const answer = (yes: boolean, token = dad) => call(at, { token, body: { yes } });
    expect((await call(at, { token: dad, method: 'PUT', body: { person: her } })).status).toBe(403);
    expect((await answer(true)).json.error.code).toBe('offer_over');
    expect((await call(at, { token: mum, method: 'PUT', body: { person: him } })).status).toBe(200);
    expect(asks).toEqual([{ by: her, whom: him }]);
    expect((await of(dad)).offer).toBe(him);
    expect((await answer(true, mum)).json.error.code).toBe('offer_over');
    const own = (await call('/spaces', { token: dad, body: { name: 'Mine' } })).json;
    expect(own).toMatchObject({ plus: false });
    expect((await answer(true)).json.error.code).toBe('plan_required'); // free, and has one already
    expect((await of(dad)).role).toBe('guardian');
    expect((await answer(false)).status).toBe(200);
    expect((await of(mum)).offer).toBeNull();
    await call(at, { token: mum, method: 'PUT', body: { person: him } });
    await plus(dad, 'on', '20 days');
    expect((await answer(true)).status).toBe(200);
    expect(await of(dad)).toMatchObject({ role: 'owner', plus: true, offer: null });
    expect((await of(mum)).role).toBe('guardian');
  });
});

describe('events', () => {
  const day = 24 * 3_600_000;
  const start = async (token: string, more = {}) => call('/events', { token, body: { name: 'Wedding', ends: Date.now() + day, place: { name: 'Fort Canning', lon: 103.846, lat: 1.294 }, ...more } });
  it('are started, joined by the shown code, and ended', async () => {
    const mum = await signIn('mum@x.co'), gran = await signIn('gran@x.co');
    const e = await start(mum);
    expect(e.status).toBe(201);
    expect((await call('/spaces', { token: mum })).json).toEqual([{ ...e.json, ends: expect.any(Number) }]);
    expect(e.json).toMatchObject({ role: 'owner', place: 'Fort Canning', home: { lon: 103.846, lat: 1.294 } });
    const code = (await call(`/spaces/${e.json.id}/code`, { token: mum })).json;
    expect(code.code).toMatch(/^[0-9A-Z]{10}$/);
    expect((await call(`/spaces/${e.json.id}/code`, { token: mum })).json).toEqual(code); // the same again
    expect((await call('/invites/look', { token: gran, body: { code: code.code } })).json).toMatchObject({ name: 'Wedding', role: 'adult', inside: false, ends: code.ends });
    expect((await call(`/spaces/${e.json.id}/code`, { token: gran })).status).toBe(403);
    expect((await call('/invites/accept', { token: gran, body: { code: code.code } })).status).toBe(200);
    expect((await call('/spaces', { token: gran })).json).toMatchObject([{ id: e.json.id, role: 'adult', members: 2 }]);
    const next = (await call(`/spaces/${e.json.id}/code`, { token: mum, body: {} })).json;
    expect(next.code).not.toBe(code.code);
    expect((await call('/invites/look', { token: gran, body: { code: code.code } })).status).toBe(404);
    expect((await call(`/spaces/${e.json.id}/end`, { token: gran, body: { ends: null } })).status).toBe(403);
    expect((await call(`/spaces/${e.json.id}/end`, { token: mum, body: { ends: null } })).status).toBe(200);
    expect(room.at(-1)!.ends).toBeLessThanOrEqual(Date.now() + 1_000);
    expect((await call(`/spaces/${e.json.id}/code`, { token: mum })).json.error.code).toBe('event_over');
  });
  it('take no nonsense', async () => {
    const t = await signIn('mum@x.co');
    expect((await start(t, { ends: Date.now() + 9 * day })).json.error.code).toBe('bad_end');
    for (const bad of [{ name: '' }, { ends: 'soon' }, { place: { name: 'x', lon: 200, lat: 0 } }]) expect((await start(t, bad)).status).toBe(400);
  });
  it('hear nothing of an SOS', async () => {
    const t = await signIn('mum@x.co');
    await start(t);
    const sos = { do: 'start', id: '4b0c8d1e-8f59-4f0a-9d8c-1f2e3d4c5b6a', place: null };
    expect((await call('/sos', { token: t, body: sos })).status).toBe(409);
    const family = (await call('/spaces', { token: t, body: { name: 'Home' } })).json.id;
    expect((await call('/sos', { token: t, body: sos })).status).toBe(200);
    expect(helped.map((h) => h.space)).toEqual([family]);
  });
  it('show nobody’s phone number, and not whether it would ring', async () => {
    const t = await signIn('mum@x.co'), gran = await signIn('gran@x.co'), id = (await start(t)).json.id;
    const { code } = (await call(`/spaces/${id}/code`, { token: t })).json;
    await call('/invites/accept', { token: gran, body: { code } });
    const family = (await call('/spaces', { token: t, body: { name: 'Home' } })).json.id;
    await call('/me', { token: t, method: 'PATCH', body: { number: '+6591234567' } });
    await call('/me/phone', { token: t, method: 'PUT', body: { address: 'ExponentPushToken[abcdefghij_0123456789]', alarm: 'loud' } });
    const guests = (await call(`/spaces/${id}/members`, { token: gran })).json;
    expect(guests.map((m: { number: unknown; alarm: unknown }) => [m.number, m.alarm])).toEqual([[null, null], [null, null]]);
    expect((await call(`/spaces/${family}/members`, { token: t })).json[0]).toMatchObject({ number: '+6591234567', alarm: 'loud' });
  });
  it('are cleared away while someone else uses Zia, without a timer', async () => {
    const id = (await start(await signIn('mum@x.co'))).json.id, other = await signIn('dad@x.co');
    await pg.query(`update app.spaces set ends_at = now() - interval '8 days' where id = $1`, [id]);
    await pg.query('delete from app.upkeep');
    vi.useFakeTimers({ now: Date.now() + 31 * 60_000, toFake: ['Date'] }); // this copy of the Worker looks every half hour
    try { await call('/me', { token: other }); } finally { vi.useRealTimers(); }
    expect(cleared).toEqual([id]);
  });
  it('are cleared away a week later, room and all', async () => {
    const t = await signIn('mum@x.co'), id = (await start(t)).json.id;
    await pg.query('delete from app.upkeep'); await upkeep(deps); expect(cleared).toEqual([]);
    await pg.query(`update app.spaces set ends_at = now() - interval '8 days' where id = $1`, [id]);
    const old = await signIn('dad@x.co');
    await pg.query(`update app.sessions set revoked_at = now() - interval '31 days' where user_id = (select id from app.users where email = 'dad@x.co')`);
    await upkeep(deps); expect(cleared).toEqual([]); // looked after a moment ago
    await pg.query(`update app.upkeep set at = now() - interval '7 hours'`);
    await upkeep({ ...deps, shop: { ...deps.shop!, ready: () => Promise.reject(new Error('Google is down')) } }); // holds up nothing else
    expect(cleared).toEqual([id]);
    expect((await call('/me', { token: old })).status).toBe(401);
    expect((await pg.query('select 1 from app.sessions')).rows).toHaveLength(1);
    expect((await call('/spaces', { token: t })).json).toEqual([]);
  });
});
