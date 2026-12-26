import { describe, expect, it } from 'vitest';
import { ride, type BusOff } from '@zia/shared';
import { Bus } from '../src/bus/bus.ts';
import { codeOf } from '../src/bus/plans.ts';
import { way } from '../src/bus/ride.ts';
import { onRoad, type Timetable } from '../src/bus/timetable.ts';

const at = (h: number, m = 0) => Date.UTC(2026, 11, 25, h - 8, m); // a Friday in Malaysia
const JB = { lon: 103.76, lat: 1.46 };
const t: Timetable = {
  format: 1, zone: 'Asia/Kuala_Lumpur', until: 20271231, box: [103.75, 1.45, 103.77, 1.47],
  stops: [['1', 'Larkin', 10376000, 146000], ['2', 'Kotaraya', 10376000, 147000]], days: [[127, 20260101, 20271231, [], []]],
  lines: [{ no: 'P 101', to: 'Kotaraya', route: 'r', stops: [0, 1], runs: [[0, 10]], trips: [0, 0, 480], ids: [1] }],
};
function setup() {
  const w = { now: at(7, 55), down: false, version: '1', off: undefined as BusOff | undefined | null, asked: [] as string[], disk: {} as Record<string, string> };
  const ask = (path: string) => { w.asked.push(path); if (w.down) throw new Error('down'); };
  const make = () => new Bus({
    api: async <T>(p: string) => { ask(p); return { version: w.version, areas: [{ name: 'mybas-johor', file: 'mybas-johor.json', box: t.box, live: true, bytes: 1, ...(w.off && { off: w.off }) }, { name: 'far', file: 'far.json', box: [110, 1, 111, 2], live: true, bytes: 1 }] } as T; },
    bytes: async (p) => { ask(p); if (p.includes('/live/')) throw new Error('no feed'); return new TextEncoder().encode(JSON.stringify(t)); },
    load: async (n) => w.disk[n] ?? null, save: async (n, x) => { w.disk[n] = x; }, now: () => w.now, later: () => () => undefined,
  });
  const rest = () => new Promise((r) => setTimeout(r, 5));
  return { w, make, rest };
}
const code = codeOf('mybas-johor', '1');

