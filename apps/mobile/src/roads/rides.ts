// By train and bus, with changes: which ways are worth showing, when each is there, and the whole of it with its walks as one
// Way. Chosen on this phone. Only the times at stops near this phone are asked for, never those further on. Pure.
import { BUS_STOPS_AT_ONCE, type BusLine, type BusRoute, type BusTimes, type LonLat, type TrainAlert } from '@zia/shared';
import { onRoad, road } from '../bus/timetable.ts';
import { byBus, clock } from '../family/say.ts';
import { km } from '../maps/pack.ts';
import { choices, departs } from './bybus.ts';
import { FOOT, IN, OUT, PACE, search, WINDING, type Door, type Gone, type Line, type Net, type Stop } from './net.ts';
import type { Train } from '../rails/times.ts';
import { nextStep, part, type Line as Drawn, type Ride, type Step, type Way } from './way.ts';

const MIN = 60; // seconds
const USUAL = 8 * MIN; // the wait for a bus nobody says anything about
const SHOWN = 3;
const LATE = 30_000; // ms: that train has left, the next one takes its usual time
const WORSE = { times: 1.4, more: 10 * MIN }; // than the quickest: not worth showing
const TRAINS = { from: 5.5 * 60, to: 24 * 60, late: 23 * 60 }; // minutes of the day
const DAY = [6.5 * 60, 23 * 60] as const;
const PEAK = [[7 * 60, 9 * 60], [17 * 60, 19 * 60 + 30]] as const;

const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const isLate = (d: Date) => minuteOf(d) >= TRAINS.late;
export const isNight = (d: Date, from = TRAINS.from) => minuteOf(d) < from; // no trains
const within = (m: number, from: number, to: number) => (from <= to ? m >= from && m <= to : m >= from || m <= to); // it may run past midnight

// The usual wait for a line, half the time between two of them; null: it does not run now
export function usual(l: { train?: { every?: [number, number]; from?: number }; route?: BusRoute }, d: Date): number | null {
  const [m, day] = [minuteOf(d), d.getDay()];
  const peak = day > 0 && day < 6 ? PEAK.findIndex(([a, b]) => m >= a && m < b) : -1;
  if (l.train) return isNight(d, l.train.from) ? null : ((l.train.every ?? [3, 6])[peak < 0 ? 1 : 0] * MIN) / 2;
  const [hours, every] = [l.route?.hours?.[day === 0 ? 2 : day === 6 ? 1 : 0], l.route?.every];
  if (hours === null || (hours && !within(m, hours[0], hours[1]))) return null;
  if (!hours && m >= DAY[0] && m < DAY[1] && /^N\d/.test(l.route?.no ?? '')) return null; // N213 runs at night
  const gap = every?.[peak >= 0 ? peak * 2 : m >= PEAK[1][1] || m < TRAINS.from ? 3 : 1];
  return gap ? (gap * MIN) / 2 : USUAL;
}

export type Hop = { line: Line; stops: Stop[]; secs: number[]; wait: number; leaves: number | null; by?: Train['by'] }; // by: who says when this train comes, else its times are the usual ones
export type Idea = { hops: Hop[]; feet: number[] }; // feet: seconds on foot before, between and after; 0: a change inside a station
export type Timed = Idea & { there: number }; // ms

const doorsOf = (s: Stop): LonLat[] => s.doors ?? [s];
export const door = (s: Stop, p: LonLat): Door | null => s.doors?.reduce((a, b) => (km(b, p) < km(a, p) ? b : a)) ?? null;
// The two doors to walk between
export function between(a: Stop, b: Stop): [LonLat, LonLat] {
  const all = doorsOf(a).flatMap((x) => doorsOf(b).map((y) => [x, y] as [LonLat, LonLat]));
  return all.reduce((p, q) => (km(...q) < km(...p) ? q : p));
}
const foot = (a: LonLat, b: LonLat) => km(a, b) * FOOT;
const walks = (hops: Hop[], from: LonLat, to: LonLat) => [
  foot(from, door(hops[0]!.stops[0]!, from) ?? hops[0]!.stops[0]!),
  ...hops.slice(1).map((h, i) => { const [a, b] = [hops[i]!.stops.at(-1)!, h.stops[0]!]; return a === b ? 0 : foot(...between(a, b)); }),
  foot(door(hops.at(-1)!.stops.at(-1)!, to) ?? hops.at(-1)!.stops.at(-1)!, to),
];

