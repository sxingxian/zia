// The roads on this phone. zia-maps (roads/build.py) makes them for an area at a time; once here, the phone finds every way by
// itself. Everything it touches comes in through Deps, so it is tested without a phone (test/roads.test.ts).
//
// A folder <area>/<version> with a manifest.json is complete: the manifest is written last. One without is a download that
// was cut short, and goes on where it stopped.
import type { LonLat } from '@zia/shared';
import { countryAt } from '../maps/countries';
import type { Fetch } from '../maps/engine.ts';
import { newer } from '../maps/pack.ts';

export type Area = { code: string; name: string; countries: string[]; box: [number, number, number, number]; bytes: number }; // countries: whose roads are in it, as the box is wider; bytes: about
export const AREAS: Area[] = [ // zia-maps roads/areas.json; the smallest first
  { code: 'SG', name: 'Singapore', countries: ['SG', 'MY'], box: [103.5, 1, 104.25, 1.75], bytes: 41e6 },
  { code: 'HK', name: 'Hong Kong', countries: ['HK'], box: [113.75, 22, 114.5, 22.75], bytes: 38.1e6 },
  { code: 'TW', name: 'Taiwan', countries: ['TW'], box: [118, 21.75, 122.25, 26.5], bytes: 142.2e6 },
  { code: 'MY-EA', name: 'Sabah, Sarawak and Brunei', countries: ['MY', 'BN'], box: [109.5, 0.75, 119.5, 7.5], bytes: 53e6 },
  { code: 'MY', name: 'Peninsular Malaysia and Singapore', countries: ['MY', 'SG'], box: [99.5, 1, 104.75, 7], bytes: 211e6 },
];
// The area that holds all of these places, as a way never leaves it: one that is on the phone, else the smallest
export function areaOf(places: LonLat[], held: Snapshot['held'] = {}) {
  const all = AREAS.filter(({ box: [w, s, e, n] }) => places.every((p) => p.lon > w && p.lon < e && p.lat > s && p.lat < n));
  return all.find((a) => held[a.code]) ?? all[0];
}
// The same, but only for a place in one of its countries: the box also covers a piece of their neighbours
export function roadsFor(places: LonLat[], held: Snapshot['held'] = {}) {
  const area = areaOf(places, held);
  const country = area && countryAt(places[0]!);
  return !country || area.countries.includes(country.code) ? area : undefined;
}
// Where a name is looked for: close up, where the map is. From afar the middle of the screen says little, so there it is
// what is on the phone, or where the person is
export function areaToSearch(middle: LonLat | null, close: boolean, mine: LonLat | null, held: Snapshot['held']): Area {
  const there = middle ? roadsFor([middle], held) : undefined;
  if (there && (close || held[there.code])) return there;
  return (mine && roadsFor([mine], held)) ?? AREAS.find((a) => held[a.code]) ?? there ?? AREAS[0]!;
}
// How far a file of names is from a place, about, in degrees: nothing for the one it is in
export const cellsAway = (file: string, p: LonLat) => {
  const [a, b] = [parseInt(file, 10), parseInt(cellOf(p), 10)];
  return Math.hypot((a % 1440) - (b % 1440), Math.floor(a / 1440) - Math.floor(b / 1440)) / 4;
};
// The file with the names around a place (zia-maps roads/names.py: cell)
export const cellOf = (p: LonLat) => `${Math.floor((p.lat + 90) * 4) * 1440 + Math.floor((p.lon + 180) * 4)}.json.gz`;

