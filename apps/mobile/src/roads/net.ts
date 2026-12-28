// Finding a way with changes: the stops and lines of a place as one net, and the quickest way through it with one ride,
// with two, and with three (after "Round-Based Public Transit Routing", Delling, Pajor and Werneck). Worked out on this
// phone, with usual waits: when a bus really comes is asked later, for few (rides.ts). Pure, tested in Node.
import type { BusRoute, BusStop, LonLat, TrainAlert } from '@zia/shared';
import { km } from '../maps/pack.ts';

// zia-maps, bus/trains.py. Places in hundred-thousandths of a degree; secs: from the first stop to each; every: usual minutes
// between two trains; from: the first train, minutes of the day
export type Trains = {
  format: 1;
  stations: [name: string, lon: number, lat: number, exits: [name: string, lon: number, lat: number][], codes?: string[]][];
  lines: { id: string; no: string; name: string; colour: string; stops: number[]; secs: number[]; every?: [peak: number, other: number]; from?: number; road?: string }[];
};
export type Door = LonLat & { name: string }; // an exit of a station
export type Stop = BusStop & { doors?: Door[] }; // doors: only a station has them
export type Line = { no: string; dir: number; stops: number[]; secs: number[]; route?: BusRoute; train?: Trains['lines'][0] };
export type Net = { stops: Stop[]; lines: Line[]; of: [line: number, i: number][][]; near(p: LonLat, reach: number): Map<number, number>; beside(stop: number): Map<number, number> }; // of: the lines at a stop; near, beside: seconds on foot
export type Leg = { line: number; on: number; off: number }; // on, off: places in the line's list of stops

export const FOOT = 1.3 / 5 * 3600; // seconds for a km in a straight line: streets wind
export const WINDING = 1.25; // of roads between two stops
export const PACE = 3600 / 17; // seconds for a km by bus, with stops and lights
export const IN = 120; // seconds from the street to the platform, or from one platform to another
export const OUT = 60;
const TO_BUS = 0.8; // km someone walks to a stop,
const TO_TRAIN = 1.5; // to a station,
const BETWEEN = 0.35; // and from one ride to the next
const MOST = 5; // rides, when no way has fewer: from one end of Hong Kong to the other
const CELL = 0.005; // degrees, some 550 m

// Without the parts where no trains run. gone: those parts, once for both ways
export type Gone = { name: string; from: string; to: string };
export function shut(t: Trains, parts: TrainAlert['parts']): { trains: Trains; gone: Gone[] } {
  const gone = new Map<string, Gone>();
  const lines = t.lines.flatMap((l) => {
    const codes = new Set(parts.filter((p) => p.line === l.id).flatMap((p) => p.stations));
    const hit = l.stops.map((s) => t.stations[s]![4]?.some((c) => codes.has(c)));
    const out: Trains['lines'] = [];
    for (let i = 0; i < l.stops.length;) { // runs of stations with trains between all of them, or between none
      let j = i;
      const no = hit[i] && hit[i + 1];
      while (j + 1 < l.stops.length && (hit[j] && hit[j + 1]) === no) j++;
      if (j === i) break;
      if (no) {
        const [from, to] = [t.stations[l.stops[i]!]![0], t.stations[l.stops[j]!]![0]];
        if (from !== to && !gone.has(`${l.id} ${to} ${from}`)) gone.set(`${l.id} ${from} ${to}`, { name: l.name, from, to });
      } else out.push({ ...l, stops: l.stops.slice(i, j + 1), secs: l.secs.slice(i, j + 1).map((s) => s - l.secs[i]!) });
      i = j;
    }
    return out;
  });
  return { trains: { ...t, lines }, gone: [...gone.values()] };
}