describe('timetables on this phone', () => {
  it('fetches only the area looked at, and works without a connection after that', async () => {
    const { w, make, rest } = setup();
    const one = make();
    one.around(JB);
    await one.open('MY');
    expect(w.asked).toEqual(['/bus/MY/plan', '/bus/MY/plan/1/mybas-johor.json']);
    expect(one.get()).toMatchObject({ planned: true, nobody: false, stopsFailed: null });
    expect(one.get().stops.map((s) => s.name)).toEqual(['Larkin', 'Kotaraya']);

    w.down = true;
    w.now += 3 * 86_400_000;
    const two = make();
    two.around(JB);
    await two.open('MY');
    two.watch([code]);
    await rest();
    expect(two.get().failed).toBeNull();
    expect(two.get().times[code]!.lines).toMatchObject([{ no: 'P101', to: codeOf('mybas-johor', '2'), times: [{ at: w.now + 5 * 60_000, live: false }] }]);
  });
  it('says when nobody covers a place, and when an area can’t be reached', async () => {
    const { w, make, rest } = setup();
    const b = make();
    b.around({ lon: 105, lat: 4 });
    await b.open('MY');
    expect(b.get()).toMatchObject({ nobody: true, stopsFailed: null });
    w.down = true;
    b.around(JB);
    await rest();
    expect(b.get()).toMatchObject({ nobody: false, stopsFailed: 'down' });
    const n = w.asked.length;
    b.around({ ...JB }); // moving the map does not ask again and again
    await rest();
    expect(w.asked.length).toBe(n);
    w.down = false;
    await b.open('MY'); // "Try again" does
    expect(b.get()).toMatchObject({ stopsFailed: null });
    expect(b.get().stops).toHaveLength(2);
  });
  it('drops an area that an admin turned off, and has it back without fetching it again', async () => {
    const { w, make, rest } = setup();
    const b = make();
    b.around(JB); await b.open('MY');
    w.off = { place: 'Johor', why: 'timetable' };
    b.around({ ...JB }); await rest();
    expect(b.get().stops).toHaveLength(2); // the list is a few minutes old at most
    w.now += 6 * 60_000;
    b.around({ ...JB }); await rest();
    expect(b.get()).toMatchObject({ off: w.off, nobody: false, stops: [], routes: null });
    b.around({ lon: 105, lat: 4 }); await rest();
    expect(b.get()).toMatchObject({ off: null, nobody: true });
    w.off = null; w.now += 6 * 60_000;
    b.around(JB); await rest();
    expect(b.get()).toMatchObject({ off: null, nobody: false });
    expect(b.get().stops).toHaveLength(2);
    expect(w.asked.filter((p) => p.endsWith('.json'))).toHaveLength(1);
  });
  it('takes a new timetable, or keeps the old one', async () => {
    const { w, make } = setup();
    const one = make(); one.around(JB); await one.open('MY');
    w.version = '2'; w.now += 2 * 86_400_000;
    const two = make(); two.around(JB); await two.open('MY');
    expect(w.asked.at(-1)).toBe('/bus/MY/plan/2/mybas-johor.json');
  });
  it('gives rides codes that the family’s room takes', async () => {
    const { make } = setup();
    const b = make(); b.around(JB); await b.open('MY');
    const w = way(b.get().routes!, b.get().stops, { no: 'P101' }, code)!;
    expect(w.stops).toHaveLength(2);
    expect(ride.safeParse({ cc: 'MY', no: w.no, dir: w.dir, from: code, off: w.stops[1]!.code, on: 1, next: null, nextAt: null, left: 1, offAt: null, done: false }).success).toBe(true);
  });
});