type File = { file: string; bytes: number; sha256: string };
export type Snapshot = {
  held: Record<string, { version: string; bytes: number }>;
  getting: { area: string; got: number; total: number } | null;
  error: string | null;
  news: { area: string; version: string } | null; // newer ones are out, and not begun
};
export type Deps = {
  get(path: string, signal: AbortSignal, max: number, onBytes?: (n: number) => void): Promise<Uint8Array>;
  sha256(b: Uint8Array): Promise<string>;
  checkSignature(manifest: Uint8Array, get: () => Promise<Uint8Array>): Promise<void>;
  free(): Promise<number>;
  fetch?: Fetch; // straight into the folder, where a phone can (../maps/disk)
  wait(ms: number, signal: AbortSignal): Promise<void>; // resolves early when stopped
  files: { // names are paths such as SG/2026.12.25-3/manifest.json
    list(folder: string): Promise<string[]>;
    size(name: string): Promise<number | null>;
    read(name: string): Promise<Uint8Array | null>;
    write(name: string, b: Uint8Array): Promise<void>;
    remove(name: string): Promise<void>; // a file, or a folder with all in it
  };
};

const TRIES = [2_000, 8_000, 20_000]; // ms: phones lose their connection for a moment all the time
const SPARE = 100e6; // always left free on the phone
const VERSION = /^\d{4}\.\d{2}\.\d{2}-\d+$/;
const text = (b: Uint8Array) => new TextDecoder().decode(b);

// sg_roads_2_526735.gph.gz -> 2/000/526/735.gph.gz, where the route finder looks for it
export function pathOf(file: string) {
  const m = /^[a-z-]+_(?:roads_([012])_(\d{1,7})\.gph|names_(\d{1,7})\.json)\.gz$/.exec(file);
  if (!m) return null;
  if (m[3]) return `names/${m[3]}.json.gz`;
  const digits = m[2]!.padStart(m[1] === '2' ? 9 : 6, '0');
  return `${m[1]}/${digits.replace(/(\d{3})(?=\d)/g, '$1/')}.gph.gz`;
}