// Every way worth asking about, the quickest first. rest: lets the screen draw in between
export async function ideas(n: Net, from: LonLat, to: LonLat, now: Date, rest: () => Promise<void>): Promise<Idea[]> {
  const wait = (l: Line) => usual(l, now);
  const make = (hops: Omit<Hop, 'wait' | 'leaves'>[]): Idea => {
    const all = hops.map((h) => ({ ...h, wait: (wait(h.line) ?? USUAL) + (h.line.train ? IN : 0), leaves: null }));
    return { hops: all, feet: walks(all, from, to) };
  };
  const out: Idea[] = [];
  const routes = n.lines.flatMap((l) => l.route ?? []);
  // one bus all the way: every line, as only the times tell which comes first
  for (const c of choices(routes, n.stops.filter((s) => !s.doors), from, to)) {
    const secs = [0];
    for (let i = 1; i < c.stops.length; i++) secs.push(secs[i - 1]! + km(c.stops[i - 1]!, c.stops[i]!) * WINDING * PACE);
    out.push(make([{ line: n.lines.find((l) => l.route === c.route)!, stops: c.stops, secs }]));
  }
  const without = new Set<Line>();
  for (let i = 0; i < SHOWN; i++) { // again without the line of the quickest: another way, in case that bus is far off
    await rest();
    const found = search(n, from, to, wait, without);
    if (!found.length) break;
    for (const legs of found) out.push(make(legs.map((g) => {
      const line = n.lines[g.line]!;
      return { line, stops: line.stops.slice(g.on, g.off + 1).map((s) => n.stops[s]!), secs: line.secs.slice(g.on, g.off + 1).map((s) => s - line.secs[g.on]!) };
    })));
    without.add(n.lines[found.at(-1)![0]!.line]!);
  }
  const seen = new Set<string>();
  return out.map((x) => ({ x, t: timed(x, 0)!.there })).sort((a, b) => a.t - b.t).map((a) => a.x).filter((x) => {
    const key = x.hops.map((h) => `${h.line.no} ${h.stops[0]!.code} ${h.stops.at(-1)!.code}`).join();
    return !seen.has(key) && !!seen.add(key);
  });
}
// The stops near this phone to ask the times of
export const toAsk = (all: Idea[]) => [...new Set(all.flatMap(({ hops: [h] }) => (h!.line.train ? [] : h!.stops[0]!.code)))].slice(0, BUS_STOPS_AT_ONCE);

