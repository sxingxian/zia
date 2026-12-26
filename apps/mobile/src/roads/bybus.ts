// By bus, without changing: which stop to get on at and which to get off at, and the whole way with its walks as one Way.
// Chosen on this phone. Only the times at stops near this phone are asked for, never those where someone gets off. Pure.
import { BUS_STOPS_AT_ONCE, type BusLine, type BusRoute, type BusStop, type BusTimes, type LonLat } from '@zia/shared';
import { nearest } from '../bus/say.ts';
import { byBus } from '../family/say.ts';
import { onRoad, road } from '../bus/timetable.ts';
import { km } from '../maps/pack.ts';
import { left, type Way } from './way.ts';

const REACH = 0.8; // km to a stop
const SHORT = 0.4; // km: nobody takes a bus for less
const FOOT = 1.3 / 5 * 3600; // seconds for a km in a straight line: streets wind
const PACE = 3600 / 17; // seconds for a km by bus, with stops and lights
const WINDING = 1.25;
const SLACK = 20_000; // ms: a bus just about to leave can still be caught

export type Choice = { route: BusRoute; stops: BusStop[]; walks: [number, number]; ride: number; leaves: number }; // seconds; stops: from on to off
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
    out.push({ route, stops: all.slice(i, j + 1), walks: [on.get(all[i]!.code)! * FOOT, off.get(all[j]!.code)! * FOOT], ride: (at[j]! - at[i]!) * PACE, leaves: 0 });
  }
  const long = (c: Choice) => c.walks[0] + c.ride + c.walks[1];
  return out.sort((a, b) => long(a) - long(b));
}
// The stops to ask the times of, for the quickest choices
export const toAsk = (all: Choice[]) => [...new Set(all.map((c) => c.stops[0]!.code))].slice(0, BUS_STOPS_AT_ONCE);

// When the first bus leaves that can still be reached; null: none is known
export function departs(lines: BusLine[] | undefined, bus: { no: string; end: string }, ready: number): number | null {
  const its = (lines ?? []).filter((l) => l.no === bus.no);
  const l = its.find((x) => x.to === bus.end) ?? (its.length === 1 ? its[0] : undefined);
  const at = l?.times.map((t) => t.at).filter((t) => t >= ready - SLACK);
  return at?.length ? Math.min(...at) : null;
}
// Those that run now, by when they are there
export function running(all: Choice[], times: BusTimes, now: number): Choice[] {
  return all.flatMap((c) => {
    const leaves = departs(times[c.stops[0]!.code], { no: c.route.no, end: c.route.stops.at(-1)! }, now + c.walks[0] * 1000);
    return leaves === null ? [] : [{ c: { ...c, leaves }, there: leaves + (c.ride + c.walks[1]) * 1000 }];
  }).sort((a, b) => a.there - b.there).map((x) => x.c);
}

// On foot, on the bus and on foot again. A walk is null when the stop is right there.
export function join(cc: string, c: Choice, before: Way | null, after: Way | null, from: LonLat, to: LonLat): Way {
  const [first, last] = [c.stops[0]!, c.stops.at(-1)!];
  const drawn = (c.route.road && onRoad(road(c.route.road), c.stops)) || { points: c.stops as LonLat[], at: c.stops.map((_, i) => i) };
  const points = [...(before?.points ?? [from])];
  const on = points.length;
  points.push(...drawn.points);
  const off = points.length;
  points.push(...(after?.points ?? [to]));
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1]! + km(points[i - 1]!, points[i]!) * 1000);
  const stopsAt = drawn.at.map((i) => at[on + i]!);
  const [start, ...turns] = after?.steps ?? [];
  const steps: Way['steps'] = [
    ...(before?.steps.slice(0, -1) ?? []),
    { turn: 'on', text: `Get on ${byBus(c.route.no)} at ${first.name}`, at: stopsAt[0]!, seconds: ((stopsAt.at(-1)! - stopsAt[0]!) / 1000) * PACE },
    { turn: 'off', text: `Get off at ${last.name}`, at: stopsAt.at(-1)!, seconds: start?.seconds ?? 0 },
    ...(after ? turns.map((s) => ({ ...s, at: s.at + at[off]! })) : [{ turn: 'end' as const, text: 'You arrive', at: at.at(-1)!, seconds: 0 }]),
  ];
  return {
    mode: 'bus', points, at, metres: at.at(-1)!, seconds: steps.reduce((n, s) => n + s.seconds, 0), steps,
    bus: { cc, no: c.route.no, dir: c.route.dir, end: c.route.stops.at(-1)!, stops: c.stops, at: stopsAt, walks: [before?.seconds ?? 0, after?.seconds ?? 0], leaves: c.leaves },
  };
}

// Seconds until they are there, with the wait for the bus. leaves: null when it is not known, or they are on it
export function busLeft(w: Way, along: number, leg: number, lines: BusLine[] | undefined, now: number): { seconds: number; leaves: number | null } {
  const rest = left(w, along);
  if (!w.bus || leg) return { seconds: rest, leaves: null };
  const after = w.steps.slice(w.steps.findIndex((s) => s.turn === 'on')).reduce((n, s) => n + s.seconds, 0);
  const leaves = lines ? departs(lines, w.bus, now + (rest - after) * 1000) : w.bus.leaves;
  return { seconds: leaves === null ? rest : Math.max(0, leaves - now) / 1000 + after, leaves };
}
