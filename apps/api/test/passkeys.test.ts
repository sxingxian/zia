import { beforeEach, describe, expect, it } from 'vitest';
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb } from '../../../db/test/helpers';
import { createApp } from '../src/app';
import type { Db } from '../src/db';
import { printsIn } from '../src/keys';
import { assetLinks, ask } from '../src/passkeys';

const HOST = 'https://zia.test', RP = 'zia.test', PEPPER = 'p'.repeat(32), PRINT = Array.from({ length: 32 }, () => 'AB').join(':');
const APP = `android:apk-key-hash:${Buffer.alloc(32, 0xab).toString('base64url')}`;
const sha = (b: string | Buffer) => createHash('sha256').update(b).digest();

// A phone: keeps its keys, and signs as the standard says
class Phone {
  id = randomBytes(16); counter = 0; user = '';
  keys: { privateKey: KeyObject; publicKey: KeyObject } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  constructor(readonly origin = APP, readonly rp = RP, readonly seen = true) {}
  data(type: string, challenge: string) { return Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false })); }
  head(flags: number) { const n = Buffer.alloc(4); n.writeUInt32BE(this.counter); return Buffer.concat([sha(this.rp), Buffer.from([flags | (this.seen ? 5 : 1)]), n]); }
  make(q: { challenge: string; user: { id: string } }) {
    this.user = q.user.id;
    const { x, y } = this.keys.publicKey.export({ format: 'jwk' }) as { x: string; y: string }, b = (s: string) => Buffer.from(s, 'base64url');
    const cose = Buffer.concat([Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32]), b(x), Buffer.from([0x22, 0x58, 32]), b(y)]);
    const auth = Buffer.concat([this.head(0x40), Buffer.alloc(16), Buffer.from([0, 16]), this.id, cose]);
    const obj = Buffer.concat([Buffer.from([0xa3, 0x63]), Buffer.from('fmt'), Buffer.from([0x64]), Buffer.from('none'), Buffer.from([0x67]), Buffer.from('attStmt'), Buffer.from([0xa0, 0x68]), Buffer.from('authData'), Buffer.from([0x58, auth.length]), auth]);
    return this.answer({ clientDataJSON: this.data('webauthn.create', q.challenge).toString('base64url'), attestationObject: obj.toString('base64url') });
  }
  sign(q: { challenge: string }, user = this.user) {
    const data = this.data('webauthn.get', q.challenge), auth = this.head(0);
    return this.answer({ clientDataJSON: data.toString('base64url'), authenticatorData: auth.toString('base64url'), signature: sign('sha256', Buffer.concat([auth, sha(data)]), this.keys.privateKey).toString('base64url'), userHandle: user });
  }
  answer(response: object) { const id = this.id.toString('base64url'); return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response }; }
}

