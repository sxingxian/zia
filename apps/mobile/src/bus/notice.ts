// "Are you on bus 14?": works out by itself which bus this phone is moving with. Everything happens on the phone: only the
// positions of the last minutes are kept, in memory, and nobody hears of any of it before a ride starts (ride.ts).
// Tested in Node (test/notice.test.ts).
//
// Someone stood near a stop and now moves as fast as a vehicle: then every bus of that stop is a candidate. The ones whose
// line the phone leaves fall away, and so do those whose buses are known to be elsewhere, until one is left.
import { BUS_STOPS_AT_ONCE, type BusRoute, type BusStop, type BusTimes, type LonLat } from '@zia/shared';
import { km } from '../maps/pack.ts';
import { along, way, type Here, type Way } from './ride.ts';
import { road } from './timetable.ts';

const KEPT = 8 * 60_000; // of the trail
const STEP = 4_000; // positions closer together than this say nothing new
const ROUGH = 80; // metres: a worse position is not looked at
const SLOW = 2; // m/s: standing or walking
const FAST = 5;
const AT_STOP = 0.07; // km
const OFF = 0.12; // km from the line
const WITH = 0.6; // km between this phone and where its bus was a moment ago
const ELSEWHERE = 1.5;
const LOOK = 25_000;
const RESTS = 6 * 60_000; // no longer moving on for so long: no longer on it
const QUIET = 30 * 60_000; // after "Not on it"

// way.stops[0]: where they got on; on: when. sure: a bus of this line was with them all along. open: it will not get surer,
// as a car can drive the same road, or two buses go together
export type Found = { cc: string; way: Way; on: number; sure: boolean; open: boolean };
export type Data = { cc: string; stops: BusStop[]; routes: BusRoute[] };
export type Deps = {
  data(here: LonLat): Data | null; // null: not here yet, and being fetched if it can be
  times(cc: string, stops: string[]): Promise<BusTimes>;
  now(): number;
};
type Fix = Here & { at: number };
type Try = { way: Way; line: LonLat[] | null; next: number; km: number; strikes: number; halts: Set<number>; near: number[]; apart: number; none: number }; // near: km, each time its bus was here; apart, none: when it was not

export class Noticer {
  private trail: Fix[] = [];
  private tries: Try[] = [];
  private cc = '';
  private on = 0; // when they left the stop
  private went = 0; // km since
  private got = 0; // when they last got on
  private after = 0; // what came before is used up
  private quiet = 0; // until when
  private looked = 0;
  private seen?: Here; // the last position of any kind
  private found: Found | null = null;
  private listeners = new Set<() => void>();