describe('Hong Kong: stops in a file, times from a service', () => {
  const file = {
    format: 1, zone: 'Asia/Hong_Kong', until: 20991231, box: [114.1, 22.2, 114.2, 22.4], days: [],
    stops: [['KA+C1', 'Star Ferry', 11417000, 2230000, 'TS1'], ['KB', 'Park', 11417000, 2231000, ''], ['KC+C3', 'Mei Foo', 11417000, 2232000, ''], ['N1', 'Tai O', 11412000, 2230000, '']],
    lines: [['102', 'K102:O:1', [0, 1, 2]], ['102', 'C102:O', [0, 2]], ['102', 'K102:I:1', [2, 1, 0]], ['1', 'N1:7', [3, 0]]].map(([no, route, stops]) => ({ no, to: '', route, stops, runs: [], trips: [], ids: [] })),
  };
  const bus = (m: number, live = true) => ({ at: m, live, load: null, place: null });
  const open = async (answer: Record<string, unknown>) => {
    const asked: string[] = [];
    const b = new Bus({
      api: async <T>(p: string) => { asked.push(p); return (p.endsWith('/plan') ? { version: '1', areas: [{ name: 'hk', file: 'hk.json', box: file.box, live: false, times: true, bytes: 1 }] } : answer) as T; },
      bytes: async () => new TextEncoder().encode(JSON.stringify(file)), load: async () => null, save: async () => undefined, now: () => 0, later: () => () => undefined,
    });
    b.around({ lon: 114.17, lat: 22.3 });
    await b.open('HK');
    return { b, asked };
  };
  const [star, park, mei, tai] = ['KA', 'KB', 'KC', 'N1'].map((i) => codeOf('hk', i));
  it('asks every company at the stop, and puts a line they share together', async () => {
    const { b, asked } = await open({ KA: [{ no: '102', to: 'K102:O:1', times: [bus(1), bus(9)] }, { no: '102', to: 'K102:I:1', times: [bus(2)] }, { no: 'X1', to: 'KX1:O:1', times: [bus(3)] }], C1: [{ no: '102', to: 'C102:O', times: [bus(5, false), bus(12)] }] });
    expect(b.get()).toMatchObject({ planned: true, asks: true });
    expect(await b.timesOf('HK', [star!])).toEqual({ [star!]: [{ no: '102', to: mei, times: [bus(1), bus(5, false), bus(9)] }, { no: 'X1', to: '', times: [bus(3)] }] }); // the other way it ends here
    expect(asked.at(-1)).toBe('/bus/HK/times/KA,C1');
  });
  it('takes the longest way of a London line that calls at the stop', async () => {
    file.lines.push(...[['n8:inbound:1', [2, 1, 0]], ['n8:outbound:1', [0, 1, 2]], ['n8:outbound:2', [1, 3]]].map(([route, stops]) => ({ no: 'N8', to: '', route, stops, runs: [], trips: [], ids: [] })) as never[]);
    const { b } = await open({ KB: [{ no: 'N8', to: 'n8:outbound:', times: [bus(1)] }] });
    expect(await b.timesOf('HK', [park!])).toEqual({ [park!]: [{ no: 'N8', to: mei, times: [bus(1)] }] });
  });
  it('says where a bus goes that stops short of the end of its line', async () => {
    const { b } = await open({ KB: [{ no: '102', to: 'K102:O:1', says: 'Harbour', times: [bus(1)] }, { no: '102', to: 'K102:O:1', says: 'Mei Foo', times: [bus(2)] }] });
    expect(await b.timesOf('HK', [park!])).toEqual({ [park!]: [{ no: '102', to: mei, says: 'Harbour', times: [bus(1)] }, { no: '102', to: mei, says: 'Mei Foo', times: [bus(2)] }] });
  });
  it('takes the number of a minibus from the file, and keeps it apart from the bus with that number', async () => {
    file.lines.push({ no: 'GMB-102', to: '', route: 'G2000410:1', stops: [1, 2], runs: [], trips: [], ids: [] });
    const { b } = await open({ KB: [{ no: '102', to: 'K102:O:1', times: [bus(1)] }, { no: '', to: 'G2000410:1', times: [bus(2)] }, { no: '', to: 'G9:1', times: [bus(3)] }] });
    expect(await b.timesOf('HK', [park!])).toEqual({ [park!]: [{ no: '102', to: mei, times: [bus(1)] }, { no: 'GMB-102', to: mei, times: [bus(2)] }] });
  });
  it('finds the way of a line that does not name it, and says when nobody answers', async () => {
    const { b } = await open({ N1: [{ no: '1', to: 'N1:', times: [bus(1)] }] });
    expect(await b.timesOf('HK', [tai!, mei!])).toEqual({ [tai!]: [{ no: '1', to: star, times: [bus(1)] }] });
    b.watch([tai!, mei!]);
    await new Promise((r) => setTimeout(r, 5));
    expect(b.get().failed).toMatch(/not answering/);
    expect(Object.keys(b.get().times)).toEqual([tai]);
  });
});

it('lays the way along the road', () => {
  const s = (lon: number, lat: number) => ({ code: '1', name: '', road: '', lon, lat });
  const corner = [{ lon: 0, lat: 0 }, { lon: 0.01, lat: 0 }, { lon: 0.01, lat: 0.01 }];
  const r = onRoad(corner, [s(0.005, 0.0001), s(0.0101, 0.005)])!;
  expect(r.at).toEqual([0, 2]);
  expect(r.points[1]).toEqual({ lon: 0.01, lat: 0 });
  expect(onRoad(corner, [s(0.05, 0.05)])).toBeNull();
  const back = [{ lon: 0, lat: 0 }, { lon: 0.02, lat: 0 }, { lon: 0, lat: 0 }]; // there and back on one road
  expect(onRoad(back, [s(0.005, 0), s(0.019, 0), s(0.005, 0)])!.at).toEqual([0, 1, 3]);
});
