import { describe, expect, it } from 'vitest';
import type { BusRoute, BusStop, BusTimes, LonLat } from '@zia/shared';
import { busLeft, choices, departs, join, running, toAsk } from '../src/roads/bybus.ts';
import { Trip, type Fix } from '../src/roads/trip.ts';
import { nextStep, point, type Way } from '../src/roads/way.ts';

// A road to the east with a stop every 556 m, A to H; people live 222 m north of it
const stop = (code: string, i: number): BusStop => ({ code, name: `Stop ${code}`, road: '', lon: 103.8 + i * 0.005, lat: 1.3 });
const stops = [...'ABCDEFGH'].map(stop);
const all = stops.map((s) => s.code);
const routes: BusRoute[] = [
  { no: '14', dir: 1, stops: all }, { no: '14', dir: 2, stops: [...all].reverse() },
  { no: '8', dir: 1, stops: all.slice(0, 4) }, { no: '65', dir: 1, stops: ['A', 'D', 'F', 'H'] },
];
const from = { lon: 103.8051, lat: 1.302 }; // at B
const to = { lon: 103.8251, lat: 1.302 }; // at F
const line = (no: string, end: string, ...at: number[]) => ({ no, to: end, times: at.map((t) => ({ at: t, live: true, load: null, place: null })) });
const MIN = 60_000;

describe('choosing a bus', () => {
  const found = choices(routes, stops, from, to);
  it('takes lines that go there, in their direction, with the best pair of stops', () => {
    expect(found.map((c) => [c.route.no, c.route.dir, c.stops[0]!.code, c.stops.at(-1)!.code])).toEqual([['14', 1, 'B', 'F'], ['65', 1, 'A', 'F']]);
    expect(choices(routes, stops, from, { lon: 104, lat: 1.3 })).toEqual([]);
    expect(choices(routes, stops, from, { ...from, lon: from.lon + 0.001 })).toEqual([]); // no bus for a few steps
  });
  it('asks for the times where people get on, never where they get off', () => expect(toAsk(found)).toEqual(['B', 'A']));
  it('takes the one that is there first, and only buses that can be reached', () => {
    const times = (b14: number[], a65: number[]): BusTimes => ({ B: [line('14', 'H', ...b14)], A: [line('65', 'H', ...a65)] });
    const first = (t: BusTimes) => running(found, t, 0).map((c) => [c.route.no, c.leaves / MIN]);
    expect(first(times([MIN, 10 * MIN], [30 * MIN]))).toEqual([['14', 10], ['65', 30]]);
    expect(first(times([40 * MIN], [12 * MIN]))[0]).toEqual(['65', 12]);
    expect(first({ B: [], A: [] })).toEqual([]);
  });
  it('tells the two directions of a line at one stop apart', () => {
    const two = [line('14', 'A', 1), line('14', 'H', 2)];
    expect([departs(two, { no: '14', end: 'H' }, 0), departs(two, { no: '14', end: 'X' }, 0), departs(undefined, { no: '14', end: 'H' }, 0)]).toEqual([2, null, null]);
  });
});

const foot = (a: LonLat, b: LonLat): Way => ({ mode: 'walk', points: [a, b], at: [0, 222], metres: 222, seconds: 160, steps: [{ turn: 'ahead', text: 'Start walking', at: 0, seconds: 160 }, { turn: 'end', text: 'You arrive', at: 222, seconds: 0 }] });
const best = running(choices(routes, stops, from, to), { B: [line('14', 'H', 5 * MIN)] }, 0)[0]!;
const w = join('SG', best, foot(from, stops[1]!), foot(stops[5]!, to), from, to);
const [on, off] = [w.bus!.at[0]!, w.bus!.at.at(-1)!];

describe('the whole way', () => {
  it('is one line with the bus in its middle', () => {
    expect(w.steps.map((s) => s.text)).toEqual(['Start walking', 'Get on bus 14 at Stop B', 'Get off at Stop F', 'You arrive']);
    expect([w.points.length, Math.round(on), w.bus!.at.length]).toEqual([9, 223, 5]);
    expect(w.metres).toBeGreaterThan(off + 200);
  });
  it('counts the wait until the bus goes', () => {
    const bus = w.steps[1]!.seconds;
    const ask = (along: number, leg: number, now: number, ...at: number[]) => busLeft(w, along, leg, at.length ? [line('14', 'H', ...at)] : undefined, now);
    expect(ask(0, 0, 0)).toEqual({ seconds: 300 + bus + 160, leaves: 5 * MIN }); // as known at first
    expect(ask(0, 0, 0, MIN, 9 * MIN).leaves).toBe(9 * MIN); // too soon to be reached
    expect(ask((on + off) / 2, 1, 0).seconds).toBeCloseTo(bus / 2 + 160, 0);
  });
});

describe('on the way by bus', () => {
  async function setup() {
    const s = { now: 0, said: [] as string[], tell: (_: Fix) => {}, asked: 0 };
    const trip = new Trip({
      route: async (m) => { s.asked++; return m === 'bus' ? w : null; }, watch: async (f) => { s.tell = f; return () => {}; },
      say: (t) => void (t && s.said.push(t)), awake: () => {}, now: () => s.now,
    });
    const go = (p: LonLat, speed: number) => { s.now += 5_000; s.tell({ ...p, acc: 8, speed }); };
    await trip.open({ ...to, name: 'Lena' }, { ...from, acc: 5, speed: 0 });
    await new Promise((r) => setTimeout(r));
    trip.start();
    return { s, trip, go };
  }
  it('waits at the stop, rides, says it one stop before, and walks on', async () => {
    const { s, trip, go } = await setup();
    expect(trip.get().mode).toBe('bus');
    const next = () => w.steps[nextStep(w, trip.get().along)]!.turn;
    for (let m = 0; m <= on; m += 10) go(point(w, m), 1.3);
    for (const m of [2, 40, 70, 90, 10, 0]) go(point(w, on + m), 1); // up and down along the road while waiting
    expect([trip.get().leg, next()]).toEqual([0, 'on']);
    go(point(w, on + 100), 9);
    expect([trip.get().leg, next()]).toEqual([1, 'off']);
    const last = w.bus!.at.at(-2)!;
    for (let m = on + 150; m < last; m += 50) go(point(w, m), 9);
    expect(s.said).toEqual(['Start walking', 'Get on bus 14 at Stop B']);
    go(point(w, last + 60), 9);
    expect(s.said.at(-1)).toBe('Get off at the next stop, Stop F');
    for (let m = last + 100; m <= off; m += 50) go(point(w, m), 9);
    go(point(w, off), 0);
    expect(trip.get().leg).toBe(2);
    for (let m = off; m < w.metres; m += 10) go(point(w, m), 1.3);
    expect(trip.get().there).not.toBeNull();
    expect(s.said.slice(3)).toEqual(['You arrive', 'You’re there']);
    expect(s.asked).toBe(3); // no new way was looked for
  });
  it('finds a new way for someone carried past their stop', async () => {
    const { s, trip, go } = await setup();
    for (let m = 0; m <= on; m += 10) go(point(w, m), 1.3);
    for (let m = on + 100; m <= off; m += 50) go(point(w, m), 9);
    for (let i = 1; i < 5; i++) go({ lon: stops[5]!.lon + i * 0.001, lat: 1.3 }, 9);
    expect([s.asked, s.said.includes('Finding a new way'), trip.get().going]).toEqual([4, true, true]);
  });
});
