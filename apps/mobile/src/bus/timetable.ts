// Planned bus times without a connection, and arrival estimates where only the positions of the buses are published.
// The files come from zia-maps (bus/timetable.py explains them). Pure, tested in Node.
import type { BusLine, BusStop, LonLat } from '@zia/shared';
import type { Vehicle } from './feed.ts';

export type Line = { no: string; to: string; route: string; stops: number[]; runs: number[][]; trips: number[]; ids: number[]; shape?: string };
export type Timetable = {
  format: 1; zone: string; until: number; box: [number, number, number, number] | null;
  stops: [id: string, name: string, lon: number, lat: number][];
  days: [weekdays: number, from: number, to: number, added: number[], removed: number[]][];
  lines: Line[];
};

const MIN = 60_000;
const DAY = 86_400_000;
const NEAR = 0.4; // km a bus may be from its line and still count
const FRESH = 5 * MIN; // an older position says nothing about now
const LATE = 60 * MIN; // more than that off its plan: a mistake in the data

export function fnv1a(s: string) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h || 1;
}

// How far the clocks of a zone are ahead of UTC at a moment, ms
export function ahead(zone: string, t: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(t / 1000) * 1000;
}
type Day = { start: number; runs: boolean[] }; // start: its midnight, ms; runs: which services run
// The days whose buses may be on the road around now: a bus of yesterday can come after midnight
export function around(t: Timetable, now: number): Day[] {
  const off = ahead(t.zone, now);
  const today = Math.floor((now + off) / DAY) * DAY; // as if the zone were UTC
  return [-1, 0, 1].map((n) => {
    const d = new Date(today + n * DAY);
    const date = d.getUTCFullYear() * 10_000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    const bit = 1 << ((d.getUTCDay() + 6) % 7);
    return { start: d.getTime() - off, runs: t.days.map(([week, from, to, added, removed]) => added.includes(date) || (!!(week & bit) && from <= date && date <= to && !removed.includes(date))) };
  });
}

type Going = { line: Line; trip: number; day: Day; along: number; seen: number; at: LonLat }; // along: minutes into its run
// Which planned trip each bus is on, and how far into it
export function running(t: Timetable, buses: Vehicle[], days: Day[], now: number): Going[] {
  const trips = new Map<number, [Line, number]>();
  const want = new Set(buses.map((b) => fnv1a(b.trip)));
  for (const l of t.lines) l.ids.forEach((id, i) => { if (id && want.has(id)) trips.set(id, [l, i]); });
  return buses.flatMap((b) => {
    const found = b.trip && trips.get(fnv1a(b.trip));
    if (!found || now - b.at > FRESH) return [];
    const [line, trip] = found;
    const along = progress(t, line, line.runs[line.trips[trip * 3 + 1]!]!, b);
    if (along === null) return [];
    // of the days it runs, the one on which it is closest to its plan
    const off = (d: Day) => Math.abs(b.at - (d.start + (line.trips[trip * 3 + 2]! + along) * MIN));
    const day = days.filter((d) => d.runs[line.trips[trip * 3]!]).sort((x, y) => off(x) - off(y))[0];
    return day && off(day) < LATE ? [{ line, trip, day, along, seen: b.at, at: { lon: b.lon, lat: b.lat } }] : [];
  });
}
// Minutes into the run at the nearest point between two stops; null: not on this line
function progress(t: Timetable, line: Line, run: number[], at: LonLat) {
  const kx = Math.cos((at.lat * Math.PI) / 180) * 111.32;
  const spot = (i: number) => { const s = t.stops[line.stops[i]!]!; return [(s[2] / 1e5 - at.lon) * kx, (s[3] / 1e5 - at.lat) * 110.574] as const; };
  let best = Infinity;
  let min = 0;
  for (let i = 1; i < line.stops.length; i++) {
    const [[ax, ay], [bx, by]] = [spot(i - 1), spot(i)];
    const [dx, dy] = [bx - ax, by - ay];
    const n = dx * dx + dy * dy;
    const f = n ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / n)) : 0;
    const d = Math.max(0, Math.hypot(ax + dx * f, ay + dy * f) - 0.3 * Math.sqrt(n)); // roads bend between stops far apart
    if (d < best) { best = d; min = run[i - 1]! + (run[i]! - run[i - 1]!) * f; }
  }
  return best < NEAR ? min : null;
}

