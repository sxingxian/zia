import { describe, expect, it } from 'vitest';
import type { BusLine, BusOff, BusStop } from '@zia/shared';
import { Bus, withRoads } from '../src/bus/bus';
import { atStop, find, fresh, minutes, nearest, nearing, note, rowOf, sorted, towards, when } from '../src/bus/say';
import { byBus, clock } from '../src/family/say';

const stop = (code: string, lon: number, lat: number, name = `Stop ${code}`, road = 'Main Rd'): BusStop => ({ code, name, road, lon, lat });
const NOW = 1_800_000_000_000;
const min = 60_000;
const line = (no: string, ...at: number[]): BusLine => ({ no, to: '1', times: at.map((m) => ({ at: NOW + m * min, live: true, load: 'seats', place: null })) });

describe('what the bus screens say', () => {
  it('finds the nearest stops, and none too far away', () => {
    const all = [stop('far', 104, 1.3), stop('b', 103.802, 1.3), stop('a', 103.8, 1.3005), stop('c', 103.8, 1.3095)];
    expect(nearest(all, { lon: 103.8, lat: 1.3 }, 3).map((s) => s.stop.code)).toEqual(['a', 'b']);
    // far north a degree of longitude is short
    expect(nearest([stop('n', 25.015, 65)], { lon: 25, lat: 65 }, 3)).toHaveLength(1);
  });
  it('counts minutes down and drops buses that have left', () => {
    const l = line('14', -2, 0.2, 5.9, 12);
    expect(when(l, NOW)).toEqual({ first: 'Now', then: 'then 5, 12' });
    expect(when(line('14', 2), NOW)).toEqual({ first: '2 min', then: '' });
    expect(minutes(l.times[0]!, NOW)).toBe(0);
    expect(sorted([line('65', 3), line('NR1', 3), line('14A', 1), line('14', 9), line('7', -5)], NOW).map((x) => x.no)).toEqual(['14', '14A', '65', 'NR1']);
  });
  it('is plain about times that are only the timetable', () => {
    const l = line('14', 3);
    expect(note(l, NOW)).toBe('Seats free');
    l.times[0]!.live = false;
    expect(note(l, NOW)).toBe('Timetable only');
    expect(note(line('14', -5), NOW)).toBe('');
  });
  it('calls a minibus a minibus', () => {
    const l = line('GMB-44', 3);
    expect([byBus('44'), byBus('GMB-44'), note(l, NOW)]).toEqual(['bus 44', 'minibus 44', 'Minibus, seats free']);
    l.times[0]!.load = null;
    expect(note(l, NOW)).toBe('Minibus');
    expect(sorted([line('65', 3), l, line('44', 3), line('GMB-9', 1)], NOW).map((x) => x.no)).toEqual(['GMB-9', '44', 'GMB-44', '65']);
    expect(['Ho Pong Street, outside Block 2', 'Kwai Shing Circuit near Lift', 'Star Ferry Bus Terminus', 'Outside Road'].map(towards)).toEqual(['Ho Pong Street', 'Kwai Shing Circuit', 'Star Ferry', 'Outside Road']);
  });
  it('says how old the times are', () => {
    expect([fresh(NOW, NOW + 3_000), fresh(NOW, NOW + 40_000), fresh(NOW, NOW + 130_000)]).toEqual(['Updated now', 'Updated 40 sec ago', 'Updated 2 min ago']);
  });
  it('searches name, road and number', () => {
    const all = [stop('01012', 0, 0, 'Hotel Grand Pacific', 'Victoria St'), stop('17009', 0, 0, 'Clementi Int', 'Clementi Ave 3')];
    expect(find(all, 'vic gra').map((s) => s.code)).toEqual(['01012']);
    expect(find(all, '170').map((s) => s.code)).toEqual(['17009']);
    expect(find(all, 'ementi')).toEqual([]);
    expect(find(all, '  ')).toEqual([]);
  });
});

