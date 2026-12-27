// Buses on this phone: the stops of a country, the times at the stops being looked at, and the saved stops.
// Everything it touches (network, storage, clock) comes in through Deps, so it is tested in Node (test/bus.test.ts).
import { BUS_PLANNED, BUS_ROADS, BUS_STOPS_AT_ONCE, type BusOff, type LonLat, type BusLine, type BusRoute, type BusStop, type BusTimes, type TrainAlert } from '@zia/shared';
import type { Trains } from '../roads/net.ts';
import { LOOK, Plans } from './plans.ts';
import { road } from './timetable.ts';

export type Deps = {
  api<T>(path: string): Promise<T>;
  bytes(path: string, max: number): Promise<Uint8Array>;
  load(name: string): Promise<string | null>;
  save(name: string, text: string): Promise<void>;
  now(): number;
  later(ms: number, f: () => void): () => void; // returns how to cancel
};
export type Times = { lines: BusLine[]; at: number }; // at: when they came
export type Snapshot = {
  cc: string | null;
  stops: BusStop[]; // of this country
  stopsFailed: string | null; // why there are none
  routes: BusRoute[] | null; // fetched when first needed
  routesFailed: boolean;
  times: Record<string, Times>;
  failed: string | null; // why the last look at the times failed
  saved: string[]; // stop codes in this country
  picked: string | null; // the stop that is open
  planned: boolean; // stops and lines come from files on this phone
  asks: boolean; // a service tells the times, and there is no timetable
  nobody: boolean; // no timetable covers the place looked at
  off: BusOff | null; // an admin turned bus times off there
};

const WEEK = 7 * 86_400_000;
const EVERY = 20_000;
const why = (e: unknown) => (e as Error).message || 'Something went wrong.';

export type Roads = Record<string, string[]>; // the ways of each line, encoded (zia-maps: bus/lines.py)
// Each route gets the way of its number that begins and ends nearest to its own first and last stop
export function withRoads(routes: BusRoute[], stops: BusStop[], roads: Roads) {
  const at = new Map(stops.map((x) => [x.code, x]));
  const km = (a: LonLat, b: LonLat) => Math.hypot(a.lon - b.lon, a.lat - b.lat) * 111;
  for (const r of routes) {
    const [first, last] = [at.get(r.stops[0]!), at.get(r.stops.at(-1)!)];
    if (!first || !last || !Object.hasOwn(roads, r.no)) continue;
    let best = 1; // km, both ends together
    for (const w of roads[r.no]!) {
      const points = road(w);
      const off = points.length > 1 ? km(points[0]!, first) + km(points.at(-1)!, last) : Infinity;
      if (off < best) { best = off; r.road = w; }
    }
  }
}

export class Bus {
  private s: Snapshot = { cc: null, stops: [], stopsFailed: null, routes: null, routesFailed: false, times: {}, failed: null, saved: [], picked: null, planned: false, asks: true, nobody: false, off: null };
  private listeners = new Set<() => void>();
  private watched: string[] = [];
  private round = 0; // counts changes of what is watched; answers to an earlier question are kept but start nothing
  private cancel?: () => void;
  private awake = true;
  private opening?: Promise<void>;
  private plans?: Plans;
  private at?: LonLat;

