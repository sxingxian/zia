import { beforeEach, describe, expect, it } from 'vitest';
import type { BusRoute, BusStop, BusTimes, LonLat, Ride } from '@zia/shared';
import type { Rides } from '../src/family/closed.ts';
import { Noticer } from '../src/bus/notice.ts';
import { Pocket, type Asked, type Pace } from '../src/bus/pocket.ts';
import { nearHome, Rider, way } from '../src/bus/ride.ts';

// The real Noticer and Rider, on a street with a stop every 0.005 degrees, about 550 m. The phone gives a place as often
// as Pocket asked for
const X = 103.8;
const stops: BusStop[] = Array.from({ length: 16 }, (_, i) => ({ code: `${10 + i}`, name: `${i}`, road: '', lon: X + i * 0.005, lat: 1.3 }));
const routes: BusRoute[] = [{ no: '14', dir: 1, stops: stops.map((s) => s.code) }];
const MIN = 60_000;

let t: number;
let rides: Rides | null;
let live: boolean; // the bus says where it is, and it is where this phone is
let pace: Pace;
let paces: string[]; // what was asked for, with the minutes since the start
let notice: string | null;
let notices: boolean;
let file: Asked | null;
let note: Ride | null; // the ride as the phone keeps it
let said: (Ride | null)[];
let here: LonLat;
let rider: Rider, noticer: Noticer, p: Pocket;
let start: number;

function run() {
  rider = new Rider({ times, say: (r) => { said.push(r); note = r?.done ? null : r; }, now: () => t, later: () => () => undefined });
  noticer = new Noticer({ data: () => ({ cc: 'SG', stops, routes }), times, now: () => t });
  rider.wake(false);
  p = new Pocket({
    may: async () => rides,
    pace: async (x) => { if (x !== pace) { pace = x; paces.push(`${x} ${Math.round((t - start) / 6000) / 10}`); } },
    stopNear: async (at) => stops.some((s) => Math.hypot(s.lon - at.lon, s.lat - at.lat) < 0.003),
    noticer, riding: () => rider.get().ride,
    resume: async () => { if (note && !rider.get().ride) rider.heard(note, (r) => way(routes, stops, r, r.from)); },
    follow: (h) => rider.follow(h),
    start: async (a, h, home) => { const w = way(routes, stops, a, a.from)!; rider.moved(h); rider.start({ ...a, off: nearHome(w, home) }, w); },
    stop: () => rider.stop(),
    canTell: async () => notices, tell: async (kind, a) => { notice = `${kind} ${a.no}`; }, hush: async () => { notice = null; },
    load: async () => file, save: async (a) => { file = a; }, now: () => t,
  });
}
const times = async (_: string, codes: string[]): Promise<BusTimes> => Object.fromEntries(codes.map((s) => [s, live ? [{ no: '14', to: '25', times: [{ at: t + MIN, live: true, load: null, place: here }] }] : []]));
beforeEach(() => {
  t = start = 1_800_000_000_000; rides = { ask: true, home: null }; live = true; pace = 'rough'; paces = []; notice = null; notices = true; file = null; note = null; said = [];
  run();
});

let next = 0; // when the phone gives its next place
async function pass(ms: number, where: (at: number) => LonLat, acc = 40) {
  const [from, end] = [t, t + ms];
  next = Math.max(next, t);
  while (next <= end) {
    t = next;
    here = where((t - from) / 1000);
    const was = pace;
    await p.moved({ ...here, acc: pace === 'rough' ? acc : 10 });
    for (let i = 0; i < 8; i++) await Promise.resolve();
    next = t + { rough: 120_000, exact: 5_000, ride: 30_000 }[pace === was ? was : pace];
  }
  t = end;
}
const wait = (stop: number, minutes: number) => pass(minutes * MIN, () => ({ lon: X + stop * 0.005, lat: 1.3 }));
// 50 s of driving to the next stop and 15 s there: 40 km/h
const bus = (from: number, to: number) => pass((to - from) * 65_000, (s) => ({ lon: X + (from + Math.floor(s / 65) + Math.min(1, (s % 65) / 50)) * 0.005, lat: 1.3 }));
// to and fro, 11 m/s, 220 m beside the line or further
const car = (minutes: number, lat: number) => pass(minutes * MIN, (s) => ({ lon: X + 0.005 + Math.abs(((s * 0.0001 + 0.06) % 0.12) - 0.06), lat }));
beforeEach(() => { next = 0; });

