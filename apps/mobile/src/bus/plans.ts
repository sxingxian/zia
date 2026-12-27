// The timetables of a country on this phone. The country is cut into the areas of its bus companies; only those
// around the places someone looks at are fetched, and they stay here for use without a connection.
import type { BusLine, BusOff, BusRoute, BusStop, BusTimes, LonLat } from '@zia/shared';
import type { Deps } from './bus.ts';
import { vehicles, type Vehicle } from './feed.ts';
import { km } from '../maps/pack.ts';
import { board, covers, fnv1a, type Timetable } from './timetable.ts';

type Area = { name: string; file: string; box: Timetable['box']; live: boolean; times?: boolean; bytes: number; off?: BusOff }; // off: an admin turned it off. // live: its buses send their positions; times: no timetable, a service tells the times
type Index = { version: string; areas: Area[] };
type Loaded = { area: Area; version: string; t: Timetable };

export const LOOK = 5 * 60_000; // for a newer list, which also says what is turned off
const AGAIN = 60_000; // after a failure
const MOST = 32 * 1024 * 1024;
const FEED = 4 * 1024 * 1024;
const SAME_END = 0.6; // km: two companies that run one line stop at their own signs at its end

// Numbers of stops are only unique within one company. The hash is the same on every phone, and short enough to send.
export const codeOf = (area: string, id: string) => String(fnv1a(`${area}:${id}`));
const plainNo = (no: string) => no.replace(/[^A-Za-z0-9-]/g, '').slice(0, 10);

export class Plans {
  stops: BusStop[] = [];
  routes: BusRoute[] | null = null; // null: no area is here yet
  private index?: { at: number; index: Index };
  private have = new Map<string, Loaded>();
  private where = new Map<string, [area: string, id: string]>(); // by code
  private codes = new Map<string, string>(); // by area and place in its list
  private tried = new Map<string, number>();
  private coming = new Map<string, Promise<unknown>>();

  constructor(private cc: string, private d: Deps) {}

  // Fetches what covers this place. news: there are more stops than before
  async near(at: LonLat, again = false): Promise<{ covered: boolean; news: boolean; off: BusOff | null }> {
    if (again) this.tried.clear();
    const { index } = await this.once('index', () => this.readIndex());
    const all = index.areas.filter((a) => covers(a, at));
    const here = all.filter((a) => !a.off);
    const gone = this.drop(index.areas.filter((a) => a.off));
    const before = this.have.size;
    const failed: unknown[] = [];
    await Promise.all(here.map((a) => this.have.has(a.name) || this.once(a.name, () => this.read(a, index.version)).catch((e: unknown) => failed.push(e))));
    if (failed.length && !here.some((a) => this.have.has(a.name))) throw failed[0];
    return { covered: all.length > 0, news: gone || this.have.size > before, off: here.length ? null : all[0]?.off ?? null };
  }
  // What was turned off is not shown any more; its file stays for when it is on again
  private drop(areas: Area[]) {
    if (!areas.some((a) => this.have.has(a.name))) return false;
    for (const a of areas) this.have.delete(a.name);
    const left = [...this.have.values()];
    this.stops = []; this.routes = null; this.have.clear(); this.where.clear(); this.codes.clear();
    for (const { area, version, t } of left) this.add(area, version, t);
    return true;
  }
  private once<T>(name: string, f: () => Promise<T>): Promise<T> {
    const now = this.coming.get(name) as Promise<T> | undefined;
    if (now) return now;
    const p = f().finally(() => this.coming.delete(name));
    this.coming.set(name, p);
    return p;
  }
  private async json<T>(name: string): Promise<T | null> {
    try { return JSON.parse((await this.d.load(name)) ?? 'null') as T | null; } catch { return null; }
  }
  private async readIndex() {
    this.index ??= (await this.json<{ at: number; index: Index }>(`plan-${this.cc}`)) ?? undefined;
    if (this.index && (this.d.now() - this.index.at < LOOK || !this.may('index'))) return this.index;
    try {
      const index = await this.d.api<Index>(`/bus/${this.cc}/plan`);
      this.index = { at: this.d.now(), index };
      await this.d.save(`plan-${this.cc}`, JSON.stringify(this.index)).catch(() => undefined);
    } catch (e) { this.tried.set('index', this.d.now()); if (!this.index) throw e; } // the old one still says what is where
    return this.index!;
  }
  private may = (name: string) => this.d.now() - (this.tried.get(name) ?? -Infinity) >= AGAIN;
  private async read(area: Area, version: string) {
    const name = `plan-${this.cc}-${area.name}`;
    const kept = await this.json<{ version: string; t: Timetable }>(name);
    if (kept?.version === version || !this.may(area.name)) {
      if (!kept) throw new Error('The timetable can’t be reached. Try again in a moment.');
      return this.add(area, kept.version, kept.t);
    }
    try {
      const text = new TextDecoder().decode(await this.d.bytes(`/bus/${this.cc}/plan/${version}/${area.file}`, MOST));
      const t = JSON.parse(text) as Timetable;
      if (t.format !== 1) throw new Error('Update Zia to see bus times here.');
      this.add(area, version, t);
      await this.d.save(name, `{"version":${JSON.stringify(version)},"t":${text}}`).catch(() => undefined); // full phone: ask again next time
    } catch (e) {
      this.tried.set(area.name, this.d.now());
      if (!kept) throw e;
      this.add(area, kept.version, kept.t); // last week's is better than none
    }
  }
  private add(area: Area, version: string, t: Timetable) {
    t.lines = t.lines.map((l) => ({ ...l, no: plainNo(l.no) || '-' }));
    this.have.set(area.name, { area, version, t });
    const codes = t.stops.map(([id]) => codeOf(area.name, area.times ? id.split(/[+.]/)[0]! : id)); // a stop of several companies or signs keeps its code when a later one changes
    this.stops = [...this.stops, ...t.stops.map(([id, name, lon, lat, sign], i) => { this.where.set(codes[i]!, [area.name, id]); return { code: codes[i]!, name, road: sign ? `Stop ${sign}` : '', lon: lon / 1e5, lat: lat / 1e5 }; })];
    codes.forEach((code, i) => this.codes.set(`${area.name}:${i}`, code));
    const dirs = new Map<string, number>();
    this.routes = [...(this.routes ?? []), ...t.lines.map((l) => {
      const dir = Math.min(99, (dirs.get(l.no) ?? 0) + 1);
      dirs.set(l.no, dir);
      return { no: l.no, dir, stops: l.stops.map((i) => codes[i]!), ...(l.shape && { road: l.shape }) };
    })];
  }

