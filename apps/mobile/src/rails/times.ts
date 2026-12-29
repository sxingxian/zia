// When the next trains come by their timetable, for a country at once: nobody is asked, so nobody learns which station someone
// looks at, and it works without internet. zia-maps, bus/rails_times.py, says what the file holds. Pure, tested in Node.
import type { LonLat } from '@zia/shared';
import { ahead } from '../bus/timetable.ts';
import { clock } from '../family/say.ts';
import { km } from '../maps/pack.ts';
import type { Side } from './levels.ts';
import type { Row } from './live.ts';
import { place, station, waysAt, type Rails, type Way } from './rails.ts';

export type Times = {
  format: 1; from: number; days: number; zones: string[]; credits: [name: string, terms: string, first: number, last: number][]; services: string[];
  ways: { line: number; stops: number[]; to?: string; zone: number; by: number; runs: number[][]; trips?: number[][]; often?: [service: number, run: number, from: number, to: number, every: number][] }[];
};
type Line = Times['ways'][number];
export type Next = { line: number; to: number; name?: string; times: number[]; every?: number; zone: string; by: number; next: number; way?: Way }; // to: the station; name: beyond the map; times: ms; every: minutes, where only that is published

const [MIN, DAY] = [60_000, 86_400_000];
const GONE = 30_000, HOUR = 60 * MIN, AHEAD = 12 * HOUR, MOST = 3; // at night the first one of the morning
const RARE = 60; // minutes: a train that comes less often than that needs a time of its own
const day = (n: number) => Date.UTC(Math.floor(n / 10_000), (Math.floor(n / 100) % 100) - 1, n % 100);
const runs = (mask: string, d: number) => d >= 0 && ((parseInt(mask[mask.length - 1 - (d >> 2)] ?? '0', 16) >> (d & 3)) & 1) === 1;

// The ways through each station, worked out once for a file
const through = new WeakMap<Times, Map<number, [Line, number][]>>();
function at(t: Times, i: number) {
  let all = through.get(t);
  if (!all) {
    through.set(t, (all = new Map()));
    for (const w of t.ways) w.stops.slice(0, -1).forEach((s, k) => { const its = all!.get(s); if (its) its.push([w, k]); else all!.set(s, [[w, k]]); }); // nobody gets on where it ends
  }
  return all.get(i) ?? [];
}

// What leaves the k-th stop of a way, and how long after its start that is; null: the timetable does not know this day
function leaving(t: Times, w: Line, k: number, now: number, off: number): { trips: [at: number, run: number][]; often: [every: number, run: number][] } | null {
  const today = Math.round((Math.floor((now + off) / DAY) * DAY - day(t.from)) / DAY), [, , first, last] = t.credits[w.by]!;
  if (today < first || today > last) return null;
  const trips: [number, number][] = [], often: [number, number][] = [];
  for (const d of [today - 1, today, today + 1]) { // one of yesterday can come after midnight
    const start = day(t.from) + d * DAY - off;
    for (const [service, run, ...gaps] of w.trips ?? []) {
      if (!runs(t.services[service!]!, d)) continue;
      let m = w.runs[run!]![k]!;
      for (const g of gaps) { m += g; const x = start + m * MIN; if (x > now + AHEAD) break; if (x > now - GONE) trips.push([x, run!]); }
    }
    for (const [service, run, a, b, every] of w.often ?? []) {
      const from = start + (a + w.runs[run]![k]!) * MIN;
      if (every <= RARE && runs(t.services[service]!, d) && from <= now && now < from + (b - a) * MIN) often.push([every, run]);
    }
  }
  return { trips, often };
}

// The next trains at a station by line and where they go, those of lines whose timetable knows this day. The soonest first within a line
export function nextAt(r: Rails, t: Times | null, i: number, now: number): Next[] {
  const out = new Map<string, Next>(), offs = new Map<number, number>();
  if (!t) return [];
  for (const [w, k] of at(t, i)) {
    const zone = t.zones[w.zone] || 'UTC';
    if (!offs.has(w.zone)) offs.set(w.zone, ahead(zone, now));
    const its = leaving(t, w, k, now, offs.get(w.zone)!);
    if (!its) continue;
    const to = w.stops.at(-1)!, key = `${w.line} ${w.to ?? to}`;
    const n = out.get(key) ?? { line: w.line, to, name: w.to, times: [], zone, by: w.by, next: w.stops[k + 1]!, way: wayOf(r, i, w, k) };
    out.set(key, n);
    n.times.push(...its.trips.map(([x]) => x));
    if (its.often.length) n.every = Math.min(n.every ?? 999, ...its.often.map(([e]) => e));
  }
  for (const n of out.values()) n.times = [...new Set(n.times.sort((a, b) => a - b))].slice(0, MOST);
  const order = waysAt(r, i).map((w) => w.line);
  return [...out.values()].sort((a, b) => order.indexOf(a.line) - order.indexOf(b.line) || (a.times[0] ?? 0) - (b.times[0] ?? 0));
}
// Which way of the map that is: the one that has the next stop and the last one after this one, or at least one of them
function wayOf(r: Rails, i: number, w: Line, k: number) {
  const its = waysAt(r, i).filter((x) => x.line === w.line), rest = (x: Way) => x.stops.slice(x.stops.indexOf(i) + 1);
  return its.find((x) => rest(x)[0] === w.stops[k + 1] && rest(x).includes(w.stops.at(-1)!)) ?? its.find((x) => rest(x)[0] === w.stops[k + 1]) ?? its.find((x) => rest(x).includes(w.stops.at(-1)!));
}

