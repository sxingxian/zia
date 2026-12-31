// Downloads country maps and looks after the space they take. Everything it touches (network, files,
// clock) comes in through Deps, so the rules here are tested without a phone (test/engine.test.ts).
//
// - A country has places; each place needs the archives around it (pack.ts `around`).
// - Archives are kept under their SHA-256, so an update only fetches what changed and a file can
//   only ever hold what the manifest promised.
// - The queue is saved after every archive: closing the app or losing signal costs only the few on their way.
import { slowDays, type Fit } from './fit.ts';
import { around, everything, needs, newer, parseManifest, type Archive, type FlatLod, type Lod, type Look, type Manifest, type Place } from './pack.ts';

export type Item = { cc: string; file: string; lod: Lod | FlatLod; sha: string; bytes: number; pin: boolean; done?: boolean; seen?: boolean; fresh?: boolean }; // seen: asked for by looking there; fresh: part of a newer map
export type Country = {
  name: string; places: Place[]; used: number;
  all?: boolean; // keep the whole country, not only around the places
  version?: string; // the map in use
  update?: string; // a newer one that is out, not begun
  next?: string; // a newer one being downloaded; replaces `version` when complete
  whole?: boolean; // `next` is complete, and waits because someone is looking at the map
  plan?: boolean; // its files still have to be worked out
};
export type Prefs = { wifiOnly: boolean; autoUpdate: boolean; limit: number; look?: Look; hideFamily?: boolean; hidePhotos?: boolean }; // look: not chosen yet counts as full; hide: not on this phone's map
export type Saved = {
  v: 1; home?: string; skipped?: boolean; moved?: boolean; paused?: boolean; later?: string; checked: number; prefs: Prefs;
  countries: Record<string, Country>;
  blocks: Record<string, { cc: string; file: string; bytes: number; used: number; pin: boolean }>;
  family?: string[]; // countries where someone of the family was last seen: never removed for being unused
  fit?: Fit; // how fast this phone draws
  queue: Item[]; // the current download, finished items included, until the next one starts
};
export type Status = 'idle' | 'running' | 'paused' | 'wifi' | 'offline' | 'full' | 'error';
// What is kept up to date together with the maps, under the same switch and in the same question: the roads (../roads)
export type News = { codes: string[]; key: string; bytes: number };
export type Side = {
  look(): Promise<void>; // is there something newer? A few bytes
  news(): News | null; // found and not begun
  begin(): void;
  halt(): void; // Wi-Fi is gone
  subscribe(f: () => void): void;
};
export type Snapshot = Saved & { side?: News | null; ready: boolean; broken: boolean; status: Status; got: number; total: number; short: number };

