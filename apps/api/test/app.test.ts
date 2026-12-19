import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb } from '../../../db/test/helpers';
import { createApp } from '../src/app';
import type { Db } from '../src/db';

let pg: PGlite;
let sent: Record<string, string>;
let app: ReturnType<typeof createApp>;

const testDb = (pg: PGlite): Db => ({
  run: (userId, text, params = []) =>
    pg.transaction(async (tx) => {
      await tx.query('set local role app_user');
      await tx.query("select set_config('app.user_id', $1, true)", [userId ?? '']);
      return (await tx.query(text, params)).rows as never;
    }),
});

beforeEach(async () => {
  pg = await freshDb();
  sent = {};
  app = createApp(() => ({ db: testDb(pg), pepper: 'p'.repeat(32), mail: async (to, code) => void (sent[to] = code) }));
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
      { id: space.json.id, name: 'Tan family', role: 'child', members: 2 },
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

  it('asks for a plan for a second owned space', async () => {
    const a = await signIn('a@x.co');
    await call('/spaces', { token: a, body: { name: 'One' } });
    const r = await call('/spaces', { token: a, body: { name: 'Two' } });
    expect(r.status).toBe(402);
    expect(r.json.error.code).toBe('plan_required');
  });

  it('answers a wrong invite code with 404', async () => {
    const a = await signIn('a@x.co');
    expect((await call('/invites/accept', { token: a, body: { code: '2222222222' } })).status).toBe(404);
  });
});