// The next buses at a stop. A bus whose position is known comes as late as it is now; the others as planned.
export function board(t: Timetable, stop: string, now: number, buses: Vehicle[] = [], count = 3): BusLine[] {
  const s = t.stops.findIndex((x) => x[0] === stop);
  if (s < 0) return [];
  const days = around(t, now);
  const going = running(t, buses, days, now);
  const out = new Map<string, BusLine>();
  for (const line of t.lines) {
    line.stops.forEach((x, k) => {
      if (x !== s || k === line.stops.length - 1) return; // nobody gets on where it ends
      const key = `${line.no}\n${line.to}`;
      const to = t.stops[line.stops.at(-1)!]![0];
      const all = out.get(key) ?? { no: line.no, to, times: [] };
      out.set(key, all);
      for (const day of days) for (let i = 0; i < line.trips.length; i += 3) {
        if (!day.runs[line.trips[i]!]) continue;
        const into = line.runs[line.trips[i + 1]!]![k]!;
        const bus = going.find((g) => g.line === line && g.trip === i / 3 && g.day === day);
        if (bus && bus.along > into + 0.5) continue; // it has been here
        const at = bus ? bus.seen + (into - bus.along) * MIN : day.start + (line.trips[i + 2]! + into) * MIN;
        if (at < now - 30_000 || at > now + 6 * 60 * MIN) continue;
        all.times.push({ at: Math.max(at, bus ? now : 0), live: !!bus, load: null, place: bus?.at ?? null });
      }
    });
  }
  return [...out.values()].flatMap((l) => (l.times.length ? [{ ...l, times: l.times.sort((a, b) => a.at - b.at).slice(0, count) }] : []));
}

// The road of a line, drawn by the service: an encoded polyline with 5 decimals
export function road(shape: string): LonLat[] {
  const out: LonLat[] = [];
  let [i, lat, lon] = [0, 0, 0];
  const next = () => {
    let [v, by] = [0, 0];
    for (let x = 32; x >= 32 && i < shape.length; by += 5) { x = shape.charCodeAt(i++) - 63; v |= (x & 31) << by; }
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < shape.length) { lat += next(); lon += next(); out.push({ lon: lon / 1e5, lat: lat / 1e5 }); }
  return out;
}
export const covers = (t: Pick<Timetable, 'box'>, at: LonLat, margin = 0.02) => !!t.box && at.lon > t.box[0] - margin && at.lat > t.box[1] - margin && at.lon < t.box[2] + margin && at.lat < t.box[3] + margin;

// The way from stop to stop along the road the service drew. at: which of the points is each stop
export function onRoad(shape: LonLat[], stops: BusStop[]): { points: LonLat[]; at: number[] } | null {
  if (shape.length < 2 || !stops.length) return null;
  const k = Math.cos((stops[0]!.lat * Math.PI) / 180);
  const points: LonLat[] = [];
  const at: number[] = [];
  let [from, t0] = [0, 0]; // never back: a road can pass the same place twice
  for (const s of stops) {
    let best = { d: Infinity, i: from, t: t0 };
    for (let i = from; i < shape.length - 1; i++) {
      const [a, b] = [shape[i]!, shape[i + 1]!];
      const [ax, ay, dx, dy] = [(a.lon - s.lon) * k, a.lat - s.lat, (b.lon - a.lon) * k, b.lat - a.lat];
      const n = dx * dx + dy * dy;
      const t = Math.max(i === from ? t0 : 0, n ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / n)) : 0);
      const d = Math.hypot(ax + dx * t, ay + dy * t) * 111.32;
      if (d < best.d - 0.01) best = { d, i, t };
      else if (best.d < 0.05 && d > 1) break; // found, and now far away from it
    }
    if (best.d > 0.25) return null; // not the road of these stops
    if (at.length) for (let i = from + 1; i <= best.i; i++) points.push(shape[i]!);
    at.push(points.length);
    const [a, b] = [shape[best.i]!, shape[best.i + 1]!];
    points.push({ lon: a.lon + (b.lon - a.lon) * best.t, lat: a.lat + (b.lat - a.lat) * best.t });
    [from, t0] = [best.i, best.t];
  }
  return { points, at };
}