// A file from the network into the folder, kept once `check` is content with it
export type Fetch = (path: string, name: string, signal: AbortSignal, max: number, onBytes: (n: number) => void, check: (b: Uint8Array) => Promise<void>) => Promise<void>;
export type Deps = {
  // `max` stops a server from sending more than expected
  get(path: string, signal: AbortSignal, max: number, onBytes?: (n: number) => void): Promise<Uint8Array>;
  sha256(b: Uint8Array): Promise<string>;
  checkSignature(manifest: Uint8Array, get: () => Promise<Uint8Array>): Promise<void>; // throws if it does not match
  net(): Promise<{ online: boolean; mobile: boolean }>;
  free(): Promise<number>;
  load(): Promise<string | null>;
  save(s: string): Promise<void>;
  files: {
    list(): Promise<{ name: string; bytes: number }[]>;
    read(name: string): Promise<Uint8Array | null>;
    write(name: string, b: Uint8Array): Promise<void>;
    remove(name: string): Promise<void>;
  };
  fetch?: Fetch; // straight into the folder, where a phone can: nothing of it passes through the app
  now(): number;
  wait(ms: number, signal: AbortSignal): Promise<void>; // resolves early when stopped
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const UNUSED_DAYS = 45;
export const LIMITS = [500e6, 1e9, 2e9, 5e9];
export const WHOLE_MAX = 500e6; // bigger countries are only fetched place by place
const SPARE = 100e6; // always left free on the phone
const WORKERS = 3;
const BEAT = 500, NOTE = 1_000; // ms: how often a running download says how far it is, and writes down what came
const MAX_MANIFEST = 20e6;
const PATIENCE = 20_000; // ms to ask for newer maps: what is still missing waits for that

const fresh = (): Saved => ({
  v: 1, checked: 0, prefs: { wifiOnly: true, autoUpdate: true, limit: 1e9 }, countries: {}, blocks: {}, queue: [],
});
const code = (e: unknown) => (e as { code?: string } | null)?.code;
// Nothing to download now or next. Just after `add` the queue is still empty, but the country has a plan to make.
export const nothingToGet = (s: Snapshot) => s.ready && s.status === 'idle' && !s.queue.length && !Object.values(s.countries).some((c) => c.plan);

// Newer maps that wait for a yes or for Wi-Fi, or are on their way. Before the download begins its size is not known:
// what the phone holds of those countries is a good guess, and costs no data to find out.
export function updates(s: Snapshot) {
  const left = s.queue.filter((i) => i.fresh && !i.done);
  const found = Object.entries(s.countries).filter(([cc, c]) => c.update || left.some((i) => i.cc === cc));
  const side = s.side;
  if (!found.length && !side) return null;
  const began = !side && !found.some(([, c]) => c.update);
  const bytes = began ? left.reduce((n, i) => n + i.bytes, 0)
    : Object.values(s.blocks).reduce((n, b) => n + (s.countries[b.cc]?.update ? b.bytes : 0), side?.bytes ?? 0);
  const key = [...found.map(([cc, c]) => `${cc} ${c.update ?? c.next}`), ...(side ? [side.key] : [])].join();
  return { codes: [...new Set([...found.map(([cc]) => cc), ...(side?.codes ?? [])])], key, bytes, began, ask: (!began || s.status === 'wifi') && s.later !== key };
}

// Something is on its way for what is in view, or has to come first (`plan`). An update of what is here already comes quietly.
export const awaited = (s: Snapshot, bare: boolean) => s.queue.some((i) => !i.done && (bare || !i.fresh)) || (bare && Object.values(s.countries).some((c) => c.plan));

const manifestFile = (cc: string, version: string) => `${cc}.${version}.json`;

export class Maps {
  private s = fresh();
  private status: Status = 'idle';
  private ready = false;
  private broken = false; // the phone's storage could not be opened
  private viewing = false; // the map is open
  private short = 0; // bytes to free up when the phone is full
  private partial = new Map<string, number>(); // bytes of the archives on their way
  private stop?: AbortController;
  private loop?: Promise<void>;
  private mobileOk = false; // "Use mobile data", for this download only
  private listeners = new Set<() => void>();
  private followers = new Set<() => void>();
  private snap!: Snapshot;
  private far!: Snapshot;
  private beat = 0;
  private noted = 0;
  private starting?: Promise<void>;
  private opened = new Map<string, Manifest>(); // those read: a big country's takes a while to parse
  private saving: Promise<unknown> = Promise.resolve();

  private side?: Side;

  constructor(private d: Deps) { this.emit(); }
  with(side: Side) { this.side = side; side.subscribe(() => this.emit()); }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.snap;
  // The same, and also how far the download is, twice a second: only for what shows that. Whatever else is on the screen would be drawn again each time
  follow = (f: () => void) => { this.followers.add(f); return () => void this.followers.delete(f); };
  progress = () => this.far;

  private emit(onlyBytes = false) {
    const q = this.s.queue;
    let got = 0;
    let total = 0;
    for (const i of q) { total += i.bytes; got += i.done ? i.bytes : (this.partial.get(i.sha) ?? 0); }
    this.far = { ...this.s, side: this.side?.news(), ready: this.ready, broken: this.broken, status: this.status, got, total, short: this.short };
    if (!onlyBytes) { this.snap = this.far; for (const f of this.listeners) f(); }
    for (const f of this.followers) f();
  }

  private save() {
    const text = JSON.stringify(this.s);
    this.emit();
    return (this.saving = this.saving.catch(() => undefined).then(() => this.d.save(text)));
  }

  // Once per app start, signed in: load, tidy up, look for new maps, carry on with an unfinished download.
  start() {
    return (this.starting ??= this.boot().catch((e) => { this.starting = undefined; this.broken = true; this.emit(); throw e; }));
  }

  private async boot() {
    try {
      const saved = JSON.parse((await this.d.load()) ?? 'null') as Saved | null;
      if (saved?.v === 1) this.s = saved;
    } catch { /* unreadable: start again */ }
    const { names } = await this.recount();
    const manifests = new Set<string>();
    for (const [cc, c] of Object.entries(this.s.countries)) {
      for (const v of [c.version, c.next]) if (v) manifests.add(manifestFile(cc, v));
      // cut off just before the end, or a newer map is coming quietly behind one that was never complete
      if (c.next && !c.whole && (!this.s.queue.some((i) => i.cc === cc && !i.done) || (await this.holes(cc, c)))) c.plan = true;
    }
    for (const name of names) {
      if (!manifests.has(name) && !this.s.blocks[name.replace(/\.zip$/, '')]) await this.d.files.remove(name);
    }
    for (const [cc, c] of Object.entries(this.s.countries)) {
      if (cc !== this.s.home && !this.s.family?.includes(cc) && this.d.now() - c.used > UNUSED_DAYS * DAY) await this.drop(cc);
    }
    this.broken = false;
    this.ready = true;
    this.s.checked = 0; // each time Zia starts, a new version of it above all
    await this.save();
    await this.show();
    if (this.s.paused) this.setStatus('paused');
    void this.check().catch((e: Error) => console.warn('map check:', e.message)).then(() => { if (!this.s.paused) return this.resume(); });
  }

  // The system may clear cached files when the phone runs low: believe the folder, not the notes.
  private async recount() {
    const known = Object.entries(this.s.blocks); // before looking: a file that arrives meanwhile is not in the list yet
    const held = Object.entries(this.s.countries).map(([cc, c]) => [cc, c, c.version, c.next] as const);
    const onDisk = new Map((await this.d.files.list()).map((f) => [f.name, f.bytes]));
    let lost = false;
    for (const [cc, c, version, next] of held) {
      if (next && c.next === next && !onDisk.has(manifestFile(cc, next))) { delete c.next; c.plan = lost = true; }
      if (version && c.version === version && !onDisk.has(manifestFile(cc, version))) { delete c.version; c.plan = lost = true; }
      if (!c.version && c.next) { c.version = c.next; delete c.next; }
      if (!c.next) delete c.whole;
    }
    for (const [sha, b] of known) {
      if (this.s.blocks[sha] !== b || onDisk.get(`${sha}.zip`) === b.bytes) continue;
      delete this.s.blocks[sha];
      lost = true;
      if (b.pin && this.s.countries[b.cc]) this.s.countries[b.cc]!.plan = true; // home is always kept
    }
    return { names: [...onDisk.keys()], lost };
  }

  // Zia is in front again. Meanwhile the system may have cut the download off, or cleared files
  async wake() {
    if (!this.ready) return this.start();
    const { lost } = await this.recount();
    if (lost && !this.s.paused) await this.restart(); // what is running now counts on them
    else if (lost) await this.save();
    else if (!this.s.paused) void this.resume();
    await this.check();
  }

  // The ground near its first place is missing from the map in use: whoever opens it sees holes, or only sea
  private async holes(cc: string, c: Country) {
    const m = await this.manifest(cc).catch(() => null);
    return !m || around(m, c.places.slice(0, 1)).some((a) => a.lod !== 'street' && a.lod !== 'near' && needs(this.s.prefs.look, a.lod) && !this.s.blocks[a.sha256]);
  }

  // Now and then, while Zia is open: is there a newer map? If so, get it when that is allowed.
  async check() {
    if (!this.ready) return;
    await this.update();
    await this.begin();
  }

  // Ask when Zia starts, and after that once an hour at most, on any connection: it is a few bytes for each country. A failed check is not worth telling anyone about.
  private async update() {
    if (this.d.now() - this.s.checked < HOUR || !(await this.d.net()).online) return;
    try {
      const signal = AbortSignal.timeout(PATIENCE);
      for (const [cc, c] of Object.entries(this.s.countries)) {
        const version = await this.newest(cc, signal);
        if (c.version && newer(version, c.next ?? c.version)) c.update = version;
      }
      await this.side?.look();
      this.s.checked = this.d.now();
      await this.save();
    } catch { /* another time */ }
  }

  private async begin(asked = false) {
    const waiting = () => Object.values(this.s.countries).filter((c) => c.update);
    if (!waiting().length && !this.side?.news()) return;
    if (!asked) {
      if (!this.s.prefs.autoUpdate || this.s.paused) return;
      const net = await this.d.net();
      if (!net.online || (net.mobile && this.s.prefs.wifiOnly)) return;
    }
    this.side?.begin();
    if (!waiting().length) return;
    for (const c of waiting()) { c.plan = true; delete c.update; }
    await this.restart();
  }

  // "Update now": also on mobile data, this once
  async updateNow() {
    this.mobileOk = true;
    this.s.paused = false;
    await this.begin(true);
    await this.resume(true);
  }

  // "On Wi-Fi" or "Later": do not ask again about these
  later() { this.s.later = updates(this.snap)?.key; return this.save(); }

  // The map is open or closed. A map changes under nobody's eyes: the newer one waits until it is closed, or for `show`.
  async view(on: boolean) { this.viewing = on; if (!on) await this.show(); }

  // --- what people do ---

  async add(cc: string, name: string, place: Place, home = false) {
    if (home) {
      if (this.s.home && this.s.home !== cc) this.unpin(this.s.home);
      this.s.home = cc;
    }
    const c = (this.s.countries[cc] ??= { name, places: [], used: 0 });
    c.used = this.d.now();
    if (home) c.places = [place];
    else if (!c.places.some((p) => p.lon === place.lon && p.lat === place.lat)) c.places.push(place);
    c.plan = true;
    await this.restart();
  }

  async addAll(cc: string) {
    const c = this.s.countries[cc];
    if (!c) return;
    c.all = c.plan = true;
    await this.restart();
  }

  async remove(cc: string) {
    await this.halt();
    await this.drop(cc);
    await this.save();
    if (!this.s.paused) void this.resume();
  }

  keep(cc: string) {
    const c = this.s.countries[cc];
    if (c) c.used = this.d.now();
    return this.save();
  }

  // --- what the map screen uses ---

  async manifest(cc: string, next = false): Promise<Manifest | null> {
    const version = this.s.countries[cc]?.[next ? 'next' : 'version'];
    if (!version) return null;
    const key = next ? `${cc} next` : cc;
    const had = this.opened.get(key);
    if (had?.version === version) return had;
    const b = await this.d.files.read(manifestFile(cc, version));
    const m = b && list(b, cc, version);
    if (!m) { // gone, or cut off while it was written: get it again
      if (b) await this.d.files.remove(manifestFile(cc, version));
      if (this.ready) void this.wake().catch((e: Error) => console.warn('maps:', e.message));
      return null;
    }
    this.opened.set(key, m);
    return m;
  }

  // null: the system cleared it. Then it counts as missing, and comes again when someone looks there
  async read(sha: string) {
    const b = await this.d.files.read(`${sha}.zip`);
    if (!b && this.s.blocks[sha]) { delete this.s.blocks[sha]; await this.save(); }
    return b;
  }

  // The map could not open this file. True: it is damaged, and gone, so that it comes again
  async spoiled(sha: string) {
    const b = await this.read(sha);
    if (b && (await this.d.sha256(b)) === sha) return false;
    if (b) { await this.forget(sha); await this.save(); }
    return true;
  }

  // Someone is looking at these files: fetch the missing ones
  async look(cc: string, files: string[]) {
    if (this.s.countries[cc]?.whole) return this.show(); // new parts come from the new map only
    const m = await this.manifest(cc, !!this.s.countries[cc]?.next);
    const c = this.s.countries[cc];
    if (!m || !c || c.plan) return; // whoever looks asks again after that
    const ask = new Set(files);
    const known = new Set(this.s.queue.filter((i) => !i.done).map((i) => i.sha));
    const more = everything(m).filter((a) => ask.has(a.file) && needs(this.s.prefs.look, a.lod) && !this.s.blocks[a.sha256] && !known.has(a.sha256));
    if (!more.length) return;
    if (!known.size) this.s.queue = [];
    this.s.queue.push(...more.map((a) => ({ ...item(cc, a, false), seen: true })));
    if (this.status === 'running') await this.halt(); // so it goes on with the longer list
    await this.save();
    if (!this.s.paused) void this.resume();
  }

  // Changed their mind: drop what `look` asked for, keep other downloads
  async stopLooking() {
    await this.halt();
    this.s.queue = this.s.queue.filter((i) => i.done || !i.seen);
    await this.save();
    if (!this.s.paused) void this.resume();
  }

  // Remember what was viewed: the rest goes first when space runs out
  async seen(cc: string, files: Set<string>) {
    const now = this.d.now();
    let changed = false;
    for (const b of Object.values(this.s.blocks)) if (b.cc === cc && files.has(b.file) && now - b.used > HOUR) { b.used = now; changed = true; }
    const c = this.s.countries[cc];
    if (c && now - c.used > HOUR) { c.used = now; changed = true; }
    if (changed) await this.save();
  }

  // Where the family is now. Those maps stay, however long nobody looks at them
  async family(codes: string[]) {
    const now = [...new Set(codes)].sort();
    if (this.ready && now.join() !== (this.s.family ?? []).join()) { this.s.family = now; await this.save(); }
  }

  skip() { this.s.skipped = true; return this.save(); }

  // They have moved the map with two fingers: no need to say how any more
  moved() { if (this.s.moved) return; this.s.moved = true; return this.save(); }

  async setPrefs(p: Partial<Prefs>) {
    Object.assign(this.s.prefs, p);
    await this.makeRoom();
    await this.save();
    await this.netChanged();
  }

  // Another kind of map. The two in 3D share their files: the lighter one is there at once. What the new map does not need goes
  // only when all of the new one is here (`tidy`), so changing back before that loses nothing.
  async setLook(look: Look) {
    const before = this.s.prefs.look ?? 'full';
    if (look === before) { this.s.prefs.look = look; return this.save(); }
    await this.halt();
    this.s.prefs.look = look;
    // an update on its way ends with a look at what is still missing (planCountry)
    const less = before === 'full' && look === 'light';
    for (const c of Object.values(this.s.countries)) if (!less || c.next) c.plan = true;
    this.s.queue = this.s.queue.filter((i) => needs(look, i.lod));
    if (!less) return this.restart(); // they asked for this download
    await this.tidy();
    await this.save();
    if (!this.s.paused) void this.resume();
  }

  private async tidy() {
    const all = Object.entries(this.s.blocks), look = this.s.prefs.look;
    const has = new Set(all.flatMap(([, b]) => (needs(look, lodOf(b.file)) ? [b.cc] : []))); // a country without this kind of map keeps the one it has
    for (const [sha, b] of all) if (has.has(b.cc) && !needs(look, lodOf(b.file))) await this.forget(sha);
  }

  // What was found out about this phone's speed
  setFit(fit?: Fit) { this.s.fit = fit; return this.save(); }
  slowDay(day: string) { this.s.fit = slowDays(this.s.fit, day); return this.save(); }

  async pause() {
    this.s.paused = true;
    await this.halt();
    this.setStatus('paused');
    await this.save();
  }

  resume(useMobile = false): Promise<void> {
    if (useMobile) this.mobileOk = true;
    this.s.paused = false;
    return (this.loop ??= this.run().finally(() => { this.loop = undefined; }));
  }

  // Signing out: the maps say where home is, so they go too.
  async clear() {
    await this.halt();
    for (const f of await this.d.files.list()) await this.d.files.remove(f.name);
    this.s = fresh();
    this.opened.clear();
    this.starting = undefined;
    this.mobileOk = false;
    this.setStatus('idle');
    await this.save();
  }

  // Called when Wi-Fi comes or goes
  async netChanged() {
    if (!this.ready) return;
    if ((await this.blocked()) === 'wifi') this.side?.halt();
    if (this.status === 'running') {
      const why = await this.blocked();
      if (why) { await this.halt(); this.setStatus(why); }
    } else if (this.status === 'wifi' || this.status === 'offline' || this.status === 'error') await this.resume();
    await this.begin();
  }

  // --- downloading ---

  private setStatus(s: Status) { this.status = s; this.emit(); }

  private async restart() {
    await this.halt();
    await this.save();
    void this.resume();
  }

  private async halt() {
    this.stop?.abort();
    await this.loop;
  }

  private async blocked(): Promise<'offline' | 'wifi' | null> {
    const { online, mobile } = await this.d.net();
    if (!online) return 'offline';
    return mobile && this.s.prefs.wifiOnly && !this.mobileOk ? 'wifi' : null;
  }

  private async run() {
    const stop = (this.stop = new AbortController());
    try {
      if (!this.s.queue.some((i) => !i.done) && !Object.values(this.s.countries).some((c) => c.plan)) return this.setStatus('idle');
      const why = await this.blocked();
      if (stop.signal.aborted) return;
      if (why) return this.setStatus(why);
      this.setStatus('running');
      for (let tries = 0; ; tries++) {
        try {
          for (const [cc, c] of Object.entries(this.s.countries)) if (c.plan) await this.planCountry(cc, c, stop.signal);
          if (!(await this.fits())) return this.setStatus('full');
          await this.fetchAll(stop);
          break;
        } catch (e) {
          // the map was rebuilt while we were downloading: work it out again from the new one
          if (code(e) !== 'old_version' || tries >= 2 || this.stop !== stop) throw e;
          stop.signal.throwIfAborted();
        }
      }
      await this.finish();
      this.mobileOk = false;
      this.setStatus('idle');
    } catch (e) {
      if (stop.signal.aborted) return; // whoever stopped it sets the status
      if (!(await this.fits())) return this.setStatus('full');
      const why = await this.blocked();
      if (!why) console.warn('map download:', (e as Error).message);
      this.setStatus(why ?? 'error');
    } finally {
      this.partial.clear();
      this.emit();
    }
  }

  private async newest(cc: string, signal: AbortSignal) {
    const { version } = JSON.parse(text(await this.d.get(`/maps/${cc}`, signal, 10_000))) as { version: string };
    if (!/^\d{4}\.\d{2}\.\d{2}-\d+$/.test(version)) throw new Error('bad map version');
    return version;
  }

  private async fetchManifest(cc: string, version: string, signal: AbortSignal) {
    const body = await this.retry(() => this.d.get(`/maps/${cc}/${version}/manifest.json`, signal, MAX_MANIFEST), signal);
    await this.d.checkSignature(body, () => this.d.get(`/maps/${cc}/${version}/manifest.sig`, signal, 1000));
    return body;
  }
  private async fetchArchive(cc: string, version: string, a: Pick<Archive, 'file' | 'bytes' | 'sha256'>, signal: AbortSignal) {
    const b = await this.d.get(`/maps/${cc}/${version}/${a.file}`, signal, a.bytes);
    await this.proof(a, b);
    return b;
  }
  private async proof(a: Pick<Archive, 'file' | 'bytes' | 'sha256'>, b: Uint8Array) {
    if (b.length !== a.bytes || (await this.d.sha256(b)) !== a.sha256) throw new Error(`${a.file} arrived damaged`);
  }

  // A pack that is nobody's country (the Earth from space): checked like the others, kept by whoever asks
  async pack(cc: string) {
    const signal = AbortSignal.timeout(60_000);
    const version = await this.newest(cc, signal);
    const m = parseManifest(text(await this.fetchManifest(cc, version, signal)), cc, version);
    return { archives: m.archives, get: (a: Archive) => this.fetchArchive(cc, version, a, AbortSignal.timeout(60_000)) };
  }

  private async planCountry(cc: string, c: Country, signal: AbortSignal) {
    const found = await this.newest(cc, signal);
    const held = c.next ?? c.version;
    const version = held && newer(held, found) ? held : found; // never go back to an older map
    let body = held === version ? await this.d.files.read(manifestFile(cc, version)) : null;
    let m = body && list(body, cc, version);
    const lost = !m;
    // a 2D map may join a map that is already out (package.py --onto): then its list here is from before
    const old = !!m && !m.flat && this.s.prefs.look === 'flat';
    if (!body || !m || old) m = parseManifest(text((body = await this.fetchManifest(cc, version, signal))), cc, version);
    if (old || lost) { await this.d.files.write(manifestFile(cc, version), body); this.opened.delete(cc); }
    // what this country already had, so an update refreshes that too
    const had = new Set(Object.values(this.s.blocks).filter((b) => b.cc === cc).map((b) => b.file));
    if (version !== c.version) {
      // behind a map that is all here the newer one comes quietly; one with holes makes way for it at once
      const bare = !c.version || (await this.holes(cc, c));
      const was = [c.version, c.next].filter((v) => v && v !== version && (bare || v !== c.version));
      if (bare) { c.version = version; delete c.next; } else c.next = version;
      if (bare || held !== version) delete c.whole;
      for (const v of was) await this.d.files.remove(manifestFile(cc, v!));
      if (bare) await this.shed(cc, m);
    }
    const near = new Set(around(m, c.places));
    const wanted = everything(m).filter((a) => needs(this.s.prefs.look, a.lod) && (c.all || near.has(a) || had.has(a.file)));
    if (this.s.queue.every((i) => i.done)) this.s.queue = [];
    this.s.queue = this.s.queue.filter((i) => i.cc !== cc || (i.done && this.s.blocks[i.sha]));
    const queued = new Set(this.s.queue.map((i) => i.sha));
    for (const a of wanted) {
      const pin = cc === this.s.home && (!!c.all || near.has(a));
      const b = this.s.blocks[a.sha256];
      if (b) { b.pin = pin; continue; }
      if (!queued.has(a.sha256)) this.s.queue.push(c.next && had.has(a.file) ? { ...item(cc, a, pin), fresh: true } : item(cc, a, pin));
      queued.add(a.sha256);
    }
    delete c.plan;
    delete c.update;
    await this.save();
  }

  private async fits() {
    const left = this.s.queue.reduce((n, i) => n + (i.done ? 0 : i.bytes), 0);
    this.short = left ? Math.max(0, left + SPARE - (await this.d.free())) : 0;
    return this.short === 0;
  }

  private async fetchAll(stop: AbortController) {
    const todo = this.s.queue.filter((i) => !i.done);
    const workers = Array.from({ length: Math.min(WORKERS, todo.length) }, async () => {
      for (let i = todo.shift(); i; i = todo.shift()) await this.fetchOne(i, stop.signal);
    });
    try {
      await Promise.all(workers);
    } catch (e) {
      todo.length = 0; // the others finish the archive they are on
      if (code(e) === 'old_version') for (const c of Object.values(this.s.countries)) c.plan ||= this.s.queue.some((i) => !i.done && this.s.countries[i.cc] === c);
      await Promise.allSettled(workers);
      throw e;
    } finally {
      await this.save();
    }
  }

  private async fetchOne(i: Item, signal: AbortSignal) {
    const c = this.s.countries[i.cc];
    if (!c) return;
    await this.retry(async () => {
      const [path, name, a] = [`/maps/${i.cc}/${(c.next ?? c.version)!}/${i.file}`, `${i.sha}.zip`, { file: i.file, bytes: i.bytes, sha256: i.sha }];
      const tell = (n: number) => {
        this.partial.set(i.sha, n);
        if (Math.abs(this.d.now() - this.beat) < BEAT) return;
        this.beat = this.d.now();
        this.emit(true);
      };
      const check = async (b: Uint8Array) => { await this.proof(a, b); signal.throwIfAborted(); };
      if (this.d.fetch) return this.d.fetch(path, name, signal, i.bytes, tell, check);
      const b = await this.d.get(path, signal, i.bytes, tell);
      await check(b);
      await this.d.files.write(name, b);
    }, signal);
    this.partial.delete(i.sha);
    i.done = true;
    this.s.blocks[i.sha] = { cc: i.cc, file: i.file, bytes: i.bytes, used: this.d.now(), pin: i.pin };
    await this.makeRoom();
    // the rest is noted together, at the latest when the last one is here (`fetchAll`)
    if (Math.abs(this.d.now() - this.noted) < NOTE) return;
    this.noted = this.d.now();
    await this.save();
  }

  // Three more goes for a dropped connection or a busy server; other refusals won't change by asking again.
  private async retry<T>(f: () => Promise<T>, signal: AbortSignal): Promise<T> {
    for (let n = 0; ; n++) {
      try {
        return await f();
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (signal.aborted || n === 3 || (status && status < 500 && status !== 429)) throw e;
        await this.d.wait(1000 * 2 ** n, signal);
        signal.throwIfAborted();
      }
    }
  }

  private async finish() {
    for (const c of Object.values(this.s.countries)) if (c.next) c.whole = true;
    await this.tidy();
    await this.save();
    if (!this.viewing) await this.show();
  }

  // Everything is here: switch to the newer map and drop the parts it no longer has.
  async show() {
    if (!this.ready || !Object.values(this.s.countries).some((c) => c.whole)) return;
    for (const [cc, c] of Object.entries(this.s.countries)) {
      if (!c.next || !c.whole) continue;
      delete c.whole; // so that two calls at once do it once
      const m = parseManifest(text((await this.d.files.read(manifestFile(cc, c.next)))!), cc, c.next);
      await this.shed(cc, m);
      await this.d.files.remove(manifestFile(cc, c.version!));
      c.version = c.next;
      delete c.next;
      this.opened.delete(`${cc} next`);
    }
    await this.save();
  }

  // Drop the parts that this map does not have
  private async shed(cc: string, m: Manifest) {
    const now = new Set(everything(m).map((a) => a.sha256));
    for (const [sha, b] of Object.entries(this.s.blocks)) if (b.cc === cc && !now.has(sha)) await this.forget(sha);
  }

  // Over the limit: the least recently seen parts go first. Not home, and not what is being fetched now.
  private async makeRoom() {
    const now = new Set(this.s.queue.some((i) => !i.done) ? this.s.queue.map((i) => i.sha) : []);
    let used = Object.values(this.s.blocks).reduce((n, b) => n + b.bytes, 0);
    const oldest = Object.entries(this.s.blocks).filter(([sha, b]) => !b.pin && !now.has(sha)).sort((a, b) => a[1].used - b[1].used);
    for (const [sha, b] of oldest) {
      if (used <= this.s.prefs.limit) return;
      await this.forget(sha);
      used -= b.bytes;
    }
  }

  private unpin(cc: string) { for (const b of Object.values(this.s.blocks)) if (b.cc === cc) b.pin = false; }

  private async forget(sha: string) {
    delete this.s.blocks[sha];
    await this.d.files.remove(`${sha}.zip`);
  }

  private async drop(cc: string) {
    const c = this.s.countries[cc];
    delete this.s.countries[cc];
    if (this.s.home === cc) delete this.s.home;
    this.s.queue = this.s.queue.filter((i) => i.cc !== cc);
    for (const [sha, b] of Object.entries(this.s.blocks)) if (b.cc === cc) await this.forget(sha);
    for (const v of [c?.version, c?.next]) if (v) await this.d.files.remove(manifestFile(cc, v));
  }
}

const item = (cc: string, a: Archive<Lod | FlatLod>, pin: boolean): Item => ({ cc, file: a.file, lod: a.lod, sha: a.sha256, bytes: a.bytes, pin });
const list = (b: Uint8Array, cc: string, version: string) => { try { return parseManifest(text(b), cc, version); } catch (e) { console.warn('map list:', cc, (e as Error).message); return null; } };
const lodOf = (file: string) => file.split('_')[1] as Lod | FlatLod; // sg_street_4_0_1.zip
const text = (b: Uint8Array) => new TextDecoder().decode(b);
