// A trip shared by a link: the object that holds it in Miniflare, the API in front of it, and the map tiles for its page.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { decodeLine, encodeLine, TRIP_AFTER, TRIP_LEAST, TRIP_LONGEST, type TripLink, type TripMessage, type TripSaid, type TripView } from '@zia/shared';
import { freshDb } from '../../../db/test/helpers';
import { createApp, type Maps } from '../src/app';
import type { Db } from '../src/db';
import type { Trips } from '../src/trips';

const said = (more: Partial<TripSaid> = {}): TripSaid => ({ state: 'going', cc: 'SG', place: { lon: 103.85, lat: 1.29 }, line: encodeLine([{ lon: 103.85, lat: 1.29 }, { lon: 103.86, lat: 1.3 }]), eta: Date.now() + 1_200_000, ...more });

describe('the way in letters', () => {
  it('comes back the same, to about a metre', () => {
    const way = ([[103.84781, 1.28739], [103.8479, 1.2881], [-0.00001, -51.5], [179.99999, 85]] as const).map(([lon, lat]) => ({ lon, lat }));
    expect(decodeLine(encodeLine(way))).toEqual(way);
    expect(encodeLine(way)).toMatch(/^[?-~]+$/);
    expect(decodeLine('')).toEqual([]);
  });
});

// ---------- the object ----------
let mf: Miniflare, n = 0;
beforeAll(async () => {
  const out = await build({
    stdin: { resolveDir: new URL('.', import.meta.url).pathname, contents: `import { durableTrips } from '../src/trips';
      export { SharedTrip } from '../src/trips';
      export default { async fetch(req, env) {
        const t = durableTrips(env.TRIPS), hash = new URL(req.url).pathname;
        if (req.method === 'PUT') { const [what, ...args] = await req.json(); return Response.json((await t[what](hash, ...args)) ?? null); }
        return t.watch(hash, req);
      } };` },
    bundle: true, write: false, format: 'esm', external: ['cloudflare:workers'],
  });
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: out.outputFiles[0]!.text, compatibilityDate: '2026-12-01', durableObjects: { TRIPS: { className: 'SharedTrip', useSQLite: true } } }));
  await mf.ready;
}, 60_000);
afterAll(() => mf.dispose());
const ask = async <T = any>(trip: string, ...call: unknown[]) => (await (await mf.dispatchFetch(`http://x${trip}`, { method: 'PUT', body: JSON.stringify(call) })).json()) as T;
const until = async (ok: () => unknown) => { for (let i = 0; i < 150 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); expect(ok()).toBeTruthy(); };
const fresh = async (eta: number | null = Date.now() + 1_200_000) => { const t = `/t${n++}`; return { t, until: await ask<number>(t, 'start', { user: 'mum', name: 'Lena', avatar: 'pal:bunny', home: true, eta }) }; };
async function watch(t: string) {
  const res = await mf.dispatchFetch(`http://x${t}`, { headers: { upgrade: 'websocket', 'sec-websocket-protocol': 'zia' } });
  const s = { status: res.status, got: [] as TripMessage[], closed: false, view: () => { const m = s.got.at(-1); return m && 'trip' in m ? m.trip : null; }, ws: res.webSocket };
  s.ws?.addEventListener('message', (e) => { if (e.data !== 'pong') s.got.push(JSON.parse(String(e.data)) as TripMessage); });
  s.ws?.addEventListener('close', () => { s.closed = true; });
  s.ws?.accept();
  return s;
}

