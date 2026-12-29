// "I'm on this bus": follows the ride of the person with this phone, and says when others arrive. Everything it
// touches (network, clock) comes in through Deps, so it is tested in Node (test/ride.test.ts).
//
// The phone works out the next stop and the times by itself and sends only those. It keeps no list of rides.
import type { BusRoute, BusStop, BusTimes, LonLat, Ride, Riding } from '@zia/shared';
import { km } from '../maps/pack.ts';
import { onRoad, road } from './timetable.ts';

export type Here = LonLat & { acc: number };
export type Way = { no: string; dir: number; stops: BusStop[]; km: number[]; road?: string }; // from where someone got on; km along the road
type At = { next: number; km: number }; // the next stop, and how far along

const WINDING = 1.25; // roads are longer than the straight line from stop to stop
const PACE = 17 / 3_600_000; // km a ms, with stops and lights
const AT_STOP = 0.06; // km
const SAME_ROAD = 0.3; // km from the line between two stops
const SAME_BUS = 0.7; // km between this phone and where the bus was a moment ago
const EVERY = 30_000;
const SAY = 120_000; // said again this often, so that the others know it still holds
const LATER = 45_000; // smaller changes of a time are not worth sending
const OFF_LINE = 120_000; // away from the line for so long: got off
const STUCK = 20 * 60_000; // not one bit further for so long: got off too

// The rest of the route after this stop. `dir` if it is known, otherwise the direction that ends where the bus says.
export function way(routes: BusRoute[], stops: BusStop[], bus: { no: string; dir?: number | null; to?: string }, from: string): Way | null {
  const all = routes.filter((r) => r.no === bus.no && (!bus.dir || r.dir === bus.dir) && r.stops.slice(0, -1).includes(from));
  const r = all.find((x) => x.stops.at(-1) === bus.to) ?? all[0];
  if (!r) return null;
  const known = new Map(stops.map((s) => [s.code, s]));
  const rest = r.stops.slice(r.stops.indexOf(from)).flatMap((c) => known.get(c) ?? []);
  if (rest.length < 2 || rest[0]!.code !== from) return null;
  let sum = 0;
  return { no: r.no, dir: r.dir, ...(r.road && { road: r.road }), stops: rest, km: rest.map((s, i) => (sum += i ? km(rest[i - 1]!, s) * WINDING : 0)) };
}
// The way of a bus that comes to this stop, from a stop behind it. `here`: which of its stops this one is.
// Null where it is not on that road (yet): it may still be driving the other way
export function wayTo(routes: BusRoute[], stops: BusStop[], bus: { no: string; to?: string }, to: string, at: LonLat): (Way & { here: number }) | null {
  const rest = way(routes, stops, bus, to);
  const first = rest && routes.find((r) => r.no === rest.no && r.dir === rest.dir && r.stops.at(-1) === rest.stops.at(-1)!.code && r.stops.includes(to))?.stops[0];
  const all = first && first !== to ? way(routes, stops, { ...bus, dir: rest.dir }, first) : null;
  const here = all ? all.stops.findIndex((s) => s.code === to) : -1;
  if (!all || here < 1) return null;
  const { next, off } = along({ ...all, stops: all.stops.slice(0, here + 1), km: all.km.slice(0, here + 1) }, at, 1);
  if (off > SAME_ROAD) return null;
  const first1 = Math.max(0, next - 2); // it may just have passed one
  return { ...all, stops: all.stops.slice(first1), km: all.km.slice(first1), here: here - first1 };
}
// The same as a line on the map, along the road where it is known. `here`: the point at the stop
export function approach(...of: Parameters<typeof wayTo>): { points: LonLat[]; here: number } | null {
  const w = wayTo(...of);
  const r = w?.road ? onRoad(road(w.road), w.stops) : null;
  return w && { points: r?.points ?? w.stops, here: r ? r.at[w.here]! : w.here };
}
// Which stop of the way this is, after the one got on at
export const stopAt = (w: Way, code: string | null) => { const i = code ? w.stops.findIndex((s, n) => n > 0 && s.code === code) : -1; return i > 0 ? i : null; };

export function nearHome(w: Way, home: LonLat | null, within = 0.8) {
  let best: { code: string; d: number } | null = null;
  if (home) w.stops.forEach((s, i) => { const d = km(s, home); if (i && d < within && (!best || d < best.d)) best = { code: s.code, d }; });
  return (best as { code: string } | null)?.code ?? null;
}