describe('the next few buses on the map', () => {
  const seen = (no: string, ...at: [number, number][]): BusLine => ({ no, to: '1', times: at.map(([m, lon]) => ({ at: NOW + m * min, live: true, load: null, place: { lon, lat: 1.3 } })) });
  it('shows the soonest few, or those of the chosen line', () => {
    const all = [seen('14', [2, 1], [9, 2], [20, 3]), seen('65', [1, 4], [5, 5], [30, 6])];
    expect(nearing(all, NOW, null).map((x) => [x.no, x.place.lon])).toEqual([['65', 4], ['14', 1], ['65', 5], ['14', 2]]);
    expect(nearing(all, NOW, rowOf(all[0]!)).map((x) => x.place.lon)).toEqual([1, 2, 3]);
  });
  it('never shows a bus that nobody sees, or one that has left', () => {
    const l = seen('14', [-2, 1], [3, 2], [9, 3], [12, 4]);
    l.times[1]!.live = false;
    l.times[2]!.place = null;
    expect(nearing([l], NOW, null).map((x) => x.place.lon)).toEqual([4]);
  });
  it('keeps a bus the same bus when the one before it has left', () => {
    const first = nearing([seen('14', [0, 1], [9, 2], [20, 3])], NOW, null);
    expect(new Set(first.map((x) => x.id)).size).toBe(3);
    const then = nearing([seen('14', [8.5, 2.1], [21, 3.1], [30, 4])], NOW, null, first);
    expect(then.slice(0, 2).map((x) => x.id)).toEqual([first[1]!.id, first[2]!.id]);
    expect(first.map((x) => x.id)).not.toContain(then[2]!.id);
  });
  it('tells the times at the stop where nobody says where the buses are', () => {
    expect(atStop([line('14', 3, 9), line('GMB-65', 0.5)], NOW, null, false)).toEqual({ title: '65: Now', note: '14: 3 min, 14: 9 min' });
    const plan = line('14', 3);
    plan.times[0]!.live = false;
    expect(atStop([plan], NOW, null, true)).toEqual({ title: `14: ${clock(NOW + 3 * min)}`, note: '' });
    expect(atStop([], NOW, null, false)).toBeUndefined();
  });
});

function setup() {
  const pages = [[stop('00001', 0, 0)], [stop('00002', 0, 0)], []];
  const w = { asked: [] as string[], disk: {} as Record<string, string>, now: NOW, down: false, off: null as BusOff | null, timers: [] as { f: () => void; off: boolean }[] };
  const make = () => new Bus({
    bytes: async () => new Uint8Array(),
    api: async <T>(path: string) => {
      if (w.down) { w.asked.push(path); throw new Error('down'); }
      if (path.endsWith('/off')) return { off: w.off } as T;
      w.asked.push(path);
      const [, , , what, which = ''] = path.split('/');
      return (what === 'stops' ? pages[Number(which)] : Object.fromEntries(which.split(',').map((k) => [k, [line('14', 3)]]))) as T;
    },
    load: async (n) => w.disk[n] ?? null, save: async (n, t) => { w.disk[n] = t; }, now: () => w.now,
    later: (_, f) => { const t = { f, off: false }; w.timers.push(t); return () => { t.off = true; }; },
  });
  const rest = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  const tick = async () => { const now = w.timers.splice(0).filter((t) => !t.off); now.forEach((t) => t.f()); await rest(); return now.length; };
  return { w, make, rest, tick };
}

