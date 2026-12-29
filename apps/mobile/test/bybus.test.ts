import { describe, expect, it } from 'vitest';
import type { BusRoute, BusStop, BusTimes, LonLat } from '@zia/shared';
import { trainsAt } from '@zia/shared';
import { choices, departs } from '../src/roads/bybus.ts';
import { build, search, shut, type Trains } from '../src/roads/net.ts';
import { best, ideas, join, notice, timed, timeLeft, toAsk, usual, type Idea } from '../src/roads/rides.ts';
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

const NOON = new Date(2026, 11, 28, 12); // a Monday
const rest = async () => {};
const some = await ideas(build(stops, routes, null), from, to, NOON, rest);

describe('choosing a bus', () => {
  const found = choices(routes, stops, from, to);
  it('takes lines that go there, in their direction, with the best pair of stops', () => {
    expect(found.map((c) => [c.route.no, c.route.dir, c.stops[0]!.code, c.stops.at(-1)!.code])).toEqual([['14', 1, 'B', 'F'], ['65', 1, 'A', 'F']]);
    expect(choices(routes, stops, from, { lon: 104, lat: 1.3 })).toEqual([]);
    expect(choices(routes, stops, from, { ...from, lon: from.lon + 0.001 })).toEqual([]); // no bus for a few steps
  });
  it('asks for the times where people get on, never where they get off', () => expect(toAsk(some)).toEqual(['B', 'A']));
  it('takes the one that is there first, and only buses that can be reached', () => {
    const times = (b14: number[], a65: number[]): BusTimes => ({ B: [line('14', 'H', ...b14)], A: [line('65', 'H', ...a65)] });
    const first = (t: BusTimes) => some.flatMap((x) => timed(x, 0, t) ?? []).sort((a, b) => a.there - b.there).map(({ hops: [h] }) => [h!.line.no, h!.leaves! / MIN]);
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
const w = join('SG', timed(some.find((x) => x.hops[0]!.line.no === '14')!, 0, { B: [line('14', 'H', 5 * MIN)] })!, [foot(from, stops[1]!), foot(stops[5]!, to)], from, to);
const [on, off] = [w.rides![0]!.at[0]!, w.rides![0]!.at.at(-1)!];

describe('the whole way', () => {
  it('is one line with the bus in its middle', () => {
    expect(w.steps.map((s) => s.text)).toEqual(['Start walking', 'Get on bus 14 at Stop B', 'Get off at Stop F', 'You arrive']);
    expect([w.points.length, Math.round(on), w.rides![0]!.at.length]).toEqual([9, 223, 5]);
    expect(w.metres).toBeGreaterThan(off + 200);
  });
  it('is drawn on the pavement, as far as it is known', () => {
    const aside = (p: LonLat) => ({ ...p, lat: p.lat + 0.0001 });
    const walk = foot(stops[5]!, to);
    const way = join('SG', timed(some.find((x) => x.hops[0]!.line.no === '14')!, 0, { B: [line('14', 'H', 5 * MIN)] })!, [foot(from, stops[1]!), { ...walk, line: { points: walk.points.map(aside), at: walk.at } }], from, to);
    expect(way.line!.points).toEqual([...w.points.slice(0, -2), ...walk.points.map(aside)]);
    way.line!.at.forEach((m, i) => expect(m).toBeCloseTo(w.at[i]!, -1));
  });
  it('counts the wait until the bus goes', () => {
    const bus = w.steps[1]!.seconds;
    const ask = (along: number, leg: number, now: number, ...at: number[]) => timeLeft(w, along, leg, at.length ? [line('14', 'H', ...at)] : undefined, now);
    expect(ask(0, 0, 0)).toEqual({ seconds: 300 + bus + 160, leaves: 5 * MIN, starts: new Map([[w.rides![0], 5 * MIN]]) }); // as known at first
    expect(ask(0, 0, 0, MIN, 9 * MIN).leaves).toBe(9 * MIN); // too soon to be reached
    expect(ask((on + off) / 2, 1, 0).seconds).toBeCloseTo(bus / 2 + 160, 0);
  });
});

describe('on the way by bus', () => {
  async function setup() {
    const s = { now: 0, said: [] as string[], tell: (_: Fix) => {}, asked: 0 };
    const trip = new Trip({
      route: async () => { s.asked++; return null; }, rides: async () => { s.asked++; return { ways: [w] }; }, later: () => () => {}, watch: async (f) => { s.tell = f; return () => {}; },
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
    const next = () => w.steps[nextStep(w, trip.get().along, trip.get().leg)]!.turn;
    for (let m = 0; m <= on; m += 10) go(point(w, m), 1.3);
    for (const m of [2, 40, 70, 90, 10, 0]) go(point(w, on + m), 1); // up and down along the road while waiting
    expect([trip.get().leg, next()]).toEqual([0, 'on']);
    go(point(w, on + 100), 9);
    expect([trip.get().leg, next()]).toEqual([1, 'off']);
    const last = w.rides![0]!.at.at(-2)!;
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

// Two train lines that cross in the middle: north to south in stations N, M, S and west to east in W, M, E, some 4 km each way
const at5 = (x: number, y: number): [number, number] => [10380000 + x * 1000, 130000 + y * 1000];
const station = (name: string, x: number, y: number): Trains['stations'][0] => [name, ...at5(x, y), [['A', at5(x, y)[0] + 100, at5(x, y)[1]], ['B', at5(x, y)[0] - 100, at5(x, y)[1]]]];
const trains: Trains = {
  format: 1, stations: [station('N', 0, 4), station('M', 0, 0), station('S', 0, -4), station('W', -4, 0), station('E', 4, 0)],
  lines: [[0, 1, 2], [2, 1, 0], [3, 1, 4], [4, 1, 3]].map((its, i) => ({ id: i < 2 ? 'NSL' : 'EWL', no: i < 2 ? 'NS' : 'EW', name: i < 2 ? 'North South Line' : 'East West Line', colour: '#123456', stops: its, secs: [0, 300, 600] })),
};
const spot = (x: number, y: number): LonLat => ({ lon: at5(x, y)[0] / 1e5, lat: at5(x, y)[1] / 1e5 });
const feeder: BusStop[] = [{ ...spot(4.15, 0), code: 'f1', name: 'Station E', road: '' }, { ...spot(6, 0), code: 'f2', name: 'Middle', road: '' }, { ...spot(8, 0), code: 'f3', name: 'Far end', road: '' }];
const both = build(feeder, [{ no: '9', dir: 1, stops: ['f1', 'f2', 'f3'] }], trains);
const lines = (x: Idea) => x.hops.map((h) => `${h.line.no} ${h.stops[0]!.name}-${h.stops.at(-1)!.name}`);

describe('with changes', () => {
  it('changes trains, and goes on by bus', async () => {
    const [first] = await ideas(both, spot(0.3, 4), spot(8.1, 0), NOON, rest);
    expect(lines(first!)).toEqual(['NS N-M', 'EW M-E', '9 Station E-Far end']);
    expect(first!.feet[1]).toBe(0); // inside the station
    expect(first!.feet[2]).toBeGreaterThan(10);
    expect(toAsk([first!])).toEqual([]); // the bus after the trains is not asked for: that would tell where they go
  });
  it('knows when nothing runs', async () => {
    const night = new Date(2026, 11, 28, 2);
    expect(await ideas(both, spot(0.3, 4), spot(4, 0.2), night, rest)).toEqual([]);
    const bus = { route: { no: '9', dir: 1, stops: [], every: [6, 12, 8, 20], hours: [[330, 30], null, [420, 1380]] as [number, number][] } };
    expect([usual(bus, NOON), usual(bus, new Date(2026, 11, 28, 8)), usual(bus, new Date(2026, 11, 28, 0, 20)), usual(bus, new Date(2026, 11, 26, 12)), usual(bus, night)]).toEqual([360, 180, 600, null, null]);
    const owl = { route: { no: 'N213', dir: 1, stops: [] } }; // nobody gave its hours
    expect([usual(owl, NOON), usual(owl, night)]).toEqual([null, 480]);
  });
  it('changes four times only where no way has fewer', async () => {
    const chain: Trains = { format: 1, stations: [0, 4, 8, 12, 16, 20].map((x) => station(`C${x}`, x, 0)), lines: [0, 1, 2, 3, 4].map((i) => ({ id: `L${i}`, no: `L${i}`, name: '', colour: '#123456', stops: [i, i + 1], secs: [0, 200] })) };
    expect((await ideas(build([], [], chain), spot(0.3, 0), spot(20.2, 0), NOON, rest)).map((x) => x.hops.length)).toEqual([5]);
    expect((await ideas(build([], [], chain), spot(0.3, 0), spot(12.2, 0), NOON, rest)).map((x) => x.hops.length)).toEqual([3]);
  });
  it('waits for a train as long as is usual on its line, and not before the first', () => {
    const slow = { train: { every: [8, 14] as [number, number], from: 360 } };
    expect([usual(slow, NOON), usual(slow, new Date(2026, 11, 28, 8)), usual(slow, new Date(2026, 11, 28, 5, 45)), usual({ train: {} }, new Date(2026, 11, 28, 5, 45))]).toEqual([420, 240, null, 180]);
  });
  it('knows where trains are, and what people call them there', () => {
    expect([trainsAt('HK', { lon: 114.17, lat: 22.3 }), trainsAt('MY', { lon: 101.7, lat: 3.15 }), trainsAt('MY', { lon: 103.76, lat: 1.46 }), trainsAt('GB', { lon: 0, lat: 51 }), trainsAt('SG', null)]).toEqual(['MTR', 'Train', null, null, null]);
  });
  it('leaves out the part of a line where no trains run, and says so', async () => {
    const coded: Trains = { ...trains, stations: trains.stations.map((s) => [s[0], s[1], s[2], s[3], [`X${s[0]}`]]) };
    const { trains: open, gone } = shut(coded, [{ line: 'NSL', stations: ['XM', 'XS'] }, { line: 'EWL', stations: ['XM'] }]); // one station alone closes nothing
    expect(open.lines.map((l) => [l.no, l.stops, l.secs])).toEqual([['NS', [0, 1], [0, 300]], ['NS', [1, 0], [0, 300]], ['EW', [3, 1, 4], [0, 300, 600]], ['EW', [4, 1, 3], [0, 300, 600]]]);
    expect(gone).toEqual([{ name: 'North South Line', from: 'M', to: 'S' }]);
    const net = build([], [], open);
    expect(await ideas(net, spot(0.3, 4), spot(0.3, -4), NOON, rest)).toEqual([]);
    expect((await ideas(net, spot(0.3, 4), spot(4, 0.2), NOON, rest)).length).toBeGreaterThan(0);
    const alert = { at: null, says: 'Track fault.', parts: [] };
    expect(notice(alert, gone)).toEqual({ title: 'North South Line is disrupted', text: 'No trains from M to S, says LTA. Zia left it out.' });
    expect([notice(alert, [])!.text, notice(null, []), notice(undefined, [])]).toEqual(['Track fault, says LTA.', null, undefined]);
  });
  it('drops a way whose later bus does not run by the timetable', async () => {
    const [x] = await ideas(both, spot(0.3, 4), spot(8.1, 0), NOON, rest);
    expect(timed(x!, 0, {}, () => null)).toBeNull();
    expect(timed(x!, 0, {}, (_, ready) => ready + 20 * MIN)!.there).toBeGreaterThan(timed(x!, 0, {})!.there);
  });
  it('takes the times of trains where someone says them', async () => {
    const [x] = await ideas(both, spot(0.3, 4), spot(4, 0.3), NOON, rest), plain = timed(x!, 0)!;
    const y = timed(x!, 0, {}, undefined, (h, ready, i) => (i ? { leaves: null, wait: 60, by: 'by timetable' } : { leaves: ready + 10 * MIN, ride: h.secs.at(-1)! * 2, by: 'live' }))!;
    expect(y.hops.map((h) => [h.by, h.wait, h.secs.at(-1)! / x!.hops[0]!.secs.at(-1)!])).toEqual([['live', plain.hops[0]!.wait, 2], ['by timetable', 180, 1]]);
    expect(y.hops[0]!.leaves).toBeCloseTo(x!.feet[0]! * 1000 + 12 * MIN, -1);
    expect(timed(x!, 0, {}, undefined, () => null)).toBeNull();
    const w = join('HK', y, [null, null, null], spot(0.3, 4), spot(4, 0.3)), late = y.hops[0]!.leaves! + 5 * MIN;
    expect(w.rides!.map((r) => r.train!.by)).toEqual(['live', 'by timetable']);
    expect(timeLeft(w, w.rides![0]!.at[0]!, 0, undefined, late).starts.get(w.rides![0]!)).toBe(late + w.rides![0]!.wait * 1000); // gone: the next one
  });
  it('shows another way only when it saves a change or a walk', () => {
    const way = (min: number, rides: number, walk: number) => ({ there: min * MIN, hops: Array(rides).fill(null), feet: [walk * 60] });
    const shown = best([way(40, 3, 5), way(42, 3, 6), way(45, 2, 9), way(48, 3, 1), way(90, 1, 1)] as never, 0);
    expect(shown.map((x) => x.there / MIN)).toEqual([40, 45, 48]);
  });
  it('leaves a line out when asked', () => {
    const legs = (no?: string) => search(both, spot(0.3, 4), spot(4, 0.2), () => 100, new Set(both.lines.filter((l) => l.no === no)));
    expect(legs().at(-1)!.length).toBe(2);
    expect(legs('EW')).toEqual([]);
  });
});

describe('on the way by train', async () => {
  const [a, b] = [spot(0.3, 4), spot(4, 0.3)];
  const x = timed((await ideas(both, a, b, NOON, rest))[0]!, 0)!;
  const way = join('SG', x, [foot(a, spot(0.1, 4)), null, foot(spot(4.1, 0), b)], a, b);
  async function ride() {
    const s = { now: 0, said: [] as string[], tell: (_: Fix) => {}, tick: () => {} };
    const trip = new Trip({
      route: async () => null, rides: async () => ({ ways: [way] }), watch: async (f) => { s.tell = f; return () => {}; }, say: (t) => void (t && s.said.push(t)), awake: () => {}, now: () => s.now,
      later: (_, f) => { s.tick = f; return () => { s.tick = () => {}; }; },
    });
    const wait = (seconds: number) => { for (let i = 0; i < seconds; i += 5) { s.now += 5_000; s.tick(); } };
    const go = (p: LonLat, speed = 1.3) => { s.now += 5_000; s.tell({ ...p, acc: 8, speed }); };
    await trip.open({ ...b, name: 'Lena' }, { ...a, acc: 5, speed: 0 });
    await new Promise((r) => setTimeout(r));
    trip.start();
    for (let m = 0; m < way.rides![0]!.at[0]!; m += 10) go(point(way, m));
    return { s, trip, wait, go };
  }
  it('is one way, with the exits', () => {
    expect(way.steps.map((s) => s.text)).toEqual(['Start walking', 'Take the North South Line to M', 'Get off at M', 'Take the East West Line to E', 'Get off at E', 'You arrive']);
    expect(way.rides!.map((r) => [r.change, r.train!.exits])).toEqual([[false, ['A', '']], [true, ['', 'A']]]);
    expect(timeLeft(way, 0, 0, undefined, 0).seconds).toBeCloseTo(160 + 300 + 300 + 300 + 300 + 60 + 160, -1); // walk, wait with the way in, ride, change, ride, out, walk
  });
  it('goes by the time where there is no position, and changes', async () => {
    const { s, trip, wait } = await ride();
    expect(s.said.at(-1)).toBe('Take the North South Line to M. The first stop is M');
    wait(200);
    expect(trip.get().leg).toBe(0);
    wait(120);
    expect(trip.get().leg).toBe(1);
    expect(s.said.at(-1)).toBe('Get off at the next stop, M');
    wait(150);
    expect(trip.get().along).toBeGreaterThan(way.rides![0]!.at[0]! + 1000);
    wait(210);
    expect([trip.get().leg, s.said.at(-1)]).toEqual([2, 'Take the East West Line to E. The first stop is E']);
  });
  it('believes what they say', async () => {
    const { trip, wait, go } = await ride();
    wait(320);
    trip.waiting();
    wait(600);
    expect(trip.get().leg).toBe(0); // until they say so
    trip.aboard(); trip.off();
    expect([trip.get().leg, trip.get().along]).toEqual([2, way.rides![0]!.at.at(-1)]);
    trip.aboard(); trip.off();
    for (let m = way.rides![1]!.at.at(-1)!; m <= way.metres; m += 10) go(point(way, m));
    expect(trip.get().there).not.toBeNull();
  });
  it('sees them out in the street before the time is over', async () => {
    const { trip, go } = await ride();
    trip.aboard(); trip.off(); trip.aboard();
    for (let i = 0; i < 3; i++) go(point(way, way.metres - 150 + i * 5));
    expect(trip.get().leg).toBe(4);
  });
});