  constructor(private d: Deps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.found;
  private set(f: Found | null) { if (f !== this.found) { this.found = f; for (const l of this.listeners) l(); } }

  // "Not on it", or they ended the ride by hand: no more questions for a while
  no() { this.drop(); this.quiet = this.d.now() + QUIET; }
  // A ride began, or this phone may not look
  drop() { this.tries = []; this.trail = []; this.after = this.d.now(); this.set(null); }
  forget() { this.drop(); this.quiet = 0; }
  // Got off without an answer: the question goes away by itself
  check() { if (this.tries.length && this.d.now() - this.got > RESTS) this.lose(); }
  private lose() { this.tries = []; this.after = this.d.now(); this.set(null); }

  moved(here: Here) {
    const now = this.d.now();
    // too rough to follow, but still on the way
    if (this.seen && here.acc > ROUGH && km(this.seen, here) * 1000 > this.seen.acc + here.acc) this.got = now;
    this.seen = here;
    this.check();
    const last = this.trail.at(-1);
    if (now < this.quiet || here.acc > ROUGH || (last && now - last.at < STEP)) return;
    const fix = { ...here, at: now };
    this.trail.push(fix);
    // the last one before stays: someone who waits sends nothing
    while (this.trail.length > 2 && now - this.trail[1]!.at > KEPT) this.trail.shift();
    if (this.tries.length) this.follow(fix, last!); else if (this.fast(fix)) this.begin(fix);
    if (this.tries.length) this.decide();
  }

  private fast(fix: Fix) {
    return this.trail.some((p) => { const s = (fix.at - p.at) / 1000; return s >= 15 && s <= 60 && (km(p, fix) * 1000) / s >= FAST; });
  }
  // They move like a vehicle: at which stop were they last standing?
  private begin(fix: Fix) {
    const data = this.d.data(fix);
    if (!data) return;
    for (let i = this.trail.length - 1; i > 0; i--) {
      const [a, b] = [this.trail[i - 1]!, this.trail[i]!];
      if (b.at < this.after) return;
      if (!slow(a, b)) continue;
      const near = data.stops.filter((s) => Math.abs(s.lat - a.lat) < 0.002 && km(s, a) < AT_STOP).sort((x, y) => km(x, a) - km(y, a));
      if (!near.length) continue;
      const seen = new Set<string>();
      this.tries = near.flatMap((s) => data.routes.flatMap((r): Try[] => {
        const key = `${r.no}\n${r.dir}`;
        if (seen.has(key) || !r.stops.slice(0, -1).includes(s.code)) return [];
        const w = way([r], data.stops, r, s.code);
        if (!w) return [];
        seen.add(key);
        return [{ way: w, line: w.road ? road(w.road) : null, next: 1, km: 0, strikes: 0, halts: new Set(), near: [], apart: 0, none: 0 }];
      }));
      if (!this.tries.length) continue;
      this.cc = data.cc;
      this.on = b.at; this.went = 0; this.got = fix.at; this.looked = 0;
      for (let k = i; k < this.trail.length && this.tries.length; k++) this.follow(this.trail[k]!, this.trail[k - 1]!);
      return;
    }
  }

  private follow(fix: Fix, before: Fix) {
    const step = km(before, fix);
    const waits = slow(before, fix);
    this.went += step;
    if (!waits) this.got = fix.at;
    this.tries = this.tries.filter((c) => {
      const a = along(c.way, fix, c.next);
      const off = c.line ? Math.min(...c.line.slice(1).map((q, i) => gap(fix, c.line![i]!, q))) : a.off;
      if (off > OFF + fix.acc / 1000) return ++c.strikes < 3; // one or two may be the satellites
      c.strikes = 0;
      c.next = a.next; c.km = a.km;
      if (waits) c.way.stops.forEach((s, i) => { if (i && km(s, before) < AT_STOP) c.halts.add(i); });
      return this.went < 0.8 || c.km > this.went * 0.5; // the other way, or to and fro
    });
    if (!this.tries.length) this.lose();
  }

  private decide() {
    if (this.went > 0.4) void this.look();
    if (this.went < 1 || this.d.now() - this.on < 90_000) return;
    // one of each number: of its ways, the one that fits best
    const by = new Map<string, Try>();
    const mean = (c: Try) => c.near.reduce((s, x) => s + x, 0) / (c.near.length || 1);
    for (const c of this.tries) { const o = by.get(c.way.no); if (!o || c.strikes < o.strikes || (c.strikes === o.strikes && mean(c) < mean(o) && c.near.length)) by.set(c.way.no, c); }
    const all = [...by.values()];
    const seen = all.filter((c) => c.near.length >= 2 && c.near.length > 2 * c.apart).sort((a, b) => mean(a) - mean(b));
    const [best, next] = seen;
    if (best) {
      const alone = !next || mean(next) > mean(best) + 0.15;
      const sure = alone && this.went > 2 && best.near.length >= 6 && !best.apart && best.halts.size > 1; // a car can be near a bus for a while
      if (alone || this.went > 2.5) this.tell(best, sure, !sure && this.went > 5);
    } else if (all.length === 1 && !all[0]!.apart && !all[0]!.near.length && all[0]!.halts.size > 1) { // only a timetable: the line alone has to tell
      if (this.went > 1.5) this.tell(all[0]!, false, true);
    } else if (this.found) this.set(null);
  }
  private tell(c: Try, sure: boolean, open: boolean) {
    const f = this.found;
    if (f?.way === c.way && (f.sure || (!sure && f.open === open))) return;
    this.set({ cc: this.cc, way: c.way, on: this.on, sure, open });
  }

  // Where the buses of the candidates are, as far as anyone knows
  private async look() {
    const now = this.d.now();
    if (now - this.looked < LOOK) return;
    this.looked = now;
    const { tries, on } = this;
    const count = new Map<string, number>();
    for (const c of tries) { const k = c.way.stops[c.next]!.code; count.set(k, (count.get(k) ?? 0) + 1); }
    const codes = [...count].sort((a, b) => b[1] - a[1]).slice(0, BUS_STOPS_AT_ONCE).map(([k]) => k);
    const asked = tries.map((c) => [c, c.way.stops[c.next]!.code] as const);
    let times: BusTimes;
    try { times = await this.d.times(this.cc, codes); } catch { return; } // then the line alone has to tell
    const here = this.trail.at(-1);
    if (this.on !== on || !this.tries.length || !here) return;
    for (const [c, code] of asked) {
      const places = (times[code] ?? []).filter((l) => l.no === c.way.no).flatMap((l) => l.times.flatMap((t) => (t.place ? [km(t.place, here) + (l.to === c.way.stops.at(-1)!.code ? 0 : 0.05)] : [])));
      if (!places.length) continue;
      const d = Math.min(...places);
      if (d < WITH) c.near.push(d); else c.apart++;
      if (d > ELSEWHERE) c.none++;
    }
    this.tries = this.tries.filter((c) => c.none < 2 || c.near.length > c.none);
    if (this.tries.length) this.decide(); else this.lose();
  }
}

const slow = (a: Fix, b: Fix) => (km(a, b) * 1000) / Math.max(1, (b.at - a.at) / 1000) < SLOW;
// km from a straight piece of road
function gap(p: LonLat, a: LonLat, b: LonLat) {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
  const [ax, ay, dx, dy] = [(a.lon - p.lon) * kx, (a.lat - p.lat) * 111.32, (b.lon - a.lon) * kx, (b.lat - a.lat) * 111.32];
  const n = dx * dx + dy * dy;
  const t = n ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / n)) : 0;
  return Math.hypot(ax + dx * t, ay + dy * t);
}
