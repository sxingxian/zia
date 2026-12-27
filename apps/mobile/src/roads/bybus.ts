// By bus, without changing: which stop to get on at and which to get off at, for every line that goes there. Pure.
import type { BusLine, BusRoute, BusStop, LonLat } from '@zia/shared';
import { nearest } from '../bus/say.ts';
import { km } from '../maps/pack.ts';
import { FOOT, PACE, WINDING } from './net.ts';

const REACH = 0.8; // km to a stop
const SHORT = 0.4; // km: nobody takes a bus for less
const SLACK = 20_000; // ms: a bus just about to leave can still be caught

export type Choice = { route: BusRoute; stops: BusStop[]; walks: [number, number]; ride: number }; // seconds; stops: from on to off
// The best pair of stops for every line that goes there, the quickest first, all before waiting
export function choices(routes: BusRoute[], stops: BusStop[], from: LonLat, to: LonLat): Choice[] {
  const near = (p: LonLat) => new Map(nearest(stops, p, 40, REACH).map((n) => [n.stop.code, n.km]));
  const [on, off] = [near(from), near(to)];
  const known = new Map(stops.map((s) => [s.code, s]));
  const out: Choice[] = [];
  for (const route of routes) {
    if (!route.stops.some((c) => on.has(c)) || !route.stops.some((c) => off.has(c))) continue;
    const all = route.stops.flatMap((c) => known.get(c) ?? []);
    const at = [0];
    for (let i = 1; i < all.length; i++) at.push(at[i - 1]! + km(all[i - 1]!, all[i]!) * WINDING);
    let best = { cost: km(from, to) * FOOT, i: -1, j: -1 }; // walking all of it, which a bus has to beat even without the wait
    for (let i = 0; i < all.length; i++) {
      const a = on.get(all[i]!.code);
      if (a === undefined) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = off.get(all[j]!.code);
        if (b === undefined || at[j]! - at[i]! < SHORT) continue;
        const cost = (a + b) * FOOT + (at[j]! - at[i]!) * PACE;
        if (cost < best.cost) best = { cost, i, j };
      }
    }
    const { i, j } = best;
    if (i < 0) continue;
    out.push({ route, stops: all.slice(i, j + 1), walks: [on.get(all[i]!.code)! * FOOT, off.get(all[j]!.code)! * FOOT], ride: (at[j]! - at[i]!) * PACE });
  }
  const long = (c: Choice) => c.walks[0] + c.ride + c.walks[1];
  return out.sort((a, b) => long(a) - long(b));
}
// When the first bus leaves that can still be reached; null: none is known
export function departs(lines: BusLine[] | undefined, bus: { no: string; end: string }, ready: number): number | null {
  const its = (lines ?? []).filter((l) => l.no === bus.no);
  const l = its.find((x) => x.to === bus.end) ?? (its.length === 1 ? its[0] : undefined);
  const at = l?.times.map((t) => t.at).filter((t) => t >= ready - SLACK);
  return at?.length ? Math.min(...at) : null;
}