// Where on the way this is. Never back by more than one stop; and as a route can pass the same road twice, what lies
// far ahead has to be clearly nearer. `off`: km from the line, less what is normal where stops are far apart.
export function along(w: Way, here: LonLat, from: number): At & { off: number } {
  const kx = 111.32 * Math.cos((here.lat * Math.PI) / 180);
  let best = { next: from, km: w.km[from - 1]!, off: Infinity, cost: Infinity };
  for (let i = Math.max(1, from - 1); i < w.stops.length; i++) {
    const [a, b] = [w.stops[i - 1]!, w.stops[i]!];
    const [ax, ay] = [(a.lon - here.lon) * kx, (a.lat - here.lat) * 111.32];
    const [dx, dy] = [(b.lon - a.lon) * kx, (b.lat - a.lat) * 111.32];
    const len = dx * dx + dy * dy;
    const t = len ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len)) : 0;
    const d = Math.hypot(ax + dx * t, ay + dy * t);
    const cost = d + 0.03 * Math.abs(i - from);
    if (cost < best.cost) best = { next: i, km: w.km[i - 1]! + (w.km[i]! - w.km[i - 1]!) * t, off: Math.max(0, d - 0.3 * Math.sqrt(len)), cost };
  }
  return best;
}

// When the bus is at a stop: from the live times if one of the buses is where this phone is, otherwise by distance
export function arrival(w: Way, at: At, i: number, here: LonLat | null, times: BusTimes, now: number) {
  let best: { at: number; d: number } | undefined;
  for (const l of times[w.stops[i]!.code] ?? []) {
    if (l.no !== w.no || !here) continue;
    for (const t of l.times) {
      const d = t.place ? km(t.place, here) : Infinity;
      if (d < SAME_BUS && t.at > now - 60_000 && (!best || d < best.d)) best = { at: t.at, d };
    }
  }
  return Math.max(now, Math.round(best?.at ?? now + Math.max(0, w.km[i]! - at.km) / PACE));
}

export type Deps = {
  times(cc: string, stops: string[]): Promise<BusTimes>;
  say(ride: Ride | null): void; // to the family
  now(): number;
  later(ms: number, f: () => void): () => void; // returns how to cancel
};
export type Snapshot = { ride: Ride | null; way: Way | null };

export class Rider {
  private s: Snapshot = { ride: null, way: null };
  private listeners = new Set<() => void>();
  private here: Here | null = null;
  private at: At = { next: 1, km: 0 };
  private times: BusTimes = {};
  private told: { ride: Ride; at: number } | null = null;
  private away = 0; // since when off the line; 0: on it
  private further = { km: 0, at: 0 }; // the last time the ride got on
  private over = new Set<number>(); // rides ended here, by when they began: the family may not have heard yet
  private awake = true;
  private round = 0;
  private cancel?: () => void;

