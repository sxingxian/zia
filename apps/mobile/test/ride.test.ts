import { beforeEach, describe, expect, it } from 'vitest';
import type { BusRoute, BusStop, BusTimes, Ride, Riding } from '@zia/shared';
import { along, nearHome, news, Rider, way, wayTo, type Way } from '../src/bus/ride.ts';
import { goingTo, rows } from '../src/bus/say.ts';

const min = 60_000;
const START = 1_800_000_000_000;
// a stop every 0.005 degrees east, about 550 m
const lon = (i: number) => 103.8 + i * 0.005;
const stops: BusStop[] = Array.from({ length: 8 }, (_, i) => ({ code: `0000${i}`, name: `Stop ${i}`, road: 'Main Rd', lon: lon(i), lat: 1.3 }));
const codes = stops.map((s) => s.code);
const routes: BusRoute[] = [{ no: '14', dir: 1, stops: codes }, { no: '14', dir: 2, stops: [...codes].reverse() }, { no: '65', dir: 1, stops: ['00000', '00001', '00000'] }];
const w = (from = '00001') => way(routes, stops, { no: '14', to: '00007' }, from)!;
const at = (i: number, lat = 1.3) => ({ lon: lon(i), lat, acc: 10 });

describe('the way of a bus', () => {
  it('goes from the stop to the end, in the direction the bus says', () => {
    expect(w().stops.map((s) => s.code)).toEqual(codes.slice(1));
    expect(way(routes, stops, { no: '14', to: '00000' }, '00002')!.stops.map((s) => s.code)).toEqual(['00002', '00001', '00000']);
    expect(way(routes, stops, { no: '14', dir: 2, to: '00007' }, '00002')!.dir).toBe(2);
    expect(w().km[1]).toBeCloseTo(0.695, 2);
  });
  it('begins behind a coming bus, a stop earlier in case it just passed one', () => {
    const r = wayTo(routes, stops, { no: '14', to: '00007' }, '00004', at(1.4, 1.3005))!;
    expect(r.stops.map((s) => s.code)).toEqual(codes);
    expect([r.here, r.stops[r.here]!.code]).toEqual([4, '00004']);
    // past the stop, somewhere else, or where the line begins: no way to draw
    expect(wayTo(routes, stops, { no: '14', to: '00007' }, '00004', at(6))).toBeNull();
    expect(wayTo(routes, stops, { no: '14', to: '00007' }, '00004', at(2, 1.31))).toBeNull();
    expect(wayTo(routes, stops, { no: '14', to: '00007' }, '00000', at(0))).toBeNull();
  });
  it('is nothing where the bus ends, or when the route is not known', () => {
    expect(way(routes, stops, { no: '14', dir: 1 }, '00007')).toBeNull();
    expect(way(routes, stops, { no: '99' }, '00001')).toBeNull();
  });
  it('finds the stop near home, but never the one got on at', () => {
    expect(nearHome(w(), { lon: lon(5.2), lat: 1.302 })).toBe('00005');
    expect(nearHome(w(), { lon: lon(0.9), lat: 1.3 }, 0.4)).toBeNull();
    expect(nearHome(w(), { lon: 104.5, lat: 1.3 })).toBeNull();
    expect(nearHome(w(), null)).toBeNull();
  });
  it('knows how far along someone is, also after a long silence', () => {
    expect(along(w(), at(1.5), 1).next).toBe(1);
    expect(along(w(), at(5.5), 1).next).toBe(5);
    expect(along(w(), at(3.5, 1.31), 3).off).toBeGreaterThan(0.8);
  });
  it('does not jump ahead where a route comes back along the same road', () => {
    const there = [...stops.slice(0, 6), ...stops.slice(0, 5).reverse().map((s) => ({ ...s, code: `1${s.code.slice(1)}` }))];
    const loop: Way = { no: '1', dir: 1, stops: there, km: there.map((_, i) => i * 0.7) };
    expect(along(loop, at(1.5), 1).next).toBe(2);
    expect(along(loop, at(1.5), 7).next).toBe(9);
  });
});

let t: number;
let timers: { at: number; f: () => void }[];
let said: (Ride | null)[];
let times: BusTimes;
let r: Rider;
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
async function pass(ms: number) {
  const end = t + ms;
  for (let n; (n = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]);) { t = n.at; timers = timers.filter((x) => x !== n); n.f(); await settle(); }
  t = end;
}
const last = () => said.at(-1);
beforeEach(() => {
  t = START; timers = []; said = []; times = {};
  r = new Rider({ times: async () => times, say: (x) => void said.push(x), now: () => t, later: (ms, f) => { const x = { at: t + ms, f }; timers.push(x); return () => { timers = timers.filter((y) => y !== x); }; } });
});
const board = async (off: string | null = '00005') => { r.start({ cc: 'SG', no: '14', from: '00001', off }, w()); await settle(); };