// With the buses that really come. times: at the stops asked; planned: when a later bus leaves by the timetable on this phone,
// undefined where there is none. trains: the same for trains, from the platform. Null: one of them does not run.
export function timed(x: Idea, now: number, times?: BusTimes, planned?: (h: Hop, ready: number) => number | null | undefined, trains?: (h: Hop, ready: number, i: number) => Train | null | undefined): Timed | null {
  let t = now;
  const hops: Hop[] = [];
  for (const [i, h] of x.hops.entries()) {
    t += x.feet[i]! * 1000;
    const train = h.line.train && trains?.(h, t + IN * 1000, i);
    if (train === null) return null;
    const leaves = train ? train.leaves ?? undefined : h.line.train || !times ? undefined : i ? planned?.(h, t) : departs(times[h.stops[0]!.code], { no: h.line.no, end: h.line.route!.stops.at(-1)! }, t);
    if (leaves === null) return null;
    const wait = train?.wait === undefined ? h.wait : train.wait + IN, usual = h.secs.at(-1)!, ride = train?.ride || usual;
    hops.push({ ...h, wait, leaves: leaves ?? null, secs: h.secs.map((s) => (s * ride) / (usual || 1)), by: train?.by });
    t = (leaves === undefined ? t + wait * 1000 : Math.max(t, leaves)) + (ride + (h.line.train ? OUT : 0)) * 1000;
  }
  return { hops, feet: x.feet, there: t + x.feet.at(-1)! * 1000 };
}
const onFoot = (x: Idea) => x.feet.reduce((a, b) => a + b);
// The quickest, and others only where they save a change or a good bit of walking
export function best(all: Timed[], now: number): Timed[] {
  const out: Timed[] = [];
  for (const x of [...all].sort((a, b) => a.there - b.there)) {
    const long = (y: Timed) => (y.there - now) / 1000;
    if (out.length === SHOWN || (out[0] && long(x) > Math.max(long(out[0]) * WORSE.times, long(out[0]) + WORSE.more))) break;
    if (out.every((y) => x.hops.length < y.hops.length || onFoot(x) < onFoot(y) - 3 * MIN)) out.push(x);
  }
  return out;
}

const text = (h: Hop) => (h.line.train ? `Take the ${h.line.train.name} to ${h.stops.at(-1)!.name}` : `Get on ${byBus(h.line.no)} at ${h.stops[0]!.name}`);
// All of it as one Way. feet: the ways on foot, null where there is nothing to walk
export function join(cc: string, x: Timed, feet: (Way | null)[], from: LonLat, to: LonLat): Way {
  const [points, at] = [[] as LonLat[], [] as number[]];
  const line: Drawn = { points: [], at: [] };
  const add = (all: LonLat[]) => { for (const p of all) { at.push(points.length ? at.at(-1)! + km(points.at(-1)!, p) * 1000 : 0); points.push(p); } };
  const draw = (l: Drawn, from: number) => { line.points.push(...l.points); line.at.push(...l.at.map((m) => m + from)); };
  const steps: Step[] = [];
  const rides: Ride[] = [];
  const walk = (i: number, here: LonLat[]) => {
    const w = feet[i];
    const begin = points.length;
    add(w?.points ?? here);
    draw(w?.line ?? { points: points.slice(begin), at: at.slice(begin).map((m) => m - (at[begin] ?? 0)) }, at[begin] ?? 0);
    const [start, ...turns] = w?.steps.slice(0, -1) ?? [];
    if (!start) return;
    if (i) steps.at(-1)!.seconds += start.seconds; else steps.push({ ...start, at: 0, leg: 0 });
    steps.push(...turns.map((s) => ({ ...s, at: s.at + at[begin]!, leg: i * 2 })));
  };
  walk(0, [from]);
  for (const [i, h] of x.hops.entries()) {
    const way = h.line.train?.road ?? h.line.route?.road;
    const drawn = (way && onRoad(road(way), h.stops)) || { points: h.stops as LonLat[], at: h.stops.map((_, k) => k) };
    const on = points.length;
    add(drawn.points);
    draw({ points: drawn.points, at: at.slice(on) }, 0);
    const stopsAt = drawn.at.map((k) => at[on + k]!);
    const [first, last, before] = [h.stops[0]!, h.stops.at(-1)!, x.hops[i - 1]?.stops.at(-1)];
    const next = x.hops[i + 1]?.stops[0];
    rides.push({
      cc, no: h.line.no, dir: h.line.dir, end: h.line.route?.stops.at(-1) ?? '', stops: h.stops, at: stopsAt, secs: h.secs, wait: h.wait, leaves: h.leaves, change: before === first,
      ...(h.line.train && { train: { by: h.by, id: h.line.train.id, name: h.line.train.name, colour: h.line.train.colour, exits: [before === first ? '' : door(first, feet[i]?.points.at(-1) ?? first)!.name, last === next ? '' : door(last, feet[i + 1]?.points[0] ?? last)!.name] } }),
    });
    steps.push({ turn: h.line.train ? 'train' : 'on', text: text(h), at: stopsAt[0]!, seconds: h.secs.at(-1)!, leg: i * 2 });
    steps.push({ turn: 'off', text: `Get off at ${last.name}`, at: stopsAt.at(-1)!, seconds: h.line.train && last !== next ? OUT : 0, leg: i * 2 + 1 });
    if (last !== next) walk(i + 1, i + 1 < x.hops.length ? [] : [to]);
  }
  steps.push({ turn: 'end', text: 'You arrive', at: at.at(-1)!, seconds: 0, leg: x.hops.length * 2 });
  return { mode: 'bus', points, at, line, metres: at.at(-1)!, seconds: steps.reduce((n, s) => n + s.seconds, 0), steps, rides };
}

