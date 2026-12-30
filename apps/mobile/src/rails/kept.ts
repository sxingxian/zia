// The lines of a country on this phone: fetched whole, so nobody learns which station someone looks at, and kept for as long as
// there is no newer file. Without internet what is kept is used. Tested in Node with everything of the phone made up.
import type { LonLat, Rails as Which } from '@zia/shared';
import type { Halls } from './halls.ts';
import type { Rails } from './rails.ts';
import type { Times } from './times.ts';

const DAY = 24 * 3600_000;
const MOST = 16 * 1024 * 1024;
export type Saved = LonLat & { cc: string; name: string };
export type State = { cc: string | null; rails: Rails | null; times: Times | null; halls: Halls | null; failed: boolean; none: boolean; on: boolean; saved: Saved[]; picked: Saved | null }; // times, halls: the timetables and the plans of the stations, once one was opened; none: no lines in this country
export type Deps = {
  api<T>(path: string): Promise<T>;
  bytes(path: string, max: number): Promise<Uint8Array>;
  load(name: string): Promise<string | null>;
  save(name: string, text: string): Promise<void>;
  now(): number;
};

export const codeOf = (cc: string) => cc.slice(0, 2); // the United States have one file for all states

export class Kept {
  private s: State = { cc: null, rails: null, times: null, halls: null, failed: false, none: false, on: false, saved: [], picked: null };
  private heard = new Set<() => void>();
  private which?: Promise<Which>;
  private asked = 0;
  private version?: string; // of the lines held now
  private ready: Promise<void>;
  constructor(private d: Deps) {
    this.ready = this.json<{ on: boolean; saved: Saved[] }>('choices').then((c) => { if (c) this.set({ on: c.on === true, saved: Array.isArray(c.saved) ? c.saved : [] }); });
  }
  get = () => this.s;
  subscribe = (f: () => void) => { this.heard.add(f); return () => void this.heard.delete(f); };
  private set(p: Partial<State>) { this.s = { ...this.s, ...p }; for (const f of this.heard) f(); }
  private async json<T>(name: string): Promise<T | null> { try { const t = await this.d.load(name); return t ? JSON.parse(t) as T : null; } catch { return null; } }

  // Which countries have lines, and the newest version: asked once a day
  private async list(): Promise<Which | null> {
    if (!this.which || this.d.now() - this.asked > DAY) {
      this.asked = this.d.now();
      this.which = this.d.api<Which>('/rails');
      this.which.catch(() => { this.which = undefined; });
    }
    return this.which.catch(() => null);
  }
  async open(country: string) {
    const cc = codeOf(country);
    if (this.s.cc === cc && (this.s.rails || this.s.none) && this.d.now() - this.asked < DAY) return;
    if (this.s.cc !== cc) { this.version = undefined; this.set({ cc, rails: null, times: null, halls: null, failed: false, none: false }); }
    await this.ready;
    const kept = this.s.rails ? null : await this.json<{ version: string; rails: Rails }>(cc);
    if (this.s.cc !== cc) return;
    if (kept?.rails?.format === 1) { this.version = kept.version; this.set({ rails: kept.rails }); }
    const list = await this.list();
    if (this.s.cc !== cc) return;
    if (!list) return this.set({ failed: !this.s.rails });
    if (!list.countries.includes(cc)) return this.set({ none: true, rails: null, failed: false });
    if (this.s.rails && this.version === list.version) return this.set({ failed: false });
    try {
      const rails = JSON.parse(new TextDecoder().decode(await this.d.bytes(`/rails/${list.version}/${cc}`, MOST))) as Rails;
      if (rails?.format !== 1) return;
      await this.d.save(cc, JSON.stringify({ version: list.version, rails })).catch(() => undefined);
      if (this.s.cc === cc) { this.version = list.version; this.set({ rails, times: null, halls: null, failed: false }); }
    } catch { if (this.s.cc === cc) this.set({ failed: !this.s.rails }); }
  }
  private busy = new Set<string>();
  // The timetables of this country, and the plans of its stations where they are public. A timetable names a station by its place in
  // the lines, so it must be of the same version
  timed = () => Promise.all([this.more('times'), this.more('halls')]);
  private async more(what: 'times' | 'halls') {
    const { cc } = this.s, version = this.version, name = `${cc}-${what}`, id = `${version}/${name}`;
    if (!cc || !version || this.s[what] || this.busy.has(id)) return;
    this.busy.add(id);
    type Its = NonNullable<State[typeof what]>;
    const mine = (its?: Its | null) => { if (its?.format === 1 && this.s.cc === cc && this.version === version) this.set({ [what]: its }); };
    try {
      const kept = await this.json<{ version: string } & Partial<Record<typeof what, Its>>>(name);
      if (kept?.version === version) return mine(kept[what]);
      if (what === 'halls') mine(kept?.halls); // stations are hardly ever built anew
      const list = await this.list();
      if (list?.version !== version || !list[what === 'times' ? 'timed' : 'halls']?.includes(cc)) return;
      const its = JSON.parse(new TextDecoder().decode(await this.d.bytes(`/rails/${id}`, MOST))) as Its;
      mine(its);
      await this.d.save(name, JSON.stringify({ version, [what]: its }));
    } catch { /* without internet: when a station is opened again */ } finally { this.busy.delete(id); }
  }
  pick(picked: Saved | null) { if (picked !== this.s.picked) this.set({ picked }); }
  private keep() { void this.d.save('choices', JSON.stringify({ on: this.s.on, saved: this.s.saved })).catch(() => undefined); }
  show(on: boolean) { this.set({ on }); this.keep(); }
  isSaved = (p: Saved) => this.s.saved.some((s) => s.cc === p.cc && s.name === p.name && Math.abs(s.lon - p.lon) + Math.abs(s.lat - p.lat) < 0.01);
  star(p: Saved) {
    const { cc, name, lon, lat } = p;
    this.set({ saved: this.isSaved(p) ? this.s.saved.filter((s) => !(s.cc === cc && s.name === name)) : [{ cc, name, lon, lat }, ...this.s.saved].slice(0, 50) });
    this.keep();
  }
}