let pg: PGlite, app: ReturnType<typeof createApp>, prints: string[], code = '', ended: string[];
const call = async (path: string, token?: string | null, body?: unknown, method = body === undefined ? 'GET' : 'POST', native = true) => {
  const res = await app.request(`${HOST}/api/v1${path}`, { method, headers: { 'x-zia-csrf': '1', ...(native && { 'x-zia-client': 'native' }), ...(token && { authorization: `Bearer ${token}` }), 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return { status: res.status, json: (await res.json()) as any, cookie: res.headers.get('set-cookie') };
};
const byMail = async (email: string) => { await call('/auth/start', null, { email }); return (await call('/auth/verify', null, { email, code })).json.token as string; };
const add = async (token: string, phone: Phone, name = 'Pixel 9') => call('/me/passkeys', token, { answer: phone.make((await call('/me/passkeys/start', token, {})).json), name });
const start = async () => (await call('/auth/passkey/start', null, {})).json as { challenge: string; rpId: string };
const enter = async (phone: Phone, q?: { challenge: string }) => call('/auth/passkey', null, { answer: phone.sign(q ?? (await start())), device: 'android' });

beforeEach(async () => {
  pg = await freshDb(); prints = [PRINT]; ended = [];
  const db: Db = { run: (user, text, params = []) => asUser(pg, user, text, params) as never };
  app = createApp(() => ({ db, pepper: PEPPER, mail: async (_, c) => void (code = c), signers: async () => prints,
    rooms: { sync: async () => undefined, end: async (_: string, s: string) => void ended.push(s) } as never }));
});

describe('signing in with a fingerprint or a face', () => {
  it('knows a phone again, and nobody else', async () => {
    const mum = await byMail('mum@x.co'), phone = new Phone();
    const added = await add(mum, phone);
    expect(added.json).toEqual([{ id: phone.id.toString('base64url'), name: 'Pixel 9', usedAt: expect.any(Number), here: true }]);
    expect(await start()).toMatchObject({ rpId: RP, userVerification: 'required' });
    const r = await enter(phone);
    expect(r.status).toBe(200);
    expect((await call('/me', r.json.token)).json.email).toBe('mum@x.co');

    const other = new Phone(); other.id = phone.id; other.user = phone.user; // knows the id, but has other keys
    const elsewhere = new Phone('https://evil.test'), wrongSite = new Phone(APP, 'evil.test'), unseen = new Phone(APP, RP, false);
    for (const p of [elsewhere, wrongSite, unseen]) Object.assign(p, { id: phone.id, keys: phone.keys, user: phone.user });
    for (const p of [other, elsewhere, wrongSite, unseen, Object.assign(new Phone(), { user: phone.user })]) expect((await enter(p)).json.error?.code).toMatch(/unknown_passkey/);
    const as = async (user: string) => call('/auth/passkey', null, { answer: phone.sign(await start(), user) });
    expect((await as(Buffer.from('somebody').toString('base64url'))).status).toBe(400);
    for (const p of [new Phone('https://evil.test'), new Phone(APP, 'evil.test'), new Phone(APP, RP, false)]) expect((await add(mum, p)).json.error.code).toBe('bad_passkey');
  });

  it('takes each question once, and only for a few minutes', async () => {
    const mum = await byMail('mum@x.co'), dad = await byMail('dad@x.co'), phone = new Phone();
    await add(mum, phone);
    const q = await start();
    expect((await enter(phone, q)).status).toBe(200);
    expect((await enter(phone, q)).status).toBe(400);
    const old = { challenge: Buffer.from(await ask(PEPPER, '', Date.now() - 301_000)).toString('base64url') };
    const forged = { challenge: Buffer.from(await ask('x'.repeat(32), '')).toString('base64url') };
    for (const bad of [old, forged, { challenge: 'AAAA' }]) expect((await enter(phone, bad)).status).toBe(400);
    // a question for one person is not another's, and not one to sign in with
    const hers = (await call('/me/passkeys/start', mum, {})).json;
    expect((await call('/me/passkeys', dad, { answer: new Phone().make(hers), name: 'x' })).status).toBe(400);
    expect((await enter(phone, hers)).status).toBe(400);
    expect((await call('/me/passkeys', mum, { answer: new Phone().make({ ...hers, ...(await start()) }), name: 'x' })).status).toBe(400);
  });

  it('refuses a copy whose count does not go up', async () => {
    const mum = await byMail('mum@x.co'), phone = new Phone();
    phone.counter = 5; await add(mum, phone);
    phone.counter = 6; expect((await enter(phone)).status).toBe(200);
    phone.counter = 6; expect((await enter(phone)).status).toBe(400);
    phone.counter = 7; expect((await enter(phone)).status).toBe(200);
  });

  it('removing a device signs it out, but not the one in the hand', async () => {
    const mum = await byMail('mum@x.co'), dad = await byMail('dad@x.co'), phone = new Phone(), id = phone.id.toString('base64url');
    await call('/spaces', mum, { name: 'The Tans' });
    await add(mum, phone);
    const tablet = (await enter(phone)).json.token as string;
    expect((await call('/me/passkeys', tablet)).json[0].here).toBe(true);
    expect((await call('/me/passkeys', dad)).json).toEqual([]);
    expect((await call(`/me/passkeys/${id}`, dad, undefined, 'DELETE')).status).toBe(200); // not his: nothing happens
    expect((await call('/me/passkeys', mum)).json).toHaveLength(1);
    expect((await call(`/me/passkeys/${id}`, mum, undefined, 'DELETE')).json).toEqual([]);
    expect((await call('/me', tablet)).status).toBe(401);
    expect((await call('/me', mum)).status).toBe(200);
    expect(ended).toEqual([sha(tablet).toString('hex')]);
    expect((await enter(phone)).status).toBe(400);
  });

  it('ten devices at most, and none for a closed account', async () => {
    const mum = await byMail('mum@x.co'), phone = new Phone();
    await add(mum, phone);
    for (let i = 0; i < 9; i++) expect((await add(mum, new Phone())).status).toBe(200);
    expect((await add(mum, new Phone())).json.error.code).toBe('too_many_passkeys');
    await pg.query('update app.users set blocked_at = now()');
    expect((await enter(phone)).json.error.code).toBe('closed');
  });

  it('waits until the app’s certificate is known; a browser needs none and gets a cookie', async () => {
    prints = [];
    expect((await call('/auth/passkey/start', null, {})).json.error.code).toBe('passkeys_off');
    const mum = await byMail('mum@x.co'), browser = new Phone(HOST);
    const q = (await call('/me/passkeys/start', mum, {}, 'POST', false)).json;
    expect((await call('/me/passkeys', mum, { answer: browser.make(q), name: 'Chrome' }, 'POST', false)).status).toBe(200);
    const ask2 = (await call('/auth/passkey/start', null, {}, 'POST', false)).json;
    const r = await call('/auth/passkey', null, { answer: browser.sign(ask2) }, 'POST', false);
    expect(r.json).toEqual({ ok: true });
    expect(r.cookie).toMatch(/^__Host-zia_session=.*HttpOnly.*SameSite=Strict/i);
  });

  it('reads fingerprints, and tells Android about them', () => {
    expect(printsIn(` ${PRINT.toLowerCase()},\n${PRINT}`)).toEqual([PRINT, PRINT]);
    for (const no of ['', 'AB:CD', `${PRINT} x`]) expect(printsIn(no)).toBeNull();
    expect(assetLinks('a.b', [PRINT])).toEqual([{ relation: ['delegate_permission/common.get_login_creds', 'delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'a.b', sha256_cert_fingerprints: [PRINT] } }]);
    expect(assetLinks('a.b', [])).toEqual([]);
  });
});