// The clock at the station, wherever this phone is
const there = (x: number, zone: string) => clock(x + ahead(zone, x) + new Date(x).getTimezoneOffset() * MIN);
export function say(n: Next) {
  const [one, two] = n.times.map((x) => there(x, n.zone));
  return one ? { first: one, then: two ? `then ${two}` : '' } : { first: n.every ? `Every ${n.every} min` : 'Not now', then: '' };
}
// Lines of a station for its card: where the next train goes, and one more place where trains go that way within the hour
export function planned(r: Rails, i: number, all: Next[], now: number): Row[] {
  const some = all.filter((n) => n.times.length || n.every), seen = new Map<string, number>();
  return some.flatMap((n) => {
    const way = `${n.line} ${n.next}`, k = seen.get(way) ?? 0, mark = station(r, i).marks.find((m) => m.line === n.line);
    if (!mark || k >= 2 || (k && !((n.times[0] ?? now) < now + HOUR))) return [];
    seen.set(way, k + 1);
    const next = r.stations[n.next]![0], to = n.name || r.stations[n.to]![0];
    return [{ key: `${n.line} ${to} ${n.next}`, mark, to: n.to === i ? `By ${next}` : /^to /i.test(to) ? to : `To ${to}`, note: next === to ? 'Last stop' : `Next stop ${next}`, ...say(n), way: n.way }];
  });
}
// The next trains from one side of a platform, wherever they go
export function ofPlatform(all: Next[], side: Pick<Side, 'ways'>): Next | undefined {
  const its = all.filter((n) => n.way && side.ways.includes(n.way.id)), one = its.find((n) => n.times.length) ?? its.find((n) => n.every) ?? its[0];
  return one && { ...one, times: [...new Set(its.flatMap((n) => n.times).sort((a, b) => a - b))].slice(0, MOST) };
}
export const credits = (t: Times | null, all: Next[]) => (t ? [...new Set(all.map((n) => n.by))].map((n) => ({ name: t.credits[n]![0], terms: t.credits[n]![1] })) : []);

// ---------- directions ----------
export type Train = { leaves: number | null; wait?: number; ride?: number; by: 'live' | 'by timetable' }; // ms; seconds: the usual wait where only that is published, and the ride
const SAME = 0.35; // km: the stations of directions come from another file
const NONE = 2 * HOUR; // nobody waits that long
export const stationsAt = (r: Rails, p: LonLat) => r.stations.flatMap(([, lon, lat], i) => (Math.abs(lat / 1e5 - p.lat) < 0.01 && Math.abs(lon / 1e5 - p.lon) < 0.03 && km(place(r, i), p) < SAME ? [i] : []));
// The train that is first at the end of a ride along these stops, for someone on the platform at `ready`. null: none runs then; undefined: nobody says
export function trainFor(r: Rails, t: Times, stops: LonLat[], ready: number): Train | null | undefined {
  const [first, next, last] = [stops[0]!, stops[1]!, stops.at(-1)!].map((p) => stationsAt(r, p));
  let known = false, best: (Train & { there: number }) | undefined;
  for (const [w, k] of first!.flatMap((i) => at(t, i))) {
    const end = w.stops.findIndex((s, m) => m > k && last!.includes(s));
    if (end < 0 || !next!.includes(w.stops[k + 1]!)) continue;
    const its = leaving(t, w, k, ready, ahead(t.zones[w.zone] || 'UTC', ready));
    if (!its) continue;
    known = true;
    const take = (at: number, run: number, wait?: number) => {
      const ride = (w.runs[run]![end]! - w.runs[run]![k]!) * 60, there = at + ride * 1000;
      if (at < ready + NONE && (!best || there < best.there)) best = { leaves: wait === undefined ? at : null, wait, ride, by: 'by timetable', there };
    };
    for (const [x, run] of its.trips) if (x >= ready) take(x, run);
    for (const [every, run] of its.often) take(ready + every * 30_000, run, every * 30);
  }
  return best ?? (known ? null : undefined);
}