  constructor(private d: Deps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private set(p: Partial<Snapshot>) { this.s = { ...this.s, ...p }; for (const f of this.listeners) f(); }

  // The stops of a country: from this phone, and once a week afresh
  open(cc: string) {
    if (this.s.cc === cc && (this.opening || this.s.stops.length)) return this.opening ?? Promise.resolve();
    if (this.s.cc === cc && this.s.off && !this.plans) return this.check();
    if (this.s.cc !== cc) {
      const planned = BUS_PLANNED.includes(cc);
      this.plans = planned ? new Plans(cc, this.d) : undefined;
      this.set({ cc, stops: [], routes: null, times: {}, saved: [], picked: null, planned, asks: !planned, nobody: false, off: null });
      this.asked = -Infinity;
    }
    this.set({ stopsFailed: null });
    const mine = this.read(cc).finally(() => { if (this.opening === mine) this.opening = undefined; });
    return (this.opening = mine);
  }
  private async read(cc: string) {
    const [kept, saved] = await Promise.all([this.json<{ at: number; stops: BusStop[] }>(`stops-${cc}`), this.json<string[]>(`saved-${cc}`)]);
    if (this.s.cc !== cc) return;
    if (this.plans) { this.set({ saved: Array.isArray(saved) ? saved : [] }); return this.cover(true); }
    this.set({ saved: Array.isArray(saved) ? saved : [], stops: this.s.off ? [] : kept?.stops ?? [] });
    void this.check();
    if (kept?.stops && this.d.now() - kept.at < WEEK) return;
    try {
      const stops: BusStop[] = [];
      for (let page = 0; page < 100; page++) {
        const more = await this.d.api<BusStop[]>(`/bus/${cc}/stops/${page}`);
        if (!more.length) break;
        stops.push(...more);
      }
      if (this.s.cc !== cc || !stops.length || this.s.off) return;
      this.set({ stops });
      await this.d.save(`stops-${cc}`, JSON.stringify({ at: this.d.now(), stops })).catch(() => undefined); // full phone: ask again next time
    } catch (e) {
      if (this.s.cc === cc && !this.s.stops.length) this.set({ stopsFailed: why(e) }); // last week's stops are still good
    }
  }
  // Where someone looks: a country has many timetables, and a phone fetches those of the places it is shown
  around(at: LonLat) { this.at = at; if (!this.opening) void (this.plans ? this.cover() : this.check()); }
  // Is this country turned off? Where the stops come in files, their list says so
  private asked = -Infinity;
  private async check() {
    const { cc } = this.s;
    if (!cc || this.plans || this.d.now() - this.asked < LOOK) return;
    this.asked = this.d.now();
    const got = await this.d.api<{ off: BusOff | null }>(`/bus/${cc}/off`).catch(() => null); // no connection: as it was
    if (!got || this.s.cc !== cc || !got.off === !this.s.off) return;
    if (got.off) return this.set({ off: got.off, stops: [], routes: null, times: {} });
    this.set({ off: null });
    void this.open(cc);
  }
  private async cover(again = false) {
    const [plans, at] = [this.plans, this.at];
    if (!plans || !at) return;
    try {
      const { covered, news, off } = await plans.near(at, again);
      if (this.plans !== plans) return;
      if (news) this.set({ stops: plans.stops, routes: plans.routes, asks: plans.asks });
      if (this.at === at && (this.s.nobody === covered || this.s.stopsFailed || off?.place !== this.s.off?.place || off?.why !== this.s.off?.why)) this.set({ nobody: !covered, stopsFailed: null, off });
      if (news) this.again();
    } catch (e) { if (this.plans === plans && this.at === at) this.set({ nobody: false, stopsFailed: why(e) }); }
  }
  // Where the buses of this country go. Some 100 kB, so only for someone who wants to know, and once a week.
  private routing?: Promise<void>;
  route() {
    const { cc, routes } = this.s;
    if (this.plans) return this.cover();
    if (!cc || routes || this.s.off || this.routing) return this.routing ?? Promise.resolve();
    this.set({ routesFailed: false });
    const mine = this.readRoutes(cc).finally(() => { if (this.routing === mine) this.routing = undefined; });
    return (this.routing = mine);
  }
  private async readRoutes(cc: string) {
    const kept = await this.json<{ at: number; routes: BusRoute[] }>(`routes-${cc}`);
    if (this.s.cc !== cc) return;
    if (kept?.routes) this.set({ routes: kept.routes });
    // without any road: kept before there were roads, or they could not be reached. Asked again the next day.
    if (kept?.routes && this.d.now() - kept.at < (!BUS_ROADS.includes(cc) || kept.routes.some((r) => r.road) ? WEEK : WEEK / 7)) return;
    try {
      const routes: BusRoute[] = [];
      for (let page = 0; page < 100; page++) {
        const more = await this.d.api<BusRoute[]>(`/bus/${cc}/routes/${page}`);
        if (!more.length) break;
        const last = routes.at(-1);
        const cut = last?.no === more[0]!.no && last.dir === more[0]!.dir; // the page before ended inside this route
        if (cut) last.stops.push(...more.shift()!.stops);
        routes.push(...more);
      }
      const roads = BUS_ROADS.includes(cc) ? await this.roads(cc).catch(() => null) : null; // without them the stops still help
      if (this.s.cc !== cc || !routes.length) return;
      if (roads) withRoads(routes, this.s.stops, roads);
      this.set({ routes });
      await this.d.save(`routes-${cc}`, JSON.stringify({ at: this.d.now(), routes })).catch(() => undefined);
    } catch { if (this.s.cc === cc && !this.s.routes) this.set({ routesFailed: true }); }
  }
  // The train lines there, from the same release as the roads of the buses; kept for a week. Null: none are known
  private lines?: { cc: string; trains: Promise<Trains | null> };
  trains(cc: string): Promise<Trains | null> {
    if (!BUS_ROADS.includes(cc)) return Promise.resolve(null);
    if (this.lines?.cc !== cc) {
      const trains = this.readTrains(cc).catch(() => null);
      this.lines = { cc, trains };
      void trains.then((t) => { if (!t && this.lines?.trains === trains) this.lines = undefined; }); // asked again the next time
    }
    return this.lines!.trains;
  }
  // Where no trains run now. It asks about all lines at once, so nobody learns which one matters. Undefined: could not be asked
  private told?: { cc: string; at: number; alert: Promise<TrainAlert | null | undefined> };
  alert(cc: string): Promise<TrainAlert | null | undefined> {
    if (!BUS_ROADS.includes(cc)) return Promise.resolve(null);
    if (this.told?.cc !== cc || this.d.now() - this.told.at > 60_000) {
      this.told = { cc, at: this.d.now(), alert: this.d.api<{ alert: TrainAlert | null }>(`/bus/${cc}/trains`).then((r) => r.alert, () => undefined) };
    }
    return this.told.alert;
  }
  private async readTrains(cc: string) {
    const kept = await this.json<{ at: number; trains: Trains }>(`trains-${cc}`);
    if (kept?.trains && this.d.now() - kept.at < WEEK) return kept.trains;
    try {
      const { version, areas } = await this.d.api<{ version: string; areas: { name: string; file: string }[] }>(`/bus/${cc}/plan`);
      const area = areas.find((a) => a.name === 'trains');
      const trains = area && JSON.parse(new TextDecoder().decode(await this.d.bytes(`/bus/${cc}/plan/${version}/${area.file}`, 4 * 1024 * 1024))) as Trains;
      if (trains?.format !== 1) return kept?.trains ?? null;
      await this.d.save(`trains-${cc}`, JSON.stringify({ at: this.d.now(), trains })).catch(() => undefined);
      return trains;
    } catch (e) { if (kept?.trains) return kept.trains; throw e; }
  }
  private async roads(cc: string) {
    const { version, areas } = await this.d.api<{ version: string; areas: { file: string }[] }>(`/bus/${cc}/plan`);
    if (!areas[0]) return null;
    const got = JSON.parse(new TextDecoder().decode(await this.d.bytes(`/bus/${cc}/plan/${version}/${areas[0].file}`, 16 * 1024 * 1024))) as { format: number; roads: Roads };
    return got.format === 1 ? got.roads : null;
  }
  private async json<T>(name: string): Promise<T | null> {
    try { return JSON.parse((await this.d.load(name)) ?? 'null') as T | null; } catch { return null; }
  }

  // Keep the times of these stops fresh, until told otherwise
  watch(codes: string[]) {
    const want = codes.slice(0, BUS_STOPS_AT_ONCE);
    if (want.join() === this.watched.join()) return;
    this.watched = want;
    this.again();
  }
  // Nobody is looking while the app is in the background
  wake(on: boolean) { if (on !== this.awake) { this.awake = on; this.again(); } }
  again() {
    this.cancel?.();
    this.cancel = undefined;
    this.round++;
    this.set({ failed: null });
    void this.look(this.round);
  }
  private async look(round: number) {
    const { cc } = this.s;
    if (!cc || !this.watched.length || !this.awake) return;
    void (this.plans ? this.cover() : this.check());
    let failed: string | null = null;
    try {
      const got = await this.timesOf(cc, this.watched);
      if (this.s.cc !== cc) return;
      const at = this.d.now();
      if (this.s.asks && this.watched.some((k) => !got[k])) failed = 'The bus service is not answering. Try again in a moment.';
      this.set({ times: { ...this.s.times, ...Object.fromEntries(Object.entries(got).map(([k, lines]) => [k, { lines, at }])) } });
    } catch (e) { failed = why(e); }
    if (round !== this.round) return;
    this.set({ failed });
    this.cancel = this.d.later(EVERY, () => void this.look(round));
  }

  timesOf(cc: string, codes: string[]): Promise<BusTimes> {
    return this.plans && cc === this.s.cc ? this.plans.times(codes) : this.d.api<BusTimes>(`/bus/${cc}/times/${codes.join()}`);
  }

  // When a bus leaves by the timetable on this phone, at a time still to come; undefined: there is none to look in
  planned(code: string, no: string, to: string, ready: number) { return this.plans?.leaves(code, no, to, ready); }

  pick(code: string | null) { this.set({ picked: code }); }

  save(code: string) {
    const { cc, saved } = this.s;
    if (!cc) return;
    const now = saved.includes(code) ? saved.filter((c) => c !== code) : [...saved, code];
    this.set({ saved: now });
    void this.d.save(`saved-${cc}`, JSON.stringify(now)).catch(() => undefined);
  }
}