// What to say about trains that do not run. Undefined: nobody could be asked
export type Notice = { title: string; text: string };
export function notice(alert: TrainAlert | null | undefined, gone: Gone[]): Notice | null | undefined {
  if (!alert) return alert;
  const by = `says LTA${alert.at ? ` at ${clock(alert.at)}` : ''}`;
  if (!gone.length) return { title: 'Trains are disrupted', text: alert.says ? `${alert.says.replace(/\.$/, '')}, ${by}.` : `Check before you go, ${by}.` }; // nothing says exactly where
  const names = [...new Set(gone.map((g) => g.name))];
  return {
    title: names.length === 1 ? `${names[0]} is disrupted` : 'Several lines are disrupted',
    text: `No trains from ${gone.map((g) => `${g.from} to ${g.to}`).join(', and from ')}, ${by}. Zia left ${gone.length > 1 ? 'them' : 'it'} out.`,
  };
}

// The ride someone is on, or goes to next; undefined after the last
export const rideOf = (w: Way | null | undefined, leg: number) => w?.rides?.[leg >> 1];
// Seconds until they are there, with the waits. lines: the buses at the stop they go to. leaves: when their next bus does,
// null when it is not known, or they are on it; starts: when they get on each ride still to come, ms
export function timeLeft(w: Way, along: number, leg: number, lines: BusLine[] | undefined, now: number): { seconds: number; leaves: number | null; starts: Map<Ride, number> } {
  const starts = new Map<Ride, number>();
  const n = nextStep(w, along, leg);
  const here = w.steps[n - 1];
  const long = here ? w.steps[n]!.at - here.at : 0;
  let seconds = here && long > 0 ? here.seconds * Math.min(1, Math.max(0, (w.steps[n]!.at - along) / long)) : 0;
  let leaves: number | null = null;
  for (const s of w.steps.slice(n)) {
    if (s.turn === 'on' || s.turn === 'train') {
      const r = w.rides![s.leg! >> 1]!;
      const known = s.leg === leg && lines && s.turn === 'on' ? departs(lines, r, now + seconds * 1000) : r.leaves;
      if (s.leg === leg) leaves = known;
      seconds = known === null || (r.train && known < now + seconds * 1000 - LATE) ? seconds + r.wait : Math.max(seconds, (known - now) / 1000);
      starts.set(r, now + seconds * 1000);
    }
    seconds += s.seconds;
  }
  return { seconds, leaves, starts };
}
// A part of the way to draw, the trains in the colours of their lines
export function drawn(w: Way, from: number, to: number): (LonLat & { tint?: string })[] {
  const line = w.line ?? w;
  if (!w.rides?.some((r) => r.train)) return part(line, from, to);
  const cuts = [0, ...w.rides.flatMap((r) => [r.at[0]!, r.at.at(-1)!]), w.metres];
  return cuts.slice(1).flatMap((end, i) => {
    const [a, b] = [Math.max(from, cuts[i]!), Math.min(to, end)];
    return a < b ? part(line, a, b).map((p) => ({ ...p, tint: (i % 2 && w.rides![i >> 1]!.train?.colour) || '#0E8F79' })) : [];
  });
}