describe('buses on this phone', () => {
  it('puts routes together that were cut between two pages, and keeps them', async () => {
    const pages = [[{ no: '14', dir: 1, stops: ['1', '2'] }], [{ no: '14', dir: 1, stops: ['3'] }, { no: '14', dir: 2, stops: ['3'] }], []];
    const disk: Record<string, string> = {};
    let asked = 0;
    const make = () => new Bus({ bytes: async () => new Uint8Array(), api: async (p) => (p.includes('/stops/') || p.endsWith('/off') ? [] : (asked++, structuredClone(pages[Number(p.split('/').at(-1))]))) as never, load: async (n) => disk[n] ?? null, save: async (n, t) => { disk[n] = t; }, now: () => NOW, later: () => () => undefined });
    const a = make(); await a.open('SG'); await Promise.all([a.route(), a.route()]);
    expect(a.get().routes).toEqual([{ no: '14', dir: 1, stops: ['1', '2', '3'] }, { no: '14', dir: 2, stops: ['3'] }]);
    const b = make(); await b.open('SG'); await b.route();
    expect([b.get().routes?.length, asked]).toEqual([2, 4]); // the pages, and the roads
  });
  it('gives each direction the road that begins and ends at its stops', () => {
    const stop = (code: string, lon: number, lat: number) => ({ code, name: code, road: '', lon, lat });
    const all = [stop('1', -120.2, 38.5), stop('2', -126.453, 43.252), stop('3', 0, 0)];
    const there = '_p~iF~ps|U_ulLnnqC_mqNvxq`@', back = '_t~fGfzxbW~lqNwxq`@~tlLonqC'; // the example of the format, and the other way round
    const routes = [{ no: '14', dir: 1, stops: ['1', '2'] }, { no: '14', dir: 2, stops: ['2', '1'] }, { no: '14', dir: 3, stops: ['1', '3'] }, { no: '65', dir: 1, stops: ['1', '2'] }];
    withRoads(routes, all, { '14': [there, back] });
    expect(routes.map((r) => (r as { road?: string }).road)).toEqual([there, back, undefined, undefined]);
  });
  it('shows nothing of a country that an admin turned off, until it is on again', async () => {
    const { w, make, rest, tick } = setup();
    const b = make();
    await b.open('SG'); await rest();
    b.save('00001'); b.watch(['00001']); await rest();
    w.off = { place: 'Singapore', why: 'service' };
    w.now += 6 * min;
    await tick();
    expect(b.get()).toMatchObject({ off: w.off, stops: [], routes: null, saved: ['00001'] });
    await b.open('SG'); await b.route(); // moving the map brings nothing back
    expect(b.get()).toMatchObject({ stops: [], routes: null });
    w.off = null;
    w.now += 6 * min;
    b.around({ lon: 0, lat: 0 }); await rest();
    expect(b.get().off).toBeNull();
    expect(b.get().stops).toHaveLength(2);
  });
  it('fetches all stops once a week, and works without a connection after that', async () => {
    const { w, make } = setup();
    const a = make();
    await a.open('SG');
    expect(a.get().stops.map((s) => s.code)).toEqual(['00001', '00002']);
    expect(w.asked).toHaveLength(3);
    const b = make();
    await b.open('SG');
    expect(w.asked).toHaveLength(3);
    w.now += 8 * 86_400_000; w.down = true;
    const c = make();
    await c.open('SG');
    expect([c.get().stops.length, c.get().stopsFailed]).toEqual([2, null]);
  });
  it('says so when there are no stops to show, and can try again', async () => {
    const { w, make } = setup();
    const a = make();
    w.down = true;
    await a.open('SG');
    expect(a.get().stopsFailed).toBe('down');
    w.down = false;
    await a.open('SG');
    expect([a.get().stops.length, a.get().stopsFailed]).toEqual([2, null]);
  });
  it('asks again while someone looks, and stops when nobody does', async () => {
    const { w, make, rest, tick } = setup();
    const a = make();
    await a.open('SG');
    w.asked = [];
    a.watch(['00001', '00002']); await rest();
    a.watch(['00001', '00002']); await rest(); // the same again changes nothing
    expect(w.asked).toEqual(['/bus/SG/times/00001,00002']);
    await tick();
    expect(w.asked).toHaveLength(2);
    a.watch(['00001']); await rest();
    expect(w.asked.at(-1)).toBe('/bus/SG/times/00001');
    expect(await tick()).toBe(1); // one line of questions, not two
    a.wake(false);
    expect(await tick()).toBe(0);
    a.wake(true); await rest();
    a.watch([]);
    expect(await tick()).toBe(0);
  });
  it('keeps the old times when a look fails, and goes on trying', async () => {
    const { w, make, rest, tick } = setup();
    const a = make();
    await a.open('SG');
    a.watch(['00001']); await rest();
    w.down = true;
    await tick();
    expect([a.get().failed, a.get().times['00001']!.lines.length]).toEqual(['down', 1]);
    w.down = false;
    await tick();
    expect(a.get().failed).toBeNull();
  });
  it('remembers saved stops for each country', async () => {
    const { w, make } = setup();
    const a = make();
    await a.open('SG');
    a.save('00001'); a.save('00002'); a.save('00001');
    expect(w.disk['saved-SG']).toBe('["00002"]');
    const b = make();
    await b.open('SG');
    expect(b.get().saved).toEqual(['00002']);
  });
});

it('gives planned buses a time by the clock, and minutes to those that are on the road', () => {
  const l = { no: '5B', to: '1', times: [{ at: NOW + 15 * min, live: false, load: null, place: null }, { at: NOW + 45 * min, live: false, load: null, place: null }] };
  expect(when(l, NOW, true)).toEqual({ first: clock(NOW + 15 * min), then: `then ${clock(NOW + 45 * min)}` });
  expect(note(l, NOW, true)).toBe('Planned');
  l.times[0]!.live = true;
  expect(when(l, NOW, true)).toEqual({ first: '15 min', then: 'then 45' });
});
