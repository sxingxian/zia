import { beforeEach, describe, expect, it } from 'vitest';
import type { BusRoute, BusStop, BusTimes, LonLat } from '@zia/shared';
import { Noticer, type Data } from '../src/bus/notice.ts';

// a stop every 0.005 degrees east, about 550 m. 14 and 65 share the road up to stop 4, then 65 turns north
const stop = (code: string, lon: number, lat = 1.3): BusStop => ({ code, name: code, road: '', lon, lat });
const X = 103.8;
const east = Array.from({ length: 10 }, (_, i) => stop(`1${i}`, X + i * 0.005));
const north = Array.from({ length: 5 }, (_, i) => stop(`2${i}`, X + 0.02, 1.305 + i * 0.005));
const codes = east.map((s) => s.code);
const r14: BusRoute = { no: '14', dir: 1, stops: codes };
const back: BusRoute = { no: '14', dir: 2, stops: [...codes].reverse() };
const r65: BusRoute = { no: '65', dir: 1, stops: [...codes.slice(0, 5), ...north.map((s) => s.code)] };

let t: number;
let data: Data | null;
let places: Record<string, () => LonLat | null>; // where the live bus of a number is
let asked: number;
let n: Noticer;
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
beforeEach(() => {
  t = 1_800_000_000_000; places = {}; asked = 0;
  data = { cc: 'SG', stops: [...east, ...north], routes: [r14, back, r65] };
  n = new Noticer({
    data: () => data, now: () => t,
    times: async (_, stops) => { asked++; return Object.fromEntries(stops.map((s) => [s, Object.entries(places).map(([no, at]) => ({ no, to: '19', times: [{ at: t + 60_000, live: true, load: null, place: at() }] }))])) as BusTimes; },
  });
});
let here: LonLat;
const go = async (lon: number, lat = 1.3, acc = 10) => { here = { lon, lat }; n.moved({ lon, lat, acc }); await settle(); };
// from x to y (in stops) at a speed in m/s, a position every 5 s; halting 20 s at each stop unless told otherwise
async function drive(from: number, to: number, { speed = 10, halts = true, lat = 1.3 } = {}) {
  const step = (speed * 5) / 556;
  for (let i = from, last = Math.floor(from); i <= to; i += step) {
    if (halts && Math.floor(i) > last) { last = Math.floor(i); await go(X + last * 0.005, lat); t += 20_000; await go(X + last * 0.005 + 0.00005, lat); }
    t += 5_000;
    await go(X + i * 0.005, lat);
  }
}
const wait = async (i = 1) => { await go(X + i * 0.005); t += 120_000; await go(X + i * 0.005 + 0.0001); };

describe('noticing a bus ride', () => {
  it('finds the bus whose live place moves along, and is sure after a stop', async () => {
    places = { 14: () => here, 65: () => ({ lon: X - 0.03, lat: 1.3 }) };
    await wait();
    expect(n.get()).toBeNull();
    await drive(1, 4);
    expect(n.get()).toMatchObject({ sure: false, open: false, way: { no: '14' } }); // a car could be near it for a while
    await drive(4, 7);
    expect(n.get()).toMatchObject({ cc: 'SG', sure: true, way: { no: '14', dir: 1 } });
    expect(n.get()!.way.stops[0]!.code).toBe('11');
  });
  it('waits until the lines part where nobody knows where the buses are', async () => {
    await wait();
    await drive(1, 4);
    expect(n.get()).toBeNull(); // 14 or 65
    await drive(4, 6);
    expect(n.get()).toMatchObject({ way: { no: '14' }, sure: false, open: true }); // a car could do the same
  });
  it('knows the way back', async () => {
    data!.routes = [r14, back];
    await wait(8);
    for (let i = 8; i > 3; i -= 0.09) { t += 5_000; if (Math.abs(i - 6) < 0.05 || Math.abs(i - 5) < 0.05) { t += 40_000; } await go(X + i * 0.005); }
    expect(n.get()).toMatchObject({ way: { no: '14', dir: 2 } });
  });
  it('says nothing about a car, a walk, or a road without buses', async () => {
    places = { 14: () => ({ lon: X - 0.03, lat: 1.3 }), 65: () => ({ lon: X - 0.03, lat: 1.3 }) };
    await wait();
    await drive(1, 8, { halts: false }); // its bus is far behind
    expect(n.get()).toBeNull();
    n.forget(); places = {}; data!.routes = [r14]; t += 3_600_000;
    await wait();
    await drive(1, 8, { halts: false }); // no live places, but it never stops where the bus does
    expect(n.get()).toBeNull();
    n.forget(); t += 3_600_000;
    await wait();
    await drive(1, 4, { speed: 1.4 });
    expect(n.get()).toBeNull();
    n.forget(); t += 3_600_000;
    await wait();
    await drive(1, 5, { lat: 1.304 }); // 450 m beside it
    expect(n.get()).toBeNull();
  });
  it('is not sure between two buses that drive together', async () => {
    places = { 14: () => here, 65: () => here };
    await wait();
    await drive(1, 3.9);
    expect(n.get()?.sure ?? false).toBe(false);
  });
  it('asks no more after a no, and for a while', async () => {
    places = { 14: () => here };
    await wait();
    await drive(1, 5);
    n.no();
    expect(n.get()).toBeNull();
    await drive(5, 9);
    expect(n.get()).toBeNull();
    t += 31 * 60_000;
    await wait();
    await drive(1, 5);
    expect(n.get()?.way.no).toBe('14');
  });
  it('takes the question back when they left the bus', async () => {
    places = { 14: () => here };
    await wait();
    await drive(1, 5);
    t += 7 * 60_000;
    n.check();
    expect(n.get()).toBeNull();
  });
  it('waits for the stops, and asks nobody while someone walks or stands', async () => {
    const all = data; data = null;
    places = { 14: () => here };
    await wait();
    expect(asked).toBe(0);
    await drive(1, 2);
    data = all;
    await drive(2, 5);
    expect(n.get()?.way.no).toBe('14');
    expect(asked).toBeLessThan(20);
  });
  it('follows the drawn road, and ignores rough positions', async () => {
    data!.routes = [{ ...r14, road: '_||F_mpxR?gxG' }]; // from stop 0 straight to about stop 7
    await wait();
    await go(110, 10, 500);
    await drive(1, 5.5);
    expect(n.get()?.way.no).toBe('14');
  });
});
