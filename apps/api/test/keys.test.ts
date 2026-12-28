import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb } from '../../../db/test/helpers';
import type { Db } from '../src/db';
import { resendMailer } from '../src/email';
import { KeyMissing, KeyRefused, keyring, open, seal, tryKey, type KeyName } from '../src/keys';
import { githubSource } from '../src/maps';

const SECRET = 'ab'.repeat(32);
let pg: PGlite;
let asked: number;
let clock: number;
const db: Db = { run: (_, text, params = []) => { asked++; return pg.transaction(async (tx) => { await tx.query('set local role app_user'); return (await tx.query(text, params)).rows as never; }); } };
const add = async (key: string, name: KeyName = 'lta', secret = SECRET) => {
  const k = await seal(secret, name, key);
  await pg.query("select app.save_service_key($1, decode($2, 'hex'), decode($3, 'hex'), $4, 'admin@example.com')", [name, k.iv, k.sealed, key.slice(-4)]);
};
const refused = async () => (await pg.query<{ r: boolean }>('select refused_at is not null as r from app.service_keys')).rows[0]!.r;

beforeEach(async () => { pg = await freshDb(); asked = 0; clock = 1e12; });

describe('locking', () => {
  it('opens with the same secret and name only', async () => {
    const k = await seal(SECRET, 'lta', 'my-key-1234');
    expect(JSON.stringify(k)).not.toContain('my-key');
    expect(await open(SECRET, 'lta', k.iv, k.sealed)).toBe('my-key-1234');
    await expect(open(SECRET, 'resend', k.iv, k.sealed)).rejects.toThrow();
    await expect(open('cd'.repeat(32), 'lta', k.iv, k.sealed)).rejects.toThrow();
    await expect(seal('short', 'lta', 'x')).rejects.toThrow(/KEYS_SECRET/);
  });
});

describe('the keyring', () => {
  it('reads a key once an hour, and finds a new one within a minute', async () => {
    const lta = keyring(db, SECRET, {}, () => clock)('lta');
    await expect(lta(async (k) => k)).rejects.toThrow(KeyMissing);
    await add('first-key');
    await expect(lta(async (k) => k)).rejects.toThrow(KeyMissing);
    clock += 60_000;
    expect(await lta(async (k) => k)).toBe('first-key');
    const n = asked;
    clock += 3_500_000;
    expect(await lta(async (k) => k)).toBe('first-key');
    expect(asked).toBe(n);
  });
  it('takes the new key at once when the old one is refused', async () => {
    const lta = keyring(db, SECRET, {}, () => clock)('lta');
    await add('old-key1');
    const ask = async (k: string) => { if (k !== 'new-key1') throw new KeyRefused('401'); return 'ok'; };
    expect(await lta(async (k) => k)).toBe('old-key1');
    await add('new-key1');
    expect(await lta(ask)).toBe('ok');
    expect(await refused()).toBe(false);
  });
  it('notes a refused key, leaves the service alone for a minute, and notes when it works again', async () => {
    const lta = keyring(db, SECRET, {}, () => clock)('lta');
    await add('bad-key1');
    const ask = vi.fn(async (): Promise<string> => { throw new KeyRefused('401'); });
    await expect(lta(ask)).rejects.toThrow(KeyRefused);
    await expect(lta(ask)).rejects.toThrow(KeyRefused);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(await refused()).toBe(true);
    clock += 60_000;
    expect(await lta(async () => 'ok')).toBe('ok');
    expect(await refused()).toBe(false);
  });
  it('does not blame the key for other failures', async () => {
    await add('good-key');
    await expect(keyring(db, SECRET)('lta')(async () => { throw new Error('lta 500'); })).rejects.toThrow('lta 500');
    expect(await refused()).toBe(false);
  });
  it('notes a key that was locked with another secret', async () => {
    await add('good-key', 'lta', 'cd'.repeat(32));
    await expect(keyring(db, SECRET)('lta')(async (k) => k)).rejects.toThrow(KeyRefused);
    expect(await refused()).toBe(true);
  });
});

describe('services', () => {
  const answers = (status: number, text = '{}') => async () => new Response(text, { status });
  it('tries a key before it is saved', async () => {
    const seen: string[] = [];
    expect(await tryKey('lta', 'k', async (url, init) => { seen.push(String(url), new Headers(init?.headers).get('AccountKey')!); return new Response('{}'); })).toBe('works');
    expect(seen).toEqual(['https://datamall2.mytransport.sg/ltaodataservice/BusStops', 'k']);
    expect(await tryKey('lta', 'k', answers(401))).toBe('refused');
    expect(await tryKey('lta', 'k', answers(503))).toBe('down');
    expect(await tryKey('lta', 'k', answers(429))).toBe('down');
    expect(await tryKey('lta', 'k', async () => { throw new Error('offline'); })).toBe('down');
    // Transport for London uses the same number for a wrong key and for too many questions
    expect(await tryKey('tfl', 'k', answers(429, 'Invalid app_key is provided.'))).toBe('refused');
    expect(await tryKey('tfl', 'k', answers(429, '{"statusCode":429,"message":"Rate limit is exceeded."}'))).toBe('down');
    expect(await tryKey('tfl', 'k', answers(403))).toBe('down');
    expect(await tryKey('tfl', 'k', answers(200))).toBe('works');
    expect(await tryKey('resend', 'k', answers(401, '{"message":"This API key is restricted to only send emails."}'))).toBe('works');
    expect(await tryKey('resend', 'k', answers(401, '{"message":"API key is invalid"}'))).toBe('refused');
  });
  it('takes only an address that cannot be anyone’s for Google’s reviewers', async () => {
    const never = async () => { throw new Error('asks nobody'); };
    expect(await tryKey('review', '482913:long-secret-name@zia.invalid', never)).toBe('works');
    for (const k of ['482913:mum@example.com', '482913:short@zia.invalid', '48291:long-secret-name@zia.invalid', '482913:long-secret-name@zia.invalid.co']) expect(await tryKey('review', k, never)).toBe('refused');
  });
  it('tells a refused email key from a refused address', async () => {
    const send = (r: () => Promise<Response>) => resendMailer((ask) => ask('k'), 'Zia <a@b.co>', r)('mum@example.com', '123456', 'sign_in');
    await expect(send(answers(400, '{"message":"API key is invalid"}'))).rejects.toThrow(KeyRefused);
    await expect(send(answers(403, '{"message":"The domain is not verified."}'))).rejects.not.toThrow(KeyRefused);
    await send(answers(200));
  });
  it('checks for map updates without a key when there is none or it is refused', async () => {
    const used: (string | null)[] = [];
    const f = async (_: unknown, init?: RequestInit) => { const a = new Headers(init?.headers).get('authorization'); used.push(a); return a ? new Response('', { status: 401 }) : Response.json([{ ref: 'refs/tags/sg-2026.12.24-1' }]); };
    expect(await githubSource('a/b', () => Promise.reject(new KeyMissing('github')), f as typeof fetch).latestVersion('SG')).toBe('2026.12.24-1');
    expect(await githubSource('a/b', (ask) => ask('old'), f as typeof fetch).latestVersion('SG')).toBe('2026.12.24-1');
    expect(used).toEqual([null, 'Bearer old', null]);
  });
});
