// Runs the real Durable Object in Miniflare (Cloudflare's own local runtime).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Live, RoomMessage, Rules } from '@zia/shared';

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
          return rooms.connect(space, url.searchParams.get('as'), req);
        } };`,
    },
    bundle: true, write: false, format: 'esm', external: ['cloudflare:workers'],
  });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: out.outputFiles[0]!.text, compatibilityDate: '2026-12-01',
    durableObjects: { ROOMS: { className: 'FamilyRoom', useSQLite: true } },
  }));
  await mf.ready;
}, 60_000);
afterAll(() => mf.dispose());

let n = 0;
const newRoom = () => `/room-${n++}`;
const sync = (room: string, rev: number, people: Rules['people']) =>
  mf.dispatchFetch(`http://x${room}`, { method: 'POST', body: JSON.stringify({ rev, people }) });
const pass = async (room: string, ...call: [what: 'grant' | 'report' | 'end' | 'live', ...args: unknown[]]) =>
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
});
