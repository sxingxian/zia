// The timetables of a country on this phone. The country is cut into the areas of its bus companies; only those
// around the places someone looks at are fetched, and they stay here for use without a connection.
import type { BusRoute, BusStop, BusTimes, LonLat } from '@zia/shared';
import type { Deps } from './bus.ts';
import { vehicles, type Vehicle } from './feed.ts';
import { board, covers, fnv1a, type Timetable } from './timetable.ts';

type Area = { name: string; file: string; box: Timetable['box']; live: boolean; bytes: number }; // live: its buses send their positions
type Index = { version: string; areas: Area[] };
type Loaded = { area: Area; version: string; t: Timetable };

const DAY = 86_400_000;
const AGAIN = 60_000; // after a failure
const MOST = 32 * 1024 * 1024;
const FEED = 4 * 1024 * 1024;

// Numbers of stops are only unique within one company. The hash is the same on every phone, and short enough to send.
export const codeOf = (area: string, id: string) => String(fnv1a(`${area}:${id}`));
const plainNo = (no: string) => no.replace(/[^A-Za-z0-9-]/g, '').slice(0, 10);

export class Plans {
  stops: BusStop[] = [];
  routes: BusRoute[] | null = null; // null: no area is here yet
  private index?: { at: number; index: Index };
  private have = new Map<string, Loaded>();
  private where = new Map<string, [area: string, id: string]>(); // by code
  private tried = new Map<string, number>();
  private coming = new Map<string, Promise<unknown>>();

  constructor(private cc: string, private d: Deps) {}

  // Fetches what covers this place. news: there are more stops than before
  async near(at: LonLat, again = false): Promise<{ covered: boolean; news: boolean }> {
    if (again) this.tried.clear();
    const { index } = await this.once('index', () => this.readIndex());
    const here = index.areas.filter((a) => covers(a, at));
    const before = this.have.size;
    const failed: unknown[] = [];
    await Promise.all(here.map((a) => this.have.has(a.name) || this.once(a.name, () => this.read(a, index.version)).catch((e: unknown) => failed.push(e))));
    if (failed.length && !here.some((a) => this.have.has(a.name))) throw failed[0];
    return { covered: here.length > 0, news: this.have.size > before };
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
    if (this.index && (this.d.now() - this.index.at < DAY || !this.may('index'))) return this.index;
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
    const codes = t.stops.map(([id]) => codeOf(area.name, id));
    this.stops = [...this.stops, ...t.stops.map(([id, name, lon, lat, sign], i) => { this.where.set(codes[i]!, [area.name, id]); return { code: codes[i]!, name, road: sign ? `Stop ${sign}` : '', lon: lon / 1e5, lat: lat / 1e5 }; })];
    const dirs = new Map<string, number>();
    this.routes = [...(this.routes ?? []), ...t.lines.map((l) => {
      const dir = Math.min(99, (dirs.get(l.no) ?? 0) + 1);
      dirs.set(l.no, dir);
      return { no: l.no, dir, stops: l.stops.map((i) => codes[i]!), ...(l.shape && { road: l.shape }) };
    })];
  }

  // Always answers: without the positions of the buses, with the times as planned
  async times(codes: string[]): Promise<BusTimes> {
    const asked = codes.flatMap((code) => { const w = this.where.get(code); return w ? [{ code, area: w[0], id: w[1] }] : []; });
    const feeds = new Map<string, Vehicle[]>();
    await Promise.all([...new Set(asked.map((a) => a.area))].map(async (name) => {
      if (!this.have.get(name)!.area.live) return;
      try { feeds.set(name, vehicles(await this.d.bytes(`/bus/${this.cc}/live/${name}`, FEED))); } catch { /* as planned */ }
    }));
    const now = this.d.now();
    return Object.fromEntries(asked.map(({ code, area, id }) => [code, board(this.have.get(area)!.t, id, now, feeds.get(area)).map((l) => ({ ...l, to: codeOf(area, l.to) }))]));
  }
}
