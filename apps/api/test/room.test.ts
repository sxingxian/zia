// Runs the real Durable Object in Miniflare (Cloudflare's own local runtime).
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Live, RoomMessage, Rules } from '@zia/shared';

type Push = { to: string; title: string; body: string; channelId: string; tag: string; data: { sos: string; person: string } };
let pushed: Push[] = []; // what Expo was asked to send
let expoDown = false, slow: Promise<unknown> = Promise.resolve();

let mf: Miniflare;
const here = new URL('.', import.meta.url).pathname;

beforeAll(async () => {
  const out = await build({
    stdin: {
      resolveDir: here,
      contents: `import { durableRooms } from '../src/room';
        export { FamilyRoom } from '../src/room';
        export default { async fetch(req, env) {
          const rooms = durableRooms(env.ROOMS), url = new URL(req.url), space = url.pathname;
          if (req.method === 'PUT') { const [what, ...args] = await req.json(); return Response.json(await rooms[what](space, ...args) ?? null); }
          if (req.method === 'POST') { await rooms.sync(space, await req.json()); return new Response('ok'); }
          return rooms.connect(space, url.searchParams.get('as'), url.searchParams.get('as'), req);
        } };`,
    },
    bundle: true, write: false, format: 'esm', external: ['cloudflare:workers', 'node:*'],
    plugins: [{ name: 'faster', setup: (b) => b.onLoad({ filter: /src\/sos\.ts$/ }, async ({ path }) => {
      const code = (await readFile(path, 'utf8')).replace('[0, 30_000, 60_000, 120_000, 300_000]', '[0, 400, 800]').replace('PRACTICE_MS = 10 * 60_000', 'PRACTICE_MS = 700').replace('? 10_000 :', '? 100 :');
      if (!/\[0, 400, 800\][^]*PRACTICE_MS = 700[^]*\? 100 :/.test(code)) throw new Error('sos.ts has other times now');
      return { contents: code, loader: 'ts' };
    }) }],
  });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: out.outputFiles[0]!.text, compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'], bindings: { DATABASE_URL: 'postgres://u:p@h.neon.tech/x', KEYS_SECRET: '7'.repeat(64) },
    outboundService: async (req: Request) => {
      if (expoDown) return new Response('down', { status: 503 });
      if (req.url !== 'https://exp.host/--/api/v2/push/send') throw new Error(`asked ${req.url}`);
      const all = (await req.json()) as Push[];
      pushed.push(...all);
      await slow;
      return Response.json({ data: all.map((m) => (m.to.includes('gone') ? { status: 'error', message: 'x', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'x' })) });
    },
    durableObjects: { ROOMS: { className: 'FamilyRoom', useSQLite: true } },
  }));
  await mf.ready;
}, 60_000);
afterAll(() => mf.dispose());

let n = 0;
const newRoom = () => `/room-${n++}`;
type P = Pick<Rules['people'][number], 'id' | 'sharing' | 'pausedUntil'> & Partial<Rules['people'][number]>;
const sync = (room: string, rev: number, people: P[]) =>
  mf.dispatchFetch(`http://x${room}`, { method: 'POST', body: JSON.stringify({ rev, people: people.map((p) => ({ name: p.id, role: 'adult', phones: [], ...p })) }) });
const pass = async (room: string, ...call: [what: 'grant' | 'report' | 'end' | 'live' | 'sos' | 'pastSos', ...args: unknown[]]) =>
  (await mf.dispatchFetch(`http://x${room}`, { method: 'PUT', body: JSON.stringify(call) })).json();
const on = (id: string, pausedUntil: number | null = null) => ({ id, sharing: true, pausedUntil });
const here1 = { lon: 103.85, lat: 1.29, acc: 12, moving: true, battery: 62 };

const bus = (more = {}) => ({ ride: { cc: 'SG', no: '14e', dir: 1, from: '03031', off: '17009', on: Date.now(), next: '03032', nextAt: null, left: 5, offAt: null, done: false, ...more } });

async function join(room: string, user: string) {
  const res = await mf.dispatchFetch(`http://x${room}?as=${user}`, { headers: { upgrade: 'websocket' } });
  const ws = res.webSocket;
  if (!ws) return { status: res.status } as never;
  const seen: Record<string, Live> = {};
  const state = { status: res.status, seen, closed: 0, got: 0 };
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data)) as RoomMessage;
    state.got++;
    if ('all' in m) { for (const k of Object.keys(seen)) delete seen[k]; for (const p of m.all) seen[p.id] = p; } else seen[m.one.id] = m.one;
  });
  ws.addEventListener('close', (e) => { state.closed = e.code; });
  ws.accept();
  return Object.assign(state, { say: (v: unknown) => ws.send(typeof v === 'string' ? v : JSON.stringify(v)) });
}
const until = async (ok: () => unknown) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); expect(ok()).toBeTruthy(); };
const quiet = () => new Promise((r) => setTimeout(r, 150));