describe('a bus ride with Zia closed', () => {
  it('looks closely, asks, and shares nothing before the yes', async () => {
    await wait(1, 5);
    expect([pace, notice]).toEqual(['rough', null]);
    await bus(1, 7);
    expect(notice).toBe('ask 14');
    expect([pace, said]).toEqual(['rough', []]);
    expect(file).toMatchObject({ no: '14', from: '12' }); // got on at 11, but the first exact places came after it
    await p.answer(true, file!.on);
    expect([pace, notice, file]).toEqual(['ride', 'shared 14', null]);
    expect(said.at(-1)).toMatchObject({ no: '14', from: '12', done: false });
    await p.answer(true, said.at(-1)!.on); // the button is heard twice
    await bus(7, 10);
    expect(said.at(-1)!.next).toBe('20'); // the next place comes at that stop
    await bus(10, 15);
    expect(said.at(-1)).toMatchObject({ next: '25', done: true });
    expect([pace, notice]).toEqual(['rough', null]);
  });

  it('shares by itself once it is sure, for someone who chose that, and says so', async () => {
    rides = { ask: false, home: { lon: X + 10.2 * 0.005, lat: 1.3 } };
    await wait(1, 5); await bus(1, 8);
    expect([notice, pace]).toEqual(['shared 14', 'ride']);
    expect(said.at(-1)).toMatchObject({ no: '14', off: '20' }); // near home
    await bus(8, 11);
    expect(said.at(-1)).toMatchObject({ next: '20', done: true });
  });

  it('asks also then where only the line tells, as a car can drive it too', async () => {
    rides = { ask: false, home: null }; live = false;
    await wait(1, 5); await bus(1, 8);
    expect([notice, said]).toEqual(['ask 14', []]);
  });

  it('takes a no at any time, and is quiet for a while', async () => {
    rides = { ask: false, home: null };
    await wait(1, 5); await bus(1, 8);
    await p.answer(false, said[0]!.on);
    expect([said.at(-1), notice, pace]).toEqual([null, null, 'rough']);
    await bus(8, 15);
    expect([notice, pace]).toEqual([null, 'rough']);
  });

  it('looks six minutes at most at a car, then not again for twenty', async () => {
    live = false;
    await wait(1, 5);
    await car(40, 1.302);
    expect(notice).toBeNull();
    const at = paces.map((x) => Number(x.split(' ')[1]));
    expect(paces.map((x) => x.split(' ')[0]).slice(0, 3)).toEqual(['exact', 'rough', 'exact']);
    expect(at[1]! - at[0]!).toBeCloseTo(6, 0);
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(20);
  });

  it('gives up after two minutes without moving, and does not look at a walk', async () => {
    live = false;
    await wait(1, 5);
    await pass(3 * MIN, (s) => ({ lon: X + 0.005 + Math.min(s, 130) * 0.00008, lat: 1.302 }));
    expect(pace).toBe('exact');
    await wait(2, 3);
    expect(pace).toBe('rough');
    paces = [];
    await pass(20 * MIN, (s) => ({ lon: X + 0.01 + s * 0.000012, lat: 1.3 }));
    expect(paces).toEqual([]);
  });

  it('looks at nothing far from every stop, or without the choice for it', async () => {
    await wait(1, 3); await car(10, 1.35);
    paces = [];
    await car(20, 1.35);
    rides = null; next = t;
    await wait(1, 5); await bus(1, 8);
    expect([paces, notice, said]).toEqual([[], null, []]);
  });

  it('shares nothing and asks nothing while notices are off', async () => {
    rides = { ask: false, home: null }; notices = false;
    await wait(1, 5); await bus(1, 8);
    expect([said, notice, file, pace]).toEqual([[], null, null, 'rough']);
  });

  it('takes the question away when they got off without an answer, or after a pause', async () => {
    await wait(1, 5); await bus(1, 6);
    expect(notice).toBe('ask 14');
    const { on } = file!;
    await wait(6, 9);
    expect([notice, file]).toEqual([null, null]);
    await p.answer(true, on);
    expect(said).toEqual([]);
  });
  it('shares nothing with a yes during a pause', async () => {
    await wait(1, 5); await bus(1, 6);
    rides = null;
    await p.answer(true, file!.on);
    expect([said, notice, file]).toEqual([[], null, null]);
  });

  it('knows the question and the ride after the phone started the app anew', async () => {
    await wait(1, 5); await bus(1, 6);
    run();
    await p.answer(true, file!.on);
    expect(said).toEqual([]); // where are they?
    await bus(6, 8);
    expect(said.at(-1)).toMatchObject({ no: '14', done: false });
    const { on } = said.at(-1)!;
    run(); pace = 'rough';
    await bus(8, 11);
    expect(said.at(-1)).toMatchObject({ on, next: '22' });
    expect(pace).toBe('ride');
  });

  it('leaves it to Zia when that is opened', async () => {
    await wait(1, 5); await bus(1, 6);
    await p.opened();
    expect([notice, file, pace]).toEqual([null, null, 'rough']);
    expect(noticer.get()).toMatchObject({ way: { no: '14' } }); // the question is on the map now
  });
});