describe('a ride', () => {
  it('tells the next stop, how many are left and when it arrives', async () => {
    r.moved(at(1));
    await board();
    expect(last()).toMatchObject({ no: '14', dir: 1, from: '00001', off: '00005', next: '00002', left: 3, done: false });
    expect(last()!.nextAt! - t).toBeGreaterThan(2 * min);
    expect(last()!.offAt! - t).toBeGreaterThan(8 * min);
    await pass(3 * min); r.moved(at(2.5));
    expect(last()).toMatchObject({ next: '00003', left: 2 });
  });
  it('takes the time of the bus that is where the phone is', async () => {
    const bus = (m: number, i: number) => ({ at: START + m * min, live: true, load: null, place: { lon: lon(i), lat: 1.3 } });
    times = { '00002': [{ no: '14', to: '00007', times: [bus(1, 1.1)] }], '00005': [{ no: '14', to: '00007', times: [bus(2, 4), bus(7, 1.1)] }, { no: '65', to: '1', times: [bus(3, 1)] }] };
    r.moved(at(1));
    await board();
    expect(last()).toMatchObject({ nextAt: START + min, offAt: START + 7 * min });
  });
  it('says little while little changes', async () => {
    r.moved(at(1));
    await board();
    const n = said.length;
    for (let i = 1; i <= 3; i++) { await pass(20_000); r.moved(at(1 + i * 0.12)); }
    expect(said.length - n).toBeLessThanOrEqual(1);
    await pass(3 * min);
    expect(said.length).toBeGreaterThan(n); // still there
  });
  it('arrives by itself, once', async () => {
    r.moved(at(1));
    await board();
    await pass(8 * min); r.moved(at(4.6)); await pass(min); r.moved(at(4.98));
    expect(last()).toMatchObject({ done: true, next: '00005', offAt: t });
    expect(r.get().ride).toBeNull();
    const n = said.length;
    r.moved(at(5)); await pass(10 * min);
    expect(said).toHaveLength(n);
  });
  it('is over when they leave the line, or do not move at all', async () => {
    r.moved(at(1)); await board();
    r.moved(at(2, 1.31)); await pass(min);
    expect(r.get().ride).not.toBeNull();
    await pass(2 * min);
    expect(last()).toBeNull();
    await board(); r.moved(at(1.2));
    await pass(15 * min);
    expect(r.get().ride).not.toBeNull();
    await pass(7 * min);
    expect([r.get().ride, last()]).toEqual([null, null]);
  });
  it('works without the route: only the bus is told', async () => {
    r.start({ cc: 'SG', no: '14', from: '00001', off: null }, null); await settle();
    expect(last()).toMatchObject({ no: '14', dir: null, next: null, offAt: null });
    r.moved(at(1)); r.know(w()); await settle();
    expect(last()).toMatchObject({ dir: 1, next: '00002' });
  });
  it('goes on after the app was closed, and stays ended if it was ended', async () => {
    const old: Riding = { cc: 'SG', no: '14', dir: 1, from: '00001', off: '00005', on: START - 5 * min, next: '00003', nextAt: null, left: 2, offAt: null, done: false, at: START };
    r.heard(old, () => w());
    expect(last()).toMatchObject({ on: old.on, next: '00003' });
    expect(last()).not.toHaveProperty('at');
    r.stop();
    r.heard(old, () => w());
    expect([r.get().ride, last()]).toEqual([null, null]);
  });
});

describe('what a ride says', () => {
  const ride: Riding = { cc: 'SG', no: '14', dir: 1, from: '00001', off: '00005', on: START, next: '00002', nextAt: START + 90_000, left: 3, offAt: START + 9 * min, done: false, at: START };
  const name = (c: string) => stops.find((s) => s.code === c)?.name;
  it('lists the stops as drawn', () => {
    expect(rows(ride, name, START, true).map((x) => x.text)).toEqual(['Got on at Stop 1', 'Next: Stop 2', '2 more stops', 'Stop 5']);
    expect(rows(ride, name, START, true)[1]!.when).toBe('1 min');
    expect(rows({ ...ride, next: '00005', left: 0 }, name, START, true).map((x) => x.text)).toEqual(['Got on at Stop 1', 'Next: Stop 5']);
    // an old “next stop” is not shown as if it were true now
    expect(rows(ride, name, START, false).map((x) => x.text)).toEqual(['Got on at Stop 1', 'Stop 5']);
    expect(rows({ ...ride, done: true, next: '00005' }, name, START, true).at(-1)!.text).toBe('Arrived at Stop 5');
  });
  it('says where to', () => {
    expect(goingTo(ride, 'Stop 5', true)).toMatch(/^Near home about /);
    expect(goingTo(ride, 'Stop 5', false)).toMatch(/^At Stop 5 about /);
    expect(goingTo({ ...ride, off: null }, undefined, false, 'Stop 7')).toBe('Towards Stop 7');
  });
  it('tells of an arrival only when there was one', () => {
    const wait = { lena: START };
    expect(news(wait, [{ id: 'lena', ride }, { id: 'dad' }])).toEqual([]);
    const done = { ...ride, done: true };
    expect(news(wait, [{ id: 'lena', ride: done }])).toEqual([{ person: 'lena', ride: done }]);
    expect(news(wait, [{ id: 'lena' }])).toEqual([{ person: 'lena', ride: null }]);
    expect(news(wait, [{ id: 'lena', ride: { ...ride, on: START + 1 } }])).toEqual([{ person: 'lena', ride: null }]);
  });
});