describe('the live room', () => {
  it('shows a place to the family, stamped by the server', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum'), on('kid')]);
    const [mum, kid] = [await join(r, 'mum'), await join(r, 'kid')];
    kid.say({ ...here1, at: 5, id: 'mum' }); // made-up time and name are ignored
    await until(() => mum.seen.kid?.place);
    expect(mum.seen.kid!.place).toMatchObject(here1);
    expect(Math.abs(mum.seen.kid!.place!.at - Date.now())).toBeLessThan(5_000);
    expect(mum.seen.mum!.place).toBeNull();
    // someone who comes later sees it too
    expect((await join(r, 'mum')) && true).toBe(true);
  });

  it('turns strangers away, and keeps families apart', async () => {
    const [a, b] = [newRoom(), newRoom()];
    await sync(a, 1, [on('mum')]);
    await sync(b, 1, [on('other')]);
    expect((await join(a, 'other')).status).toBe(403);
    expect((await join(newRoom(), 'mum')).status).toBe(403);
    const [mum, other] = [await join(a, 'mum'), await join(b, 'other')];
    mum.say(here1);
    await until(() => mum.seen.mum?.place);
    await quiet();
    expect(Object.keys(other.seen)).toEqual(['other']);
  });

  it('forgets the place at once on a pause, and takes none until it ends', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum'), on('gran')]);
    const [mum, gran] = [await join(r, 'mum'), await join(r, 'gran')];
    gran.say(here1);
    await until(() => mum.seen.gran?.place);
    const end = Date.now() + 3600e3;
    await sync(r, 2, [on('mum'), on('gran', end)]);
    await until(() => mum.seen.gran?.pausedUntil === end);
    expect(mum.seen.gran!.place).toBeNull();
    gran.say(here1);
    await quiet();
    expect(mum.seen.gran!.place).toBeNull();
    // older rules arriving late change nothing
    await sync(r, 1, [on('mum'), on('gran')]);
    gran.say(here1);
    await quiet();
    expect(mum.seen.gran).toMatchObject({ pausedUntil: end, place: null });
    // the pause was ended: sharing goes on, the old place did not come back
    await sync(r, 3, [on('mum'), on('gran')]);
    await until(() => mum.seen.gran?.pausedUntil === null);
    expect(mum.seen.gran!.place).toBeNull();
    gran.say(here1);
    await until(() => mum.seen.gran?.place);
  });

  it('takes no place from someone who has not said yes', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum'), { id: 'dad', sharing: false, pausedUntil: null }]);
    const [mum, dad] = [await join(r, 'mum'), await join(r, 'dad')];
    dad.say(here1);
    await quiet();
    expect(mum.seen.dad).toEqual({ id: 'dad', sharing: false, pausedUntil: null, place: null });
  });

  it('cuts off a removed member and forgets them', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum'), on('ex')]);
    const [mum, ex] = [await join(r, 'mum'), await join(r, 'ex')];
    ex.say(here1);
    await until(() => mum.seen.ex?.place);
    await sync(r, 2, [on('mum')]);
    await until(() => ex.closed === 4001);
    await until(() => !mum.seen.ex);
    const before = ex.got;
    mum.say(here1);
    await until(() => mum.seen.mum?.place);
    expect(ex.got).toBe(before);
    expect((await join(r, 'ex')).status).toBe(403);
  });

  it('ignores nonsense and floods', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum')]);
    const mum = await join(r, 'mum');
    for (const bad of ['', '{', 'null', { ...here1, lat: 91 }, { ...here1, lon: null }, { ...here1, battery: 200 }, JSON.stringify(here1) + ' '.repeat(600)]) mum.say(bad);
    await quiet();
    expect(mum.seen.mum!.place).toBeNull();
    mum.say(here1);
    await until(() => mum.seen.mum?.place);
    mum.say({ ...here1, lat: 2 }); // too soon after the last one
    await quiet();
    expect(mum.seen.mum!.place!.lat).toBe(1.29);
  });

  it('keeps at most five connections a person', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum')]);
    const all: Awaited<ReturnType<typeof join>>[] = [];
    for (let i = 0; i < 6; i++) all.push(await join(r, 'mum'));
    all[5]!.say(here1);
    await until(() => all.slice(1).every((p) => p.seen.mum?.place));
    await quiet();
    expect(all[0]!.seen.mum!.place).toBeNull(); // the oldest was let go
  });

  it('shows a bus ride until it is over', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum'), on('lena')]);
    const [mum, lena] = [await join(r, 'mum'), await join(r, 'lena')];
    lena.say(bus({ at: 5 }));
    await until(() => mum.seen.lena?.ride);
    expect(mum.seen.lena!.ride).toMatchObject({ no: '14e', off: '17009' });
    expect(Math.abs(mum.seen.lena!.ride!.at - Date.now())).toBeLessThan(5_000);
    lena.say(here1); // a place does not take the ride away
    await until(() => mum.seen.lena?.place);
    expect(mum.seen.lena!.ride).toBeTruthy();
    expect((await join(r, 'mum')) && mum.seen.lena!.ride).toBeTruthy();
    lena.say({ ride: null });
    await until(() => !mum.seen.lena!.ride);
    expect(mum.seen.lena!.place).toBeTruthy();
  });

  it('tells the server what the map shows, for Superior Niko', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum'), on('gran')]);
    (await join(r, 'gran')).say(here1);
    await quiet();
    expect((await pass(r, 'live') as Live[]).find((p) => p.id === 'gran')).toMatchObject({ sharing: true, place: { lon: 103.85, moving: true } });
    await sync(r, 2, [on('mum'), on('gran', Date.now() + 3_600_000)]);
    expect((await pass(r, 'live') as Live[]).find((p) => p.id === 'gran')!.place).toBeNull();
  });

  it('ends a ride with a pause, and takes none from those who do not share', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum'), on('lena'), { id: 'dad', sharing: false, pausedUntil: null }]);
    const [mum, lena, dad] = [await join(r, 'mum'), await join(r, 'lena'), await join(r, 'dad')];
    lena.say(bus());
    dad.say(bus());
    await until(() => mum.seen.lena?.ride);
    await sync(r, 2, [on('mum'), on('lena', Date.now() + 3600e3), { id: 'dad', sharing: false, pausedUntil: null }]);
    await until(() => !mum.seen.lena!.ride);
    lena.say(bus());
    await quiet();
    expect([mum.seen.lena!.ride, mum.seen.dad!.ride]).toEqual([undefined, undefined]);
    await sync(r, 3, [on('mum'), on('lena')]); // the old ride does not come back
    await until(() => mum.seen.lena?.pausedUntil === null);
    expect(mum.seen.lena!.ride).toBeUndefined();
  });

  it('takes no made-up ride', async () => {
    const r = newRoom();
    await sync(r, 1, [on('mum')]);
    const mum = await join(r, 'mum');
    for (const bad of [{ no: 'Call me!' }, { from: 'here' }, { on: Date.now() - 4 * 3600e3 }, { on: Date.now() + 3600e3 }, { left: -1 }]) mum.say(bus(bad));
    await quiet();
    expect(mum.seen.mum!.ride).toBeUndefined();
  });

  describe('sharing passes', () => {
    const later = () => Date.now() + 60_000;

    it('takes a place with a good pass, and shows it to this family only', async () => {
      const [r, other] = [newRoom(), newRoom()];
      await sync(r, 1, [on('mum'), on('kid')]);
      await sync(other, 1, [on('kid')]);
      const mum = await join(r, 'mum');
      expect(await pass(r, 'grant', 'kid', 's1', 'p1', later())).toBe(true);
      expect(await pass(r, 'report', 'p1', here1)).toEqual({ pausedUntil: null });
      await until(() => mum.seen.kid?.place?.lat === 1.29);
      expect(mum.seen.mum!.place).toBeNull();
      expect(await pass(other, 'report', 'p1', here1)).toBeNull();
      expect(await pass(r, 'report', 'made-up', here1)).toBeNull();
    });

    it('takes a ride with a good pass, under the same rules', async () => {
      const r = newRoom();
      await sync(r, 1, [on('mum'), on('kid')]);
      const mum = await join(r, 'mum');
      await pass(r, 'grant', 'kid', 's1', 'p1', later());
      expect(await pass(r, 'report', 'made-up', bus())).toBeNull();
      expect(await pass(r, 'report', 'p1', bus())).toEqual({ pausedUntil: null });
      await until(() => mum.seen.kid?.ride?.no === '14e');
      expect(mum.seen.mum!.ride).toBeUndefined();
      await pass(r, 'report', 'p1', { ride: null });
      await until(() => !mum.seen.kid!.ride);
      const end = Date.now() + 3600e3;
      await sync(r, 2, [on('mum'), on('kid', end)]);
      expect(await pass(r, 'report', 'p1', bus())).toEqual({ pausedUntil: end });
      await sync(r, 3, [on('mum'), on('kid')]);
      await quiet();
      expect(mum.seen.kid!.ride).toBeUndefined();
    });

    it('gives none to a stranger or to someone who does not share', async () => {
      const r = newRoom();
      await sync(r, 1, [{ id: 'dad', sharing: false, pausedUntil: null }]);
      expect(await pass(r, 'grant', 'dad', 's1', 'p1', later())).toBe(false);
      expect(await pass(r, 'grant', 'ex', 's1', 'p1', later())).toBe(false);
      expect(await pass(r, 'report', 'p1', here1)).toBeNull();
    });

    it('keeps nothing during a pause, and says until when', async () => {
      const r = newRoom();
      await sync(r, 1, [on('kid')]);
      await pass(r, 'grant', 'kid', 's1', 'p1', later());
      const end = Date.now() + 3600e3;
      await sync(r, 2, [on('kid', end)]);
      expect(await pass(r, 'report', 'p1', here1)).toEqual({ pausedUntil: end });
      await sync(r, 3, [on('kid')]);
      expect((await join(r, 'kid')) && (await pass(r, 'report', 'p1', here1))).toEqual({ pausedUntil: null });
    });

    it('ends with its time, the sign-in it came from, or the membership', async () => {
      const r = newRoom();
      await sync(r, 1, [on('mum'), on('kid')]);
      await pass(r, 'grant', 'kid', 'phone', 'old', Date.now() - 1);
      expect(await pass(r, 'report', 'old', here1)).toBeNull();
      await pass(r, 'grant', 'kid', 'phone', 'p1', later());
      await pass(r, 'grant', 'kid', 'tablet', 'p2', later());
      await pass(r, 'end', 'phone');
      expect(await pass(r, 'report', 'p1', here1)).toBeNull();
      expect(await pass(r, 'report', 'p2', here1)).not.toBeNull();
      await sync(r, 2, [on('mum')]);
      await sync(r, 3, [on('mum'), on('kid')]); // back again: the old pass stays dead
      expect(await pass(r, 'report', 'p2', here1)).toBeNull();
    });

    it('keeps the newest two of a sign-in', async () => {
      const r = newRoom();
      await sync(r, 1, [on('kid')]);
      const t = later();
      for (const p of ['p1', 'p2', 'p3']) await pass(r, 'grant', 'kid', 's1', p, t);
      expect(await pass(r, 'report', 'p1', here1)).toBeNull();
      for (const p of ['p2', 'p3']) expect(await pass(r, 'report', p, here1)).not.toBeNull();
    });
  });

  describe('an SOS', () => {
    let mine = new Set<string>(); // alarms of earlier tests may still ring
    const sent = () => pushed.filter((p) => mine.has(p.tag));
    beforeEach(() => { mine = new Set(); pushed = []; expoDown = false; slow = Promise.resolve(); });
    const phone = (id: string) => ({ name: id[0]!.toUpperCase() + id.slice(1), phones: [`ExponentPushToken[${id}-phone]`] });
    const mum = { ...on('mum'), role: 'owner' as const, ...phone('mum') }, dad = { ...on('dad'), role: 'guardian' as const, ...phone('dad') };
    const lena = { ...on('lena'), role: 'child' as const, ...phone('lena') }, gran = { ...on('gran'), name: 'Gran' }; // gran: no notifications
    const start = (id: string, more = {}) => { mine.add(id); return { do: 'start', id, place: here1, practice: false, ...more }; };
    const to = (who: string) => sent().filter((p) => p.to.includes(who));
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    async function family(...people: P[]) {
      const r = newRoom();
      await sync(r, 1, people);
      return { r, act: (who: string, act: unknown) => pass(r, 'sos', who, act), eye: await join(r, 'mum') };
    }

    it('alarms everyone else, and never says where in the notification', async () => {
      const { act, eye } = await family(mum, dad, lena, gran), id = randomUUID();
      expect(await act('lena', start(id))).toBe(true);
      await until(() => to('dad').length && to('mum').length);
      expect(sent()[0]).toMatchObject({ title: 'SOS from Lena', channelId: 'sos', tag: id, data: { sos: id, person: 'lena' } });
      expect(JSON.stringify(sent())).not.toMatch(/103\.8|1\.29/);
      expect(to('lena')).toEqual([]);
      await until(() => eye.seen.lena?.sos);
      expect(eye.seen.lena!.place).toMatchObject(here1);
      expect(eye.seen.lena!.sos).toMatchObject({ id, practice: false, ended: null, answers: { mum: { state: 'sent' }, dad: { state: 'sent' }, gran: { state: 'none' } } });
      expect(JSON.stringify(eye.seen)).not.toContain('PushToken'); // addresses stay here
    });

    it('rings for no child whose guardian turned it off, until it is on again', async () => {
      const { r, act, eye } = await family(mum, dad, { ...lena, quiet: true }), id = randomUUID();
      await act('dad', start(id));
      await until(() => to('mum').length && eye.seen.dad?.sos);
      expect(to('lena')).toEqual([]);
      expect(eye.seen.dad!.sos!.answers.lena!.state).toBe('none');
      await sync(r, 2, [mum, dad, lena]);
      await until(() => to('lena').length === 1);
    });

    it('rings again until someone comes, but not those who have seen it', async () => {
      const { act, eye } = await family(mum, dad, lena), id = randomUUID();
      await act('lena', start(id));
      await until(() => to('dad').length === 1);
      await act('mum', { do: 'seen', id });
      await until(() => to('dad').length === 2);
      expect(to('mum')).toHaveLength(1);
      await act('dad', { do: 'coming', id });
      await act('dad', { do: 'seen', id }); // opening Zia again does not take it back
      await until(() => eye.seen.lena?.sos?.answers.dad?.state === 'coming');
      expect(eye.seen.lena!.sos!.answers.mum!.state).toBe('seen');
      await wait(900);
      expect(sent()).toHaveLength(3);
    });

    it('stops by itself after the last ring', async () => {
      const { act } = await family(mum, lena);
      await act('lena', start(randomUUID()));
      await wait(1500);
      expect(to('mum')).toHaveLength(3);
    });

    it('beats a pause and a missing yes, and puts both back when it ends', async () => {
      const end = Date.now() + 3600e3;
      const { r, act, eye } = await family(mum, { ...lena, pausedUntil: end }, { ...dad, sharing: false });
      const [a, b] = [randomUUID(), randomUUID()];
      const kid = await join(r, 'lena');
      kid.say({ sos: start(a, { place: null }) }); // over the live connection, before the phone knows where it is
      await act('dad', start(b));
      await until(() => eye.seen.lena?.sos && eye.seen.dad?.place);
      expect(eye.seen.lena!.place).toBeNull();
      kid.say(here1);
      await until(() => eye.seen.lena?.place);
      expect(eye.seen.lena!.pausedUntil).toBe(end); // the pause itself is still there
      // new rules arriving in between do not hide the place
      await sync(r, 2, [mum, { ...lena, pausedUntil: end }, { ...dad, sharing: false }]);
      await quiet();
      expect(eye.seen.lena!.place).toBeTruthy();
      expect(await pass(r, 'grant', 'dad', 's1', 'p1', Date.now() + 60_000)).toBe(true); // to go on when the phone is locked
      expect(await pass(r, 'report', 'p1', here1)).toEqual({ pausedUntil: null, sos: true });
      await act('lena', { do: 'end', id: a });
      await act('dad', { do: 'end', id: b });
      await until(() => eye.seen.lena?.sos?.ended && eye.seen.dad?.sos?.ended);
      expect([eye.seen.lena!.place, eye.seen.dad!.place]).toEqual([null, null]);
      expect(await pass(r, 'report', 'p1', here1)).toEqual({ pausedUntil: null });
      kid.say(here1);
      await quiet();
      expect([eye.seen.lena!.place, eye.seen.dad!.place]).toEqual([null, null]);
    });

    it('ends only by its sender, or by a guardian for a child', async () => {
      const { act, eye } = await family(mum, dad, lena, gran), [a, b] = [randomUUID(), randomUUID()];
      await act('lena', start(a));
      await act('gran', start(b));
      expect(await act('gran', { do: 'end', id: a })).toBe(false);
      expect(await act('dad', { do: 'end', id: b })).toBe(false); // a grown-up
      expect(await act('lena', { do: 'coming', id: a })).toBe(false); // not to your own
      expect(await act('stranger', { do: 'end', id: a })).toBe(false);
      expect(await act('dad', { do: 'end', id: a })).toBe(true);
      expect(await act('gran', { do: 'end', id: b })).toBe(true);
      await until(() => eye.seen.lena?.sos?.by === 'dad' && eye.seen.gran?.sos?.by === 'gran');
      await until(() => to('mum').some((p) => p.title === 'Gran is safe') && to('mum').some((p) => p.body === 'Dad ended it.'));
      expect(to('mum').filter((p) => p.channelId === 'sos-over')).toHaveLength(2);
    });

    it('counts once, however often and late it arrives', async () => {
      const { r, act, eye } = await family(mum, lena), id = randomUUID();
      await act('lena', start(id));
      await act('lena', start(id));
      await act('lena', start(randomUUID())); // the app was closed and has forgotten the first
      await until(() => eye.seen.lena?.sos);
      expect(eye.seen.lena!.sos!.id).toBe(id);
      expect(await act('mum', start(id))).toBe(false); // nobody else's id
      await act('lena', { do: 'end', id });
      expect(await act('lena', start(id))).toBe(true); // a retry that was slow
      await quiet();
      expect(eye.seen.lena!.sos!.ended).toBeTruthy();
      expect(await pass(r, 'pastSos')).toHaveLength(1);
    });

    it('goes out when Expo is back, and hears an end that comes while it is sending', async () => {
      const { act } = await family(mum, lena), id = randomUUID();
      expoDown = true;
      await act('lena', start(id));
      await wait(250);
      expoDown = false;
      let go = () => {};
      slow = new Promise<void>((r) => { go = r; });
      await until(() => to('mum').length === 1);
      await act('lena', { do: 'end', id });
      go();
      await until(() => to('mum').length === 2);
      expect(to('mum')[1]!.title).toBe('Lena is safe');
      await wait(900);
      expect(sent()).toHaveLength(2);
    });

    it('says when no phone of a person takes notifications any more', async () => {
      const { act, eye } = await family(mum, { ...dad, phones: ['ExponentPushToken[gone-long-ago]'] }, lena);
      await act('lena', start(randomUUID()));
      await until(() => to('gone').length);
      await wait(100);
      const late = eye.seen.lena!.sos!.answers;
      expect(late.dad!.state).toBe('none');
      expect(late.mum!.state).toBe('sent');
    });

    it('keeps a practice apart: one alarm, no place, and a real one goes first', async () => {
      const { act, eye } = await family(mum, { ...lena, pausedUntil: Date.now() + 3600e3 });
      await act('lena', start(randomUUID(), { practice: true }));
      await until(() => to('mum').length);
      expect(to('mum')[0]!.title).toBe('Practice SOS from Lena');
      await until(() => eye.seen.lena?.sos?.practice);
      expect(eye.seen.lena!.place).toBeNull();
      const real = randomUUID();
      await act('lena', start(real));
      await until(() => eye.seen.lena?.sos?.id === real && eye.seen.lena.place);
      await until(() => to('mum').some((p) => p.title === 'SOS from Lena'));
      await act('lena', { do: 'end', id: real });
      mine = new Set();
      await act('lena', start(randomUUID(), { practice: true }));
      await until(() => eye.seen.lena?.sos?.practice);
      await until(() => !eye.seen.lena?.sos?.practice); // runs out
      expect(sent()).toHaveLength(1);
      for (let i = 0; i < 3; i++) { // one at a time, however slow this machine is
        await act('lena', start(randomUUID(), { practice: true }));
        await until(() => eye.seen.lena?.sos?.practice);
        await until(() => !eye.seen.lena?.sos?.practice);
      }
      expect(await act('lena', start(randomUUID(), { practice: true }))).toBe(false); // enough for this hour
      expect(await act('lena', start(randomUUID()))).toBe(true);
    });

    it('leaves nothing of someone who is gone', async () => {
      const { r, act } = await family(mum, dad, lena), [a, b] = [randomUUID(), randomUUID()];
      await act('lena', start(a));
      await act('mum', start(b));
      await act('lena', { do: 'coming', id: b });
      expect(await pass(r, 'pastSos')).toHaveLength(2);
      await sync(r, 2, [mum, dad]);
      const left = await pass(r, 'pastSos');
      expect(left).toHaveLength(1);
      expect(JSON.stringify(left)).not.toContain('lena');
    });
  });
});