  get asks() { return [...this.have.values()].some((h) => h.area.times); }

  // The next one of a line as planned, from a moment on; undefined where a service tells the times instead
  leaves(code: string, no: string, to: string, from: number): number | null | undefined {
    const [area, id] = this.where.get(code) ?? [];
    const has = area && this.have.get(area);
    if (!has || has.area.times) return undefined;
    const its = board(has.t, id!, from).find((l) => l.no === no && codeOf(area, l.to) === to);
    return its?.times.find((t) => t.at >= from)?.at ?? null;
  }

  // With a timetable it always answers: without the positions of the buses, with the times as planned
  async times(codes: string[]): Promise<BusTimes> {
    const all = codes.flatMap((code) => { const w = this.where.get(code); return w ? [{ code, area: w[0], id: w[1] }] : []; });
    const [told, asked] = [all.filter((a) => this.have.get(a.area)!.area.times), all.filter((a) => !this.have.get(a.area)!.area.times)];
    return { ...(told.length ? await this.ask(told) : {}), ...(await this.plan(asked)) };
  }
  // The service calls a line "K1A:O:1"; the file says where that one ends
  private async ask(stops: { code: string; area: string; id: string }[]): Promise<BusTimes> {
    const got = await this.d.api<BusTimes>(`/bus/${this.cc}/times/${[...new Set(stops.flatMap((s) => s.id.split('+')))].join()}`);
    return Object.fromEntries(stops.flatMap(({ code, area, id }) => {
      const { t } = this.have.get(area)!;
      const answers = id.split('+').flatMap((i) => got[i] ?? []);
      if (!id.split('+').some((i) => got[i])) return []; // nobody answered for this stop
      const at = t.stops.findIndex((s) => s[0] === id);
      const place = (i: number) => ({ lon: t.stops[i]![2] / 1e5, lat: t.stops[i]![3] / 1e5 });
      const lines: (BusLine & { end?: number })[] = [];
      for (const l of answers) {
        const same = t.lines.filter((x) => x.route === l.to || (l.to.endsWith(':') && x.route.startsWith(l.to))); // New Lantao Bus does not say which way, London not which of several ways
        const on = same.find((x) => x.stops.slice(0, -1).includes(at));
        if (same.length && !on) continue; // it ends here
        const no = on?.no ?? plainNo(l.no); // of a minibus only the file knows it
        if (!no) continue;
        const end = on?.stops.at(-1);
        const line = lines.find((x) => x.no === no && x.says === l.says && (x.end === end || (x.end !== undefined && end !== undefined && km(place(x.end), place(end)) < SAME_END)));
        if (line) line.times = [...line.times, ...l.times].sort((x, y) => x.at - y.at).slice(0, 3);
        else lines.push({ no, to: end === undefined ? '' : this.codes.get(`${area}:${end}`)!, ...(l.says && { says: l.says }), times: l.times, end });
      }
      return [[code, lines.map(({ end: _, ...l }) => l)] as const];
    }));
  }
  private async plan(asked: { code: string; area: string; id: string }[]): Promise<BusTimes> {
    const feeds = new Map<string, Vehicle[]>();
    await Promise.all([...new Set(asked.map((a) => a.area))].map(async (name) => {
      if (!this.have.get(name)!.area.live) return;
      try { feeds.set(name, vehicles(await this.d.bytes(`/bus/${this.cc}/live/${name}`, FEED))); } catch { /* as planned */ }
    }));
    const now = this.d.now();
    return Object.fromEntries(asked.map(({ code, area, id }) => [code, board(this.have.get(area)!.t, id, now, feeds.get(area)).map((l) => ({ ...l, to: codeOf(area, l.to) }))]));
  }
}