describe('a shared trip', () => {
  it('shows the latest place to whoever looks, and says how many do', async () => {
    const { t } = await fresh(), w = await watch(t);
    await until(() => w.view());
    expect(w.view()).toMatchObject({ name: 'Lena', state: 'going', place: null, home: true });
    expect(JSON.stringify(w.got)).not.toContain('mum'); // who it is stays inside
    expect(await ask(t, 'say', said())).toMatchObject({ watching: 1 });
    await until(() => w.view()?.place);
    expect(w.view()!.place).toMatchObject({ lon: 103.85, lat: 1.29 });
    // too soon after the last one: nobody is told
    await ask(t, 'say', said({ place: { lon: 104, lat: 1.3 } }));
    expect((await ask<TripView>(t, 'look')).place!.lon).toBe(103.85);
    w.ws!.close();
  });
  it('keeps the last place before home, and no way', async () => {
    const { t } = await fresh();
    await ask(t, 'say', said());
    await ask(t, 'say', said({ state: 'near', place: null }));
    expect(await ask<TripView>(t, 'look')).toMatchObject({ state: 'near', place: { lon: 103.85, lat: 1.29 }, line: '', eta: null });
  });
  it('stays for half an hour after they arrive, and then nothing is changed', async () => {
    const { t } = await fresh();
    const told = await ask<{ until: number }>(t, 'say', said({ state: 'there', place: null, line: '' }));
    expect(Math.abs(told.until - Date.now() - TRIP_AFTER)).toBeLessThan(5_000);
    await ask(t, 'say', said());
    expect(await ask<TripView>(t, 'look')).toMatchObject({ state: 'there', place: null });
  });
  it('ends when it is told to, for whoever is looking too', async () => {
    const { t } = await fresh(), w = await watch(t);
    await until(() => w.view()); w.ws!.send('ping'); // as the page does
    await ask(t, 'end');
    await until(() => w.closed);
    expect(w.got.at(-1)).toEqual({ over: true });
    expect(await ask(t, 'look')).toBeNull();
    expect(await ask(t, 'owner')).toBeNull();
    expect(await ask(t, 'say', said())).toBeNull();
    expect((await watch(t)).status).toBe(404);
  });
  it('lasts two hours at least and eight at most', async () => {
    const now = Date.now();
    expect(Math.abs((await fresh(null)).until - now - TRIP_LEAST)).toBeLessThan(5_000);
    expect(Math.abs((await fresh(now + 20 * 3_600_000)).until - now - TRIP_LONGEST)).toBeLessThan(5_000);
    const { t } = await fresh();
    expect((await ask<{ until: number }>(t, 'say', said({ eta: now + 90 * 3_600_000 }))).until).toBeLessThanOrEqual(Date.now() + TRIP_LONGEST);
  });
});

// ---------- the API ----------
const V = '2026.12.21-1', EMPTY = new Uint8Array();
// A zip without compression, as the packer writes it
function zip(files: Record<string, Uint8Array>) {
  const out: number[] = [], list: number[] = [], w = (to: number[], ...v: [number, 2 | 4][]) => v.forEach(([x, b]) => { for (let i = 0; i < b; i++) to.push((x >>> (8 * i)) & 255); });
  for (const [name, bytes] of Object.entries(files)) {
    const at = out.length, letters = [...new TextEncoder().encode(name)];
    w(out, [0x04034b50, 4], [20, 2], [0, 2], [0, 2], [0, 4], [0, 4], [bytes.length, 4], [bytes.length, 4], [letters.length, 2], [0, 2]); out.push(...letters, ...bytes);
    w(list, [0x02014b50, 4], [20, 2], [20, 2], [0, 2], [0, 2], [0, 4], [0, 4], [bytes.length, 4], [bytes.length, 4], [letters.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]); list.push(...letters);
  }
  const from = out.length, many = Object.keys(files).length;
  out.push(...list); w(out, [0x06054b50, 4], [0, 2], [0, 2], [many, 2], [many, 2], [list.length, 4], [from, 4], [0, 2]);
  return Uint8Array.from(out);
}
const TILE = Uint8Array.from({ length: 300 }, (_, i) => i & 255);
const archive = zip({ 'area_0_0.glb': Uint8Array.of(9, 9), 'area_1_2.glb': TILE });
const manifest = new TextEncoder().encode(JSON.stringify({ format: 4, origin_lonlat: [103.8, 1.35], lods: { island: { tile: 16_000 }, area: { tile: 2_000 } }, archives: [{ file: 'sg_area_4_0_0.zip', pack: 'sg_1.pack', offset: 10, bytes: archive.length }] }));
const pack = Uint8Array.from([...new Uint8Array(10), ...archive]);