// Throws on anything unexpected: a manifest decides what is downloaded and where it goes
function parse(body: Uint8Array, area: string, version: string): File[] {
  const m = JSON.parse(text(body)) as { format?: number; kind?: string; country?: string; version?: string; archives?: File[] };
  if (m?.format !== 1 || m.kind !== 'roads' || m.country !== area || m.version !== version || !m.archives?.length) throw new Error('manifest is for other roads');
  return m.archives.map(({ file, bytes, sha256 }) => {
    if (!pathOf(file) || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > 64e6 || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('manifest has a bad file');
    return { file, bytes, sha256 };
  });
}

class Damaged extends Error {} // the same would come again

export class Roads {
  private s: Snapshot = { held: {}, getting: null, error: null, news: null };
  private listeners = new Set<() => void>();
  private stopper?: AbortController;
  private busy?: Promise<void>;
  private opened?: Promise<void>;

  constructor(private d: Deps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private set(p: Partial<Snapshot>) { this.s = { ...this.s, ...p }; for (const f of this.listeners) f(); }

  // What is here. The system may clear the folder when the phone runs low, so every file is looked for.
  open() { return (this.opened ??= this.look()); }
  private async look() {
    const held: Snapshot['held'] = {};
    for (const { code } of AREAS) {
      for (const version of (await this.d.files.list(code)).sort((a, b) => (newer(a, b) ? -1 : 1))) {
        if (held[code]) { await this.d.files.remove(`${code}/${version}`); continue; } // an older one
        const bytes = await this.whole(code, version).catch(() => null);
        if (bytes) held[code] = { version, bytes };
      }
    }
    this.set({ held });
  }
  private async whole(area: string, version: string) {
    const body = await this.d.files.read(`${area}/${version}/manifest.json`);
    if (!body) return null;
    let n = 0;
    for (const f of parse(body, area, version)) {
      if ((await this.d.files.size(`${area}/${version}/${pathOf(f.file)}`)) !== f.bytes) { await this.d.files.remove(`${area}/${version}/manifest.json`); return null; }
      n += f.bytes;
    }
    return n;
  }

  private again(path: string, signal: AbortSignal, max: number) { return this.retry(() => this.d.get(path, signal, max), signal); }
  private async retry<T>(f: () => Promise<T>, signal: AbortSignal) {
    for (const ms of TRIES) {
      try { return await f(); } catch (e) { if (e instanceof Damaged) throw e; await this.d.wait(ms, signal); signal.throwIfAborted(); }
    }
    return f();
  }

  // Where the route finder finds them
  folder(area: string) { const h = this.s.held[area]; return h && `${area}/${h.version}`; }

  // Are there newer ones of what is here?
  async check() {
    await this.open();
    for (const [area, { version }] of Object.entries(this.s.held)) {
      const now = await this.newest(area, new AbortController().signal);
      if (newer(now, version)) this.set({ news: { area, version: now } });
    }
  }
  private async newest(area: string, signal: AbortSignal) {
    const { version } = JSON.parse(text(await this.again(`/roads/${area}`, signal, 10_000))) as { version: string };
    if (!VERSION.test(version)) throw new Error('bad version');
    return version;
  }

  // Download, or bring up to date. One at a time; asking again while it runs changes nothing.
  fetch(area: string): Promise<void> {
    return (this.busy ??= this.load(area).finally(() => { this.busy = undefined; }));
  }
  private async load(area: string) {
    const { signal } = (this.stopper = new AbortController());
    const quiet = !!this.s.held[area]; // an update is nobody's worry
    this.set({ error: null, news: null, getting: quiet ? null : { area, got: 0, total: AREAS.find((a) => a.code === area)!.bytes } });
    try {
      await this.open();
      const version = await this.newest(area, signal);
      const had = this.s.held[area];
      if (had && !newer(version, had.version)) return;
      const at = `${area}/${version}`;
      const body = await this.again(`/roads/${at}/manifest.json`, signal, 1e6);
      await this.d.checkSignature(body, () => this.again(`/roads/${at}/manifest.sig`, signal, 1000));
      const files = parse(body, area, version);
      const total = files.reduce((n, f) => n + f.bytes, 0);
      if ((await this.d.free()) < total + SPARE) throw Object.assign(new Error('Your phone is full. Make some room and try again.'), { told: true });
      let got = 0, told = 0;
      const tell = (n: number) => { if (!quiet) this.set({ getting: { area, got: got + n, total } }); };
      for (const f of files) {
        const name = `${at}/${pathOf(f.file)}`;
        const same = (b: Uint8Array) => this.d.sha256(b).then((h) => b.length === f.bytes && h === f.sha256);
        const here = (await this.d.files.size(name)) === f.bytes ? await this.d.files.read(name) : null; // from the time before
        if (!here || !(await same(here))) {
          const path = `/roads/${at}/${f.file}`;
          const part = (n: number) => { if (Date.now() - told > 500) { told = Date.now(); tell(n); } };
          const check = async (b: Uint8Array) => {
            if (!(await same(b))) throw new Damaged(`${f.file} arrived damaged`);
            signal.throwIfAborted();
          };
          if (this.d.fetch) await this.retry(() => this.d.fetch!(path, name, signal, f.bytes, part, check), signal);
          else {
            const b = await this.retry(() => this.d.get(path, signal, f.bytes, part), signal);
            await check(b);
            await this.d.files.write(name, b);
          }
        }
        got += f.bytes;
        tell(0);
      }
      await this.d.files.write(`${at}/manifest.json`, body);
      this.set({ held: { ...this.s.held, [area]: { version, bytes: total } } });
      for (const old of await this.d.files.list(area)) if (old !== version) await this.d.files.remove(`${area}/${old}`);
    } catch (e) {
      if (!signal.aborted && !quiet) {
        console.warn('roads:', (e as Error).message);
        this.set({ error: (e as { told?: boolean }).told ? (e as Error).message : 'The roads didn’t arrive. Check your connection and try again.' });
      }
    } finally {
      this.set({ getting: null });
    }
  }

  // Only an update: what someone asked for goes on
  async halt() {
    const { getting, news } = this.s;
    if (!this.busy || getting || news) return;
    await this.stop();
    await this.check().catch(() => undefined);
  }
  async stop() { this.stopper?.abort(); await this.busy; }

  async remove(area: string) {
    await this.stop();
    const { [area]: _, ...held } = this.s.held;
    this.set({ held, news: null });
    await this.d.files.remove(area);
  }
  async clear() { for (const a of AREAS) await this.remove(a.code); }
}