export function build(stops: BusStop[], routes: BusRoute[], trains: Trains | null): Net {
  const all: Stop[] = [...stops];
  const at = new Map(stops.map((s, i) => [s.code, i]));
  const deg = (x: number) => x / 1e5;
  for (const [i, [name, lon, lat, exits]] of (trains?.stations ?? []).entries()) {
    all.push({ code: `train:${i}`, name, road: '', lon: deg(lon), lat: deg(lat), doors: exits.length ? exits.map(([e, x, y]) => ({ name: e, lon: deg(x), lat: deg(y) })) : [{ name: '', lon: deg(lon), lat: deg(lat) }] });
  }
  const lines: Line[] = routes.map((route) => {
    const its = route.stops.flatMap((c) => at.get(c) ?? []);
    const secs = [0];
    for (let i = 1; i < its.length; i++) secs.push(secs[i - 1]! + km(all[its[i - 1]!]!, all[its[i]!]!) * WINDING * PACE);
    return { no: route.no, dir: route.dir, stops: its, secs, route };
  });
  for (const [i, train] of (trains?.lines ?? []).entries()) lines.push({ no: train.no, dir: i, stops: train.stops.map((s) => s + stops.length), secs: train.secs, train });
  const of: Net['of'] = all.map(() => []);
  lines.forEach((l, k) => l.stops.forEach((s, i) => of[s]!.push([k, i])));

  const cells = new Map<string, [stop: number, at: LonLat][]>();
  const cell = (x: number) => Math.floor(x / CELL);
  all.forEach((s, i) => {
    for (const d of s.doors ?? [s]) {
      const key = `${cell(d.lon)},${cell(d.lat)}`;
      const its = cells.get(key);
      if (its) its.push([i, d]); else cells.set(key, [[i, d]]);
    }
  });
  const near = (p: LonLat, reach: number) => {
    const found = new Map<number, number>();
    const n = Math.ceil(reach / 110 / CELL);
    for (let x = cell(p.lon) - n; x <= cell(p.lon) + n; x++) for (let y = cell(p.lat) - n; y <= cell(p.lat) + n; y++) {
      for (const [i, d] of cells.get(`${x},${y}`) ?? []) {
        const far = km(p, d);
        if (far <= reach && far * FOOT < (found.get(i) ?? Infinity)) found.set(i, far * FOOT);
      }
    }
    return found;
  };
  const known: Map<number, number>[] = []; // worked out once for a stop: a search asks for thousands
  const beside = (s: number) => {
    if (known[s]) return known[s];
    const found = (known[s] = new Map<number, number>());
    for (const d of all[s]!.doors ?? [all[s]!]) for (const [o, foot] of near(d, BETWEEN)) if (o !== s && foot < (found.get(o) ?? Infinity)) found.set(o, foot);
    return found;
  };
  return { stops: all, lines, of, near, beside };
}

const reachable = (n: Net, p: LonLat) => {
  const found = n.near(p, TO_BUS);
  for (const [i, s] of n.near(p, TO_TRAIN)) if (n.stops[i]!.doors) found.set(i, s);
  return found;
};
type Back = { stop: number; leg?: Leg; before?: Back };
// One way for each number of rides that makes it quicker. wait: the usual seconds until a line comes, null when it does not
// run now; without: lines to leave out
export function search(n: Net, from: LonLat, to: LonLat, wait: (l: Line) => number | null, without: Set<Line> = new Set(), rides = 3): Leg[][] {
  const goal = reachable(n, to);
  const found: Leg[][] = [];
  let best = km(from, to) * FOOT; // on foot all the way, which it has to beat
  const soonest = new Float64Array(n.stops.length).fill(Infinity); // at a stop, by any number of rides
  let [at, how] = [new Map<number, number>(), new Map<number, Back>()]; // in this round
  for (const [i, s] of reachable(n, from)) { soonest[i] = s; at.set(i, s); how.set(i, { stop: i }); }
  for (let ride = 1; ride <= (found.length ? rides : MOST) && at.size; ride++) {
    const first = new Map<number, number>(); // where each line can first be got on
    for (const s of at.keys()) for (const [l, i] of n.of[s]!) if (i < (first.get(l) ?? Infinity)) first.set(l, i);
    const [now, back] = [new Map<number, number>(), new Map<number, Back>()];
    let end: Back | null = null;
    for (const [k, begin] of first) {
      const l = n.lines[k]!;
      const w = without.has(l) ? null : wait(l);
      if (w === null) continue;
      let [left, on] = [Infinity, -1]; // when it would have left its first stop, and where they got on
      for (let i = begin; i < l.stops.length; i++) {
        const s = l.stops[i]!;
        const t = left + l.secs[i]!;
        if (on >= 0 && t < best) {
          const b = (): Back => ({ stop: s, leg: { line: k, on, off: i }, before: how.get(l.stops[on]!) });
          if (t < soonest[s]!) { soonest[s] = t; now.set(s, t); back.set(s, b()); }
          const g = goal.get(s);
          const there = t + (g ?? Infinity) + (l.train ? OUT : 0);
          if (there < best) { best = there; end = b(); }
        }
        const ready = at.get(s);
        if (ready !== undefined && ready + w + (l.train ? IN : 0) - l.secs[i]! < left) { left = ready + w + (l.train ? IN : 0) - l.secs[i]!; on = i; }
      }
    }
    if (end) {
      const legs: Leg[] = [];
      for (let b: Back | undefined = end; b; b = b.before) if (b.leg) legs.unshift(b.leg);
      found.push(legs);
    }
    if (ride < (found.length ? rides : MOST)) for (const [s, t] of [...now]) {
      const here = n.stops[s]!;
      for (const [o, foot] of n.beside(s)) {
        const then = t + foot + (here.doors ? OUT : 0) + 30; // to look around
        if (then < soonest[o]! && then < best) { soonest[o] = then; now.set(o, then); back.set(o, { ...back.get(s)!, stop: o }); }
      }
    }
    [at, how] = [now, back];
  }
  return found;
}