let pg: PGlite, app: ReturnType<typeof createApp>, mail: Record<string, string>, asked: number, held: Map<string, { user: string; view: TripView }>, r2: Map<string, Uint8Array>, down: number;
beforeEach(async () => {
  pg = await freshDb();
  mail = {}; asked = 0; held = new Map(); r2 = new Map(); down = 0;
  const db: Db = { run: (user, text, params = []) => { asked++; return pg.transaction(async (tx) => { await tx.query('set local role app_user'); await tx.query("select set_config('app.user_id', $1, true)", [user ?? '']); return (await tx.query(text, params)).rows as never; }); } };
  const trips: Trips = {
    start: async (h, { user, ...t }) => { held.set(h, { user, view: { ...t, state: 'going', cc: '', place: null, line: '', first: t.eta, until: 5 } }); return 5; },
    say: async (h, x) => { const t = held.get(h); if (!t) return null; t.view = { ...t.view, ...x, place: x.place && { ...x.place, at: 1 } }; return { watching: 2, until: 5 }; },
    end: async (h) => { if (down-- > 0) throw new Error('down'); held.delete(h); },
    look: async (h) => held.get(h)?.view ?? null, owner: async (h) => held.get(h)?.user ?? null,
    watch: async (h) => Response.json({ watching: held.has(h) }),
  };
  const file = (b: Uint8Array) => ({ body: new Response(b as Uint8Array<ArrayBuffer>).body!, size: b.length });
  const maps: Maps = {
    limitBytes: 1e9,
    store: {
      get: async (k) => (r2.has(k) ? file(r2.get(k)!) : null),
      part: async (k, at) => { const b = r2.get(k); return b ? { bytes: 'last' in at ? b.slice(-at.last) : b.slice(at.offset, at.offset + at.bytes), size: b.length } : null; },
      put: async (k, f) => { r2.set(k, new Uint8Array(await new Response(f.body).arrayBuffer())); },
      delete: async () => undefined, deletePrefix: async () => undefined,
    },
    source: { latestVersion: async (cc) => (cc === 'SG' ? V : null), download: async (_cc, _v, name, at) => { const b = name === 'manifest.json' ? manifest : name === 'sg_1.pack' ? pack : EMPTY; return file(at ? b.slice(at.offset, at.offset + at.bytes) : b); } },
  };
  app = createApp(() => ({ db, pepper: 'p'.repeat(32), mail: async (to, code) => void (mail[to] = code), trips, maps }));
});
const call = async (path: string, o: { auth?: string; body?: unknown; method?: string; headers?: Record<string, string> } = {}) => {
  const res = await app.request(`/api/v1${path}`, { method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json', 'x-zia-csrf': '1', 'x-zia-client': 'native', ...(o.auth && { authorization: o.auth }), ...o.headers }, ...(o.body !== undefined && { body: JSON.stringify(o.body) }) });
  const bytes = new Uint8Array(await res.clone().arrayBuffer());
  return { status: res.status, headers: res.headers, bytes, json: await res.json().catch(() => null) as any };
};
const signIn = async (email: string) => { await call('/auth/start', { body: { email } }); return `Bearer ${(await call('/auth/verify', { body: { email, code: mail[email] } })).json.token as string}`; };
const share = async (auth: string) => { const r = await call('/trips', { auth, body: { avatar: 'pal:bunny', home: true, eta: null } }); expect(r.status).toBe(201); return r.json as TripLink; };

describe('a link', () => {
  it('opens the trip for whoever has it, without asking the database', async () => {
    const auth = await signIn('mum@x.co'), link = await share(auth);
    expect(link.token).toMatch(/^[\w-]{44}$/);
    expect(link.key).not.toBe(link.token);
    const before = asked;
    expect((await call('/trips/at', { auth: `Bearer ${link.key}`, body: said() })).json).toEqual({ watching: 2, until: 5 });
    expect((await call('/trip', { auth: `Trip ${link.token}` })).json.trip).toMatchObject({ name: 'Someone', place: { lon: 103.85 } });
    expect((await call('/trip/live', { headers: { upgrade: 'websocket', 'sec-websocket-protocol': `zia, ${link.token}` } })).json).toEqual({ watching: true });
    expect(asked).toBe(before);
    expect([...held.keys()][0]).not.toContain(link.token.slice(0, 22)); // the object's name does not give the link away
  });
  it('is no use for anything else, and nothing else opens it', async () => {
    const auth = await signIn('mum@x.co'), { token, key } = await share(auth);
    const wrong = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    for (const t of ['', 'x', wrong, key, `${token}a`]) expect((await call('/trip', { auth: `Trip ${t}` })).status).toBe(404);
    for (const k of ['', wrong, token]) {
      expect((await call('/trips/at', { auth: `Bearer ${k}`, body: said() })).status).toBe(404);
      expect((await call('/trips/end', { auth: `Bearer ${k}`, body: {} })).status).toBe(404);
    }
    expect((await call('/trip/live', { headers: { upgrade: 'websocket', 'sec-websocket-protocol': `zia, ${key}` } })).status).toBe(404);
    expect((await call('/me', { auth: `Bearer ${token}` })).status).toBe(401);
    expect((await call('/me', { auth: `Bearer ${key}` })).status).toBe(401);
    expect(held.size).toBe(1);
  });
  it('refuses what is not a place or a way', async () => {
    const { key } = await share(await signIn('mum@x.co')), at = (b: unknown) => call('/trips/at', { auth: `Bearer ${key}`, body: b });
    expect((await at(said({ place: { lon: 200, lat: 0 } }))).status).toBe(400);
    expect((await at(said({ line: '<script>' }))).status).toBe(400);
    expect((await at(said({ cc: '../' }))).status).toBe(400);
  });
  it('ends by its key, by taking all back, by a break, by signing out and with the account', async () => {
    const auth = await signIn('mum@x.co'), link = await share(auth);
    await call('/trips/end', { auth: `Bearer ${link.key}`, body: {} });
    expect(held.size).toBe(0);
    await share(auth); await share(auth);
    down = 1; // one that does not answer is asked again
    await call('/trips', { auth, method: 'DELETE' });
    expect(held.size).toBe(0);
    await share(auth);
    await call('/auth/sign-out', { auth, body: {} });
    expect(held.size).toBe(0);
    expect((await call('/trip', { auth: `Trip ${link.token}` })).json.error.code).toBe('trip_over');
  });
  it('asks for a session, and gives an old link up for a fourth', async () => {
    expect((await call('/trips', { body: { avatar: 'pal:bunny', home: true, eta: null } })).status).toBe(401);
    const auth = await signIn('mum@x.co'), [first] = [await share(auth), await share(auth), await share(auth), await share(auth)];
    expect(held.size).toBe(3);
    expect((await call('/trip', { auth: `Trip ${first.token}` })).status).toBe(404);
  });
});

describe('the map for a link', () => {
  it('comes tile by tile, only the lighter levels, and only with a link', async () => {
    const { token } = await share(await signIn('mum@x.co')), auth = `Trip ${token}`;
    expect((await call('/trip/map/SG')).status).toBe(404);
    expect((await call('/trip/map/SG', { auth })).json).toEqual({ country: 'SG', version: V, origin: [103.8, 1.35], tile: { island: 16_000, area: 2_000 } });
    const tile = await call(`/trip/map/SG/${V}/area/1/2`, { auth });
    expect([tile.status, tile.headers.get('content-type')]).toEqual([200, 'model/gltf-binary']);
    expect(tile.bytes).toEqual(TILE);
    const before = asked;
    expect((await call(`/trip/map/SG/${V}/area/0/0`, { auth })).bytes).toEqual(Uint8Array.of(9, 9));
    expect(asked).toBe(before); // the second one is quick
    expect((await call(`/trip/map/SG/${V}/area/3/3`, { auth })).status).toBe(204); // in the archive, but sea
    expect((await call(`/trip/map/SG/${V}/area/-9/3`, { auth })).status).toBe(204);
    expect((await call(`/trip/map/SG/${V}/street/1/2`, { auth })).status).toBe(401);
    expect((await call('/trip/map/SG/2020.01.01-1/area/1/2', { auth })).status).toBe(404);
    expect((await call(`/trip/map/SG/${V}/area/1/2`)).status).toBe(404);
    expect((await call('/trip/map/FR', { auth })).status).toBe(404);
  });
});