  constructor(private d: Deps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private set(s: Snapshot) { this.s = s; for (const f of this.listeners) f(); }

  start(bus: { cc: string; no: string; from: string; off: string | null; on?: number }, w: Way | null) {
    if (this.s.ride) this.over.add(this.s.ride.on);
    this.begin({ ...bus, dir: w?.dir ?? null, on: bus.on ?? this.d.now(), next: null, nextAt: null, left: 0, offAt: null, done: false }, w);
  }
  private begin(ride: Ride, w: Way | null) {
    const now = this.d.now();
    this.at = { next: 1, km: 0 };
    if (w && ride.next) { const i = stopAt(w, ride.next) ?? 1; this.at = { next: i, km: w.km[i - 1]! }; }
    this.times = {}; this.told = null; this.away = 0; this.further = { km: this.at.km, at: now };
    this.set({ ride, way: w });
    if (this.here) this.moved(this.here); else this.work();
    this.again();
  }
  // Got off, or was never on it
  stop() {
    if (!this.s.ride) return;
    this.over.add(this.s.ride.on);
    this.finish();
    this.d.say(null);
  }
  private finish() { this.round++; this.cancel?.(); this.set({ ride: null, way: null }); }

  // What the family's room has of this person: a ride from before the app was closed goes on
  heard(ride: Ride | Riding | undefined, find: (r: Ride) => Way | null) {
    if (!ride || ride.done || this.s.ride) return;
    if (this.over.has(ride.on)) return this.d.say(null);
    const { at: _, ...mine } = ride as Riding;
    this.begin(mine, find(ride));
  }
  // The routes came later than the ride
  know(w: Way | null) {
    const { ride } = this.s;
    if (ride && !this.s.way && w) this.begin({ ...ride, dir: w.dir }, w);
  }
  forget() { this.finish(); this.here = null; this.over.clear(); }

  moved(here: Here) {
    this.here = here;
    const { ride, way: w } = this.s;
    if (!ride || here.acc > 150) return;
    const now = this.d.now();
    if (!w) return;
    const a = along(w, here, this.at.next);
    if (a.off > 0.4 + here.acc / 1000) {
      this.away ||= now;
      if (now - this.away > OFF_LINE) this.stop();
      return;
    }
    this.away = 0;
    this.at = a;
    if (a.km > this.further.km + 0.1) this.further = { km: a.km, at: now };
    else if (now - this.further.at > STUCK) return this.stop();
    // at a stop the next one is the one after it
    const last = stopAt(w, ride.off) ?? w.stops.length - 1;
    if (a.next > last || (a.next >= last && km(here, w.stops[last]!) < AT_STOP)) return this.arrive(w, last);
    if (a.next < last && km(here, w.stops[a.next]!) < AT_STOP) this.at = { next: a.next + 1, km: w.km[a.next]! };
    this.work();
  }
  private arrive(w: Way, last: number) {
    const now = this.d.now();
    const { ride } = this.s;
    this.over.add(ride!.on);
    this.finish();
    this.d.say({ ...ride!, next: w.stops[last]!.code, nextAt: now, left: 0, offAt: now, done: true });
  }

  // Works the ride out afresh, and tells the family if it is news
  private work() {
    const { ride, way: w } = this.s;
    if (!ride) return;
    const now = this.d.now();
    let next = ride;
    if (w) {
      const last = stopAt(w, ride.off);
      const nextAt = arrival(w, this.at, this.at.next, this.here, this.times, now);
      const offAt = last === null ? null : Math.max(nextAt, last === this.at.next ? 0 : arrival(w, this.at, last, this.here, this.times, now));
      next = { ...ride, next: w.stops[this.at.next]!.code, nextAt, left: Math.max(0, (last ?? w.stops.length - 1) - this.at.next), offAt };
      this.set({ ride: next, way: w });
    }
    const t = this.told;
    const moved = (a: number | null, b: number | null) => Math.abs((a ?? 0) - (b ?? 0)) > LATER;
    if (t && now - t.at < SAY && t.ride.next === next.next && !moved(t.ride.nextAt, next.nextAt) && !moved(t.ride.offAt, next.offAt)) return;
    this.told = { ride: next, at: now };
    this.d.say(next);
  }

  // While the app is closed nothing runs between two positions, so each one brings the times up to date too
  async follow(here: Here) {
    this.here = here;
    this.cancel?.();
    await this.look(++this.round, true);
  }
  wake(on: boolean) { if (on !== this.awake) { this.awake = on; this.again(); } }
  private again() {
    this.cancel?.();
    this.round++;
    void this.look(this.round);
  }
  private async look(round: number, once = false) {
    const { ride, way: w } = this.s;
    if (!ride || !(this.awake || once)) return;
    if (w) {
      const codes = [...new Set([w.stops[this.at.next]!.code, ...(stopAt(w, ride.off) ? [ride.off!] : [])])];
      try { this.times = await this.d.times(ride.cc, codes); } catch { this.times = {}; } // then by distance
    }
    if (round !== this.round) return;
    if (this.d.now() - ride.on > 2.9 * 3_600_000) return this.stop();
    if (this.here) this.moved(this.here); else this.work(); // also when nothing moves: that may be the news
    if (once || round !== this.round) return;
    this.cancel = this.d.later(EVERY, () => void this.look(round));
  }
}

// "Tell me at arrival": whose ride, until it is over
export type Waiting = Record<string, number>; // person -> when that ride began
export type News = { person: string; ride: Riding | null }; // null: over without an arrival
export function news(waiting: Waiting, people: { id: string; ride?: Riding }[]): News[] {
  return people.flatMap((p) => {
    const on = waiting[p.id];
    if (on === undefined || (p.ride?.on === on && !p.ride.done)) return [];
    return [{ person: p.id, ride: p.ride?.on === on ? p.ride : null }];
  });
}
