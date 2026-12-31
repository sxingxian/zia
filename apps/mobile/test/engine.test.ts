import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { awaited, Maps, UNUSED_DAYS, nothingToGet, updates, type Deps, type Status } from '../src/maps/engine';
import { around, box, newer, parseManifest, project, unweb, web, type Lod } from '../src/maps/pack';

const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const enc = (s: string) => new TextEncoder().encode(s);
const HOME = { name: 'Home', lon: 103.85, lat: 1.33 };
const FAR = { name: 'Far', lon: 104.6, lat: 1.33 }; // 83 km east

type Build = Record<string, string>; // archive file -> contents
// one 2 km area block and one 500 m street block at the origin, one street block 5 km away, one island block
const build = (cc: string, v: string): Build => ({
  [`${cc}_island_1_0_0.zip`]: `island ${cc}`,
  [`${cc}_area_1_0_0.zip`]: `area ${cc} ${v}`,
  [`${cc}_street_1_0_0.zip`]: `street ${cc}`,
  [`${cc}_street_1_10_0.zip`]: `street far ${cc}`,
});

const archives = (b: Build, flat: boolean) => Object.entries(b).flatMap(([file, body]) => {
  const [, lod, size, i, j] = file.replace('.zip', '').split('_');
  return flat === /wide|near/.test(lod!) ? [{ file, lod, size: Number(size), block: [Number(i), Number(j)], bytes: enc(body).length, sha256: sha(body) }] : [];
});

function world() {
  const disk = new Map<string, Uint8Array>();
  const releases: Record<string, Record<string, Build>> = {};
  const w = {
    disk, releases, state: null as string | null,
    online: true, mobile: false, free: 1e12, now: Date.UTC(2026, 11, 24), calls: [] as string[],
    fail: null as null | ((path: string) => void), bad: '', gate: null as Promise<void> | null, asking: null as Promise<void> | null, badSignature: false,
  };
  const manifest = (cc: string, v: string) => JSON.stringify({
    format: 4, country: cc, version: v, origin_lonlat: [HOME.lon, HOME.lat],
    lods: { island: { tile: 16000 }, area: { tile: 2000 }, street: { tile: 500 } },
    archives: archives(releases[cc]![v]!, false),
    ...(archives(releases[cc]![v]!, true).length && { flat: { archives: archives(releases[cc]![v]!, true), zooms: { wide: [8, 11], near: [12, 14] } } }),
  });
  const deps: Deps = {
    async get(path, signal, max, onBytes) {
      w.calls.push(path);
      if (w.gate) await Promise.race([w.gate, new Promise((r) => signal.addEventListener('abort', r))]);
      signal.throwIfAborted();
      if (!w.online) throw new Error('offline');
      w.fail?.(path);
      const [, , cc = '', v, file] = path.split('/');
      const newest = Object.keys(releases[cc] ?? {}).sort().at(-1);
      if (!newest) throw Object.assign(new Error('none'), { status: 404 });
      if (!v) return enc(JSON.stringify({ country: cc, version: newest }));
      if (v !== newest) throw Object.assign(new Error('old'), { status: 404, code: 'old_version' });
      const b = enc(file === 'manifest.json' ? manifest(cc, v) : file === w.bad ? 'tampered' : releases[cc]![v]![file!]!);
      onBytes?.(b.length);
      return b;
    },
    sha256: async (b) => sha(b),
    async checkSignature() { if (w.badSignature) throw new Error('bad signature'); },
    net: async () => { await w.asking; return { online: w.online, mobile: w.mobile }; },
    free: async () => w.free,
    load: async () => w.state,
    save: async (s) => void (w.state = s),
    files: {
      list: async () => [...disk].map(([name, b]) => ({ name, bytes: b.length })),
      read: async (n) => disk.get(n) ?? null,
      write: async (n, b) => void disk.set(n, b),
      remove: async (n) => void disk.delete(n),
    },
    now: () => w.now,
    wait: async () => {},
  };
  return { w, deps, app: (more?: Partial<Deps>) => new Maps({ ...deps, ...more }) };
}

let w: ReturnType<typeof world>['w'];
let app: ReturnType<typeof world>['app'];
let deps: Deps;
let m: Maps;
const until = (s: Status) => expect.poll(() => m.get().status, { timeout: 2000 }).toBe(s);
const files = () => Object.values(m.get().blocks).map((b) => b.file).sort();
const blocksOnDisk = () => [...w.disk.keys()].filter((k) => k.endsWith('.zip')).length;

beforeEach(async () => {
  ({ w, deps, app } = world());
  w.releases.SG = { '2026.12.01-1': build('sg', 'one') };
  w.releases.MY = { '2026.12.01-1': build('my', 'one') };
  m = app();
  await m.start();
});

describe('pack', () => {
  it('places Singapore where the pipeline does', () => {
    // values from zia-maps pipeline/geo.py Proj(103.845, 1.315)
    const [x, y] = project([103.845, 1.315], 103.9, 1.4);
    expect(x).toBeCloseTo(6120.97, 2);
    expect(y).toBeCloseTo(9399.029, 2);
  });
  it('orders versions by date, then run number', () => {
    expect(newer('2026.12.21-57', '2026.12.21-9')).toBe(true);
    expect(newer('2026.11.30-99', '2026.12.01-1')).toBe(false);
  });
  it('refuses manifests that name odd files or another country', () => {
    const good = { format: 4, country: 'SG', version: '1', origin_lonlat: [1, 1], lods: { island: { tile: 1 }, area: { tile: 1 }, street: { tile: 1 } } };
    const a = { file: 'sg_area_1_0_0.zip', lod: 'area' as Lod, size: 1, block: [0, 0], bytes: 1, sha256: 'a'.repeat(64) };
    expect(parseManifest(JSON.stringify({ ...good, archives: [a] }), 'SG', '1').archives).toHaveLength(1);
    for (const bad of [{ file: '../../x.zip' }, { sha256: '../x' }, { bytes: -1 }, { lod: 'street' }])
      expect(() => parseManifest(JSON.stringify({ ...good, archives: [{ ...a, ...bad }] }), 'SG', '1')).toThrow();
    expect(() => parseManifest(JSON.stringify({ ...good, archives: [] }), 'MY', '1')).toThrow();
  });
  it('takes only what is near a place', () => {
    const p = parseManifest(JSON.stringify({
      format: 4, country: 'SG', version: '1', origin_lonlat: [HOME.lon, HOME.lat],
      lods: { island: { tile: 16000 }, area: { tile: 2000 }, street: { tile: 500 } },
      archives: [[0, 0], [3, 0], [5, 0], [-6, 0]].map(([i, j]) => ({ file: `sg_street_1_${i}_${j}.zip`, lod: 'street', size: 1, block: [i, j], bytes: 1, sha256: 'a'.repeat(64) })),
    }), 'SG', '1');
    expect(around(p, [HOME]).map((a) => a.block[0])).toEqual([0, 3]); // 1.5 km away yes, 2.5 km no
    expect(around(p, [])).toEqual([]);
  });
});

describe('downloads', () => {
  it('fetches only the parts around home, and remembers them', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    expect(files()).toEqual(['sg_area_1_0_0.zip', 'sg_island_1_0_0.zip', 'sg_street_1_0_0.zip']);
    expect(m.get().got).toBe(m.get().total);
    m = app();
    await m.start();
    await until('idle');
    expect(m.get().home).toBe('SG');
    expect(files()).toHaveLength(3);
  });

  it('never looks finished between asking for a map and starting on it', async () => {
    expect(nothingToGet(m.get())).toBe(true);
    let answer!: () => void;
    w.asking = new Promise((r) => (answer = r)); // a slow phone takes a moment to say what network it is on
    const seen: boolean[] = [];
    await m.add('SG', 'Singapore', HOME, true);
    seen.push(nothingToGet(m.get())); // what the progress screen opens with on a slow phone
    const off = m.subscribe(() => seen.push(nothingToGet(m.get())));
    answer();
    await expect.poll(() => files().length).toBe(3);
    await until('idle');
    off();
    expect(seen).not.toContain(true);
  });

  it('tells the big screens only what came, and how far it is only to what shows that', async () => {
    // ten pieces a file, 100 ms apart
    m = app({ get: async (path, signal, max, onBytes) => {
      if (path.endsWith('.zip')) for (let i = 1; i <= 10; i++) { w.now += 100; onBytes?.(i); }
      return deps.get(path, signal, max);
    } });
    await m.start();
    await m.add('SG', 'Singapore', HOME, true);
    const drawn = vi.fn(), bar = vi.fn(), seen: number[] = [];
    m.subscribe(drawn);
    m.follow(() => { bar(); seen.push(m.progress().got); });
    await until('idle');
    expect(files()).toHaveLength(3);
    expect(bar.mock.calls.length - drawn.mock.calls.length).toBeGreaterThan(0);
    expect(bar.mock.calls.length - drawn.mock.calls.length).toBeLessThanOrEqual(6); // 3 seconds, twice a second
    expect(m.get().got).toBe(m.get().total);
    expect(m.progress()).toBe(m.get());
    expect(JSON.parse(w.state!).queue.every((i: { done?: boolean }) => i.done)).toBe(true); // all of it is written down
  });

  it('lets the phone put files straight into the folder, and keeps only what is right', async () => {
    const asked: string[] = [];
    let spoil = true;
    m = app({ fetch: async (path, name, signal, max, onBytes, check) => {
      asked.push(name);
      const b = spoil ? enc('x'.repeat(max)) : await deps.get(path, signal, max, onBytes);
      spoil = false;
      await check(b);
      w.disk.set(name, b);
    } });
    await m.start();
    w.calls = [];
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    expect(files()).toHaveLength(3);
    expect(asked).toHaveLength(4); // the damaged one came again
    expect(w.calls.filter((c) => c.endsWith('.zip'))).toHaveLength(3);
    for (const [sha0] of Object.entries(m.get().blocks)) expect(sha(new TextDecoder().decode(w.disk.get(`${sha0}.zip`)!))).toBe(sha0);
  });

  it('waits for Wi-Fi, unless told to use mobile data, and only this once', async () => {
    w.mobile = true;
    await m.add('SG', 'Singapore', HOME, true);
    await until('wifi');
    expect(w.calls).toEqual([]);
    await m.resume(true);
    expect(m.get().status).toBe('idle');
    await m.add('MY', 'Malaysia', HOME);
    await until('wifi');
    w.mobile = false;
    await m.netChanged();
    expect(m.get().status).toBe('idle');
  });

  it('stops when Wi-Fi turns into mobile data halfway', async () => {
    let open!: () => void;
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    w.gate = new Promise((r) => (open = r));
    await m.add('MY', 'Malaysia', HOME);
    await until('running');
    w.mobile = true;
    await m.netChanged();
    expect(m.get().status).toBe('wifi');
    open();
  });

  it('pauses, stays paused after a restart, and carries on without fetching anything twice', async () => {
    let n = 0;
    w.fail = (p) => { if (p.endsWith('.zip') && ++n > 1) { w.fail = null; w.gate = new Promise(() => {}); throw Object.assign(new Error('busy'), { status: 503 }); } };
    await m.add('SG', 'Singapore', HOME, true);
    await expect.poll(() => files().length).toBeGreaterThan(0);
    await m.pause();
    const had = files();
    m = app();
    await m.start();
    expect(m.get().status).toBe('paused');
    w.gate = null;
    w.calls = [];
    await m.resume();
    expect(files()).toHaveLength(3);
    for (const f of had) expect(w.calls.some((c) => c.endsWith(f))).toBe(false);
  });

  it('never keeps a file that differs from the manifest', async () => {
    w.bad = 'sg_area_1_0_0.zip';
    await m.add('SG', 'Singapore', HOME, true);
    await until('error');
    expect(files()).not.toContain('sg_area_1_0_0.zip');
    w.bad = '';
    await m.resume();
    expect(files()).toHaveLength(3);
  });

  it('downloads nothing when the manifest signature is wrong', async () => {
    w.badSignature = true;
    await m.add('SG', 'Singapore', HOME, true);
    await until('error');
    expect(w.disk.size).toBe(0);
  });

  it('says how much to free up when the phone is full', async () => {
    w.free = 99e6;
    await m.add('SG', 'Singapore', HOME, true);
    await until('full');
    expect(m.get().short).toBe(1e6 + m.get().total);
    w.free = 1e9;
    await m.resume();
    expect(files()).toHaveLength(3);
  });

  it('starts again from the new map when it is rebuilt during a download', async () => {
    w.fail = (p) => {
      if (!p.includes('sg_street')) return;
      w.fail = null;
      w.releases.SG!['2026.12.02-1'] = build('sg', 'two');
      throw Object.assign(new Error('old'), { status: 404, code: 'old_version' });
    };
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    expect(m.get().countries.SG!.version).toBe('2026.12.02-1');
    expect(files()).toHaveLength(3);
    expect(blocksOnDisk()).toBe(3);
  });
});

describe('looking after space', () => {
  beforeEach(async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    await m.add('MY', 'Malaysia', HOME);
    await until('idle');
  });

  it('looks for a newer map once an hour, fetching only what changed', async () => {
    w.calls = [];
    w.now += 50 * 60_000;
    await m.check();
    expect(w.calls).toEqual([]);
    w.releases.SG!['2026.12.09-3'] = build('sg', 'two');
    w.now += 11 * 60_000;
    w.calls = [];
    m = app();
    await m.start();
    await expect.poll(() => m.get().countries.SG!.version).toBe('2026.12.09-3');
    expect(w.calls.filter((c) => c.endsWith('.zip'))).toEqual(['/maps/SG/2026.12.09-3/sg_area_1_0_0.zip']);
    expect(blocksOnDisk()).toBe(6);
    expect([...w.disk.keys()].filter((k) => k.endsWith('.json')).sort()).toEqual(['MY.2026.12.01-1.json', 'SG.2026.12.09-3.json']);
  });

  it('looks again whenever Zia starts, so that a new version of it does not go on with an old map', async () => {
    await expect.poll(() => m.get().checked).toBeGreaterThan(0);
    w.releases.SG!['2026.12.09-3'] = build('sg', 'two');
    w.now += 60_000;
    m = app();
    await m.start();
    await expect.poll(() => m.get().countries.SG!.version).toBe('2026.12.09-3');
  });

  describe('a newer map', () => {
    const NEW = '2026.12.09-3';
    const news = async () => { w.releases.SG![NEW] = build('sg', 'two'); w.now += 2 * 86400_000; w.calls = []; await m.check(); };
    const zips = () => w.calls.filter((c) => c.endsWith('.zip')).length;

    it('is noticed on mobile data, and waits for Wi-Fi', async () => {
      w.mobile = true;
      await news();
      expect(updates(m.get())).toMatchObject({ codes: ['SG'], began: false, ask: true, bytes: Object.values(m.get().blocks).filter((b) => b.cc === 'SG').reduce((n, b) => n + b.bytes, 0) });
      expect(w.calls).toEqual(['/maps/SG', '/maps/MY']); // no more data than that
      await m.later();
      expect(updates(m.get())).toMatchObject({ ask: false });
      w.mobile = false;
      await m.netChanged();
      await expect.poll(() => m.get().countries.SG!.version).toBe(NEW);
      expect(updates(m.get())).toBeNull();
    });

    it('comes on mobile data when told to, and only that once', async () => {
      w.mobile = true;
      await news();
      await m.updateNow();
      expect(m.get().countries.SG!.version).toBe(NEW);
      w.releases.SG!['2026.12.20-9'] = build('sg', 'three');
      w.now += 2 * 86400_000;
      await m.check();
      expect(updates(m.get())).toMatchObject({ began: false, ask: true });
    });

    it('takes the roads along: one question, one size, one yes', async () => {
      let found: { codes: string[]; key: string; bytes: number } | null = null;
      const side = { look: vi.fn(async () => { found = { codes: ['SG'], key: 'roads SG 2', bytes: 41e6 }; }), news: () => found, begin: vi.fn(() => { found = null; }), halt: vi.fn(), subscribe: () => undefined };
      m.with(side);
      w.mobile = true;
      await news();
      const maps = Object.values(m.get().blocks).filter((b) => b.cc === 'SG').reduce((n, b) => n + b.bytes, 0);
      expect(updates(m.get())).toMatchObject({ codes: ['SG'], bytes: maps + 41e6, ask: true });
      expect(side.begin).not.toHaveBeenCalled();
      await m.updateNow();
      expect(side.begin).toHaveBeenCalledOnce();
      expect(updates(m.get())).toBeNull();
      // only the roads are new
      w.now += 2 * 86400_000;
      await m.check();
      expect(updates(m.get())).toMatchObject({ codes: ['SG'], bytes: 41e6, began: false, ask: true });
      await m.netChanged();
      expect(side.halt).toHaveBeenCalled();
      w.mobile = false;
      await m.netChanged();
      expect(side.begin).toHaveBeenCalledTimes(2);
    });

    it('only says so when updates are off', async () => {
      await m.setPrefs({ autoUpdate: false });
      await news();
      expect(zips()).toBe(0);
      expect(updates(m.get())?.ask).toBe(true);
      await m.setPrefs({ autoUpdate: true });
      await expect.poll(() => m.get().countries.SG!.version).toBe(NEW);
    });

    it('does not start by itself while downloads are paused', async () => {
      await m.pause();
      await news();
      expect(zips()).toBe(0);
      await m.updateNow();
      expect(m.get().countries.SG!.version).toBe(NEW);
    });

    it('asks again when Wi-Fi is lost on the way', async () => {
      let open = () => {};
      w.gate = new Promise((r) => { open = r; });
      const going = news();
      open(); w.gate = null;
      await going;
      await expect.poll(() => m.get().countries.SG!.version).toBe(NEW);
      w.releases.SG!['2026.12.20-9'] = build('sg', 'three');
      w.fail = (path) => { if (path.endsWith('.zip')) { w.mobile = true; w.fail = null; throw Object.assign(new Error('gone'), { status: 400 }); } };
      w.now += 2 * 86400_000;
      await m.check();
      await until('wifi');
      expect(updates(m.get())).toMatchObject({ codes: ['SG'], began: true, ask: true });
    });

    it('does not change a map someone is looking at', async () => {
      await m.view(true);
      await news();
      await expect.poll(() => m.get().countries.SG!.whole).toBe(true);
      expect(m.get().countries.SG!.version).toBe('2026.12.01-1');
      expect(await m.read(Object.keys(m.get().blocks)[0]!)).not.toBeNull();
      await m.view(false);
      expect(m.get().countries.SG).toMatchObject({ version: NEW });
      expect(m.get().countries.SG!.next).toBeUndefined();
      expect(blocksOnDisk()).toBe(6);
    });

    it('is shown at the next start if Zia was closed first', async () => {
      await m.view(true);
      await news();
      await expect.poll(() => m.get().countries.SG!.whole).toBe(true);
      m = app();
      await m.start();
      expect(m.get().countries.SG!.version).toBe(NEW);
    });
  });

  it('never swaps to an older map', async () => {
    delete w.releases.SG!['2026.12.01-1'];
    w.releases.SG!['2026.11.01-1'] = build('sg', 'zero');
    await m.add('SG', 'Singapore', FAR);
    await expect.poll(() => m.get().status).not.toBe('running');
    expect(m.get().countries.SG!.version).toBe('2026.12.01-1');
  });

  it(`removes a country unused for ${UNUSED_DAYS} days, never home`, async () => {
    w.now += (UNUSED_DAYS + 1) * 86400_000;
    m = app();
    await m.start();
    expect(Object.keys(m.get().countries)).toEqual(['SG']);
    expect(blocksOnDisk()).toBe(3);
  });

  it('keeps a country for another 45 days when asked', async () => {
    w.now += 44 * 86400_000;
    await m.keep('MY');
    w.now += 5 * 86400_000;
    m = app();
    await m.start();
    expect(Object.keys(m.get().countries)).toEqual(['SG', 'MY']);
  });

  it('over the limit, drops the parts away from home', async () => {
    await m.setPrefs({ limit: 1 });
    expect(files()).toEqual(['sg_area_1_0_0.zip', 'sg_island_1_0_0.zip', 'sg_street_1_0_0.zip']);
    expect(blocksOnDisk()).toBe(3);
  });

  it('fetches home again if the system cleared it', async () => {
    for (const k of [...w.disk.keys()]) if (k.endsWith('.zip')) w.disk.delete(k);
    m = app();
    await m.start();
    await until('idle');
    await expect.poll(() => files()).toEqual(['sg_area_1_0_0.zip', 'sg_island_1_0_0.zip', 'sg_street_1_0_0.zip']);
  });

  it('gets the whole country, and removes a country', async () => {
    await m.addAll('SG');
    await until('idle');
    await expect.poll(() => files().filter((f) => f.startsWith('sg'))).toHaveLength(4);
    await m.remove('MY');
    expect(files()).toHaveLength(4);
    expect(blocksOnDisk()).toBe(4);
  });

  it('leaves nothing behind after signing out', async () => {
    await m.clear();
    expect(w.disk.size).toBe(0);
    expect(w.state).not.toContain('SG');
    expect(w.state).not.toContain(String(HOME.lon));
  });
});

describe('looking around', () => {
  beforeEach(async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
  });

  it('fetches what is looked at, once, and lets it go again', async () => {
    await m.look('SG', ['sg_street_1_10_0.zip', 'sg_street_1_0_0.zip', 'nonsense']);
    await expect.poll(() => files()).toContain('sg_street_1_10_0.zip');
    expect(w.calls.filter((c) => c.endsWith('sg_street_1_0_0.zip'))).toHaveLength(1);
    await m.setPrefs({ limit: 1 });
    expect(files()).not.toContain('sg_street_1_10_0.zip');
    expect(files()).toHaveLength(3);
  });

  it('can be stopped without touching other downloads', async () => {
    w.mobile = true;
    await m.look('SG', ['sg_street_1_10_0.zip']);
    await until('wifi');
    await m.add('MY', 'Malaysia', HOME);
    await m.stopLooking();
    await until('wifi');
    w.mobile = false;
    await m.resume();
    expect(files().filter((f) => f.startsWith('sg'))).toHaveLength(3);
    expect(files().filter((f) => f.startsWith('my'))).toHaveLength(3);
  });

  it('counts a country as used when it is viewed', async () => {
    await m.add('MY', 'Malaysia', HOME);
    await until('idle');
    w.now += 44 * 86400_000;
    await m.seen('MY', new Set(['my_area_1_0_0.zip']));
    w.now += 40 * 86400_000;
    m = app();
    await m.start();
    expect(Object.keys(m.get().countries)).toEqual(['SG', 'MY']);
  });
});

// The map stood empty after the first download was cut off and Zia was opened again
describe('never leaves the map empty', () => {
  const all = ['sg_area_1_0_0.zip', 'sg_island_1_0_0.zip', 'sg_street_1_0_0.zip'];
  // closed in the middle of the first download, with one file here
  const cut = async (first = 'island') => {
    w.fail = (p) => { if (p.endsWith('.zip') && !p.includes(first)) throw new Error('cut off'); };
    await m.add('SG', 'Singapore', HOME, true);
    await until('error');
    expect(files()).toHaveLength(1);
    w.fail = null;
  };

  it('carries on by itself when Zia comes to the front again', async () => {
    await cut();
    await m.wake();
    await until('idle');
    expect(files()).toEqual(all);
  });
  it('carries on after a new start, also when asking for newer maps gets no answer', async () => {
    await cut();
    w.fail = (p) => { if (p === '/maps/SG') throw new Error('no answer'); };
    m = app();
    await m.start();
    await expect.poll(files).toEqual(all);
  });
  it('lets go of the first map at once when a newer one is out, as the first has holes', async () => {
    await cut();
    w.releases.SG!['2026.12.09-3'] = build('sg', 'two');
    await m.view(true); // they are looking at it
    w.fail = (p) => { if (p.endsWith('.zip')) throw new Error('slow'); };
    m = app();
    await m.start();
    await m.view(true);
    await until('error');
    expect(m.get().countries.SG).toMatchObject({ version: '2026.12.09-3' });
    expect(m.get().countries.SG!.next).toBeUndefined();
    expect(awaited(m.get(), false)).toBe(true); // and says that it is on its way
    w.fail = null;
    await m.wake();
    await until('idle');
    expect(files()).toEqual(all);
    expect([...w.disk.keys()].filter((k) => k.endsWith('.json'))).toEqual(['SG.2026.12.09-3.json']);
  });
  it('helps a phone where that newer map already waits behind the empty one', async () => {
    await cut('nothing').catch(() => undefined);
    w.fail = null;
    const NEW = '2026.12.09-3', old = JSON.parse(w.state!);
    w.releases.SG![NEW] = build('sg', 'two');
    old.countries.SG.next = NEW;
    old.queue = old.queue.map((i: object) => ({ ...i, fresh: true }));
    w.state = JSON.stringify(old);
    w.disk.set(`SG.${NEW}.json`, enc(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(w.disk.get('SG.2026.12.01-1.json')!)), version: NEW, archives: archives(build('sg', 'two'), false) })));
    m = app();
    await m.start();
    await m.view(true);
    await expect.poll(() => m.get().countries.SG!.version).toBe(NEW);
    await expect.poll(files).toEqual(all);
  });
  it('notices files that the phone cleared while Zia was in the background', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    w.disk.clear();
    await m.wake();
    await until('idle');
    await expect.poll(files).toEqual(all);
    expect(await m.manifest('SG')).not.toBeNull();
    expect(blocksOnDisk()).toBe(3);
  });
  it('gets the list of files again when it was cut off while it was written', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    w.disk.set('SG.2026.12.01-1.json', enc('{"format": 4, "cou'));
    m = app();
    await m.start();
    expect(await m.manifest('SG')).toBeNull();
    await expect.poll(() => m.manifest('SG')).not.toBeNull();
    expect(files()).toEqual(all);
  });
  it('gets a file again that is gone or damaged when the map opens it', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    const [gone, bad, good] = Object.keys(m.get().blocks) as [string, string, string];
    w.disk.delete(`${gone}.zip`);
    w.disk.set(`${bad}.zip`, enc('x'));
    expect(await m.read(gone)).toBeNull();
    expect(await m.spoiled(bad)).toBe(true);
    expect(await m.spoiled(good)).toBe(false);
    expect(files()).toHaveLength(1);
    await m.look('SG', all);
    await until('idle');
    expect(files()).toEqual(all);
  });
  it('fetches what is looked at also while a newer map is on its way', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    w.releases.SG!['2026.12.09-3'] = build('sg', 'two');
    w.fail = (p) => { if (p.endsWith('.zip')) throw new Error('slow'); };
    w.now += 2 * 86400_000;
    await m.view(true);
    await m.check();
    await until('error');
    expect(m.get().countries.SG).toMatchObject({ version: '2026.12.01-1', next: '2026.12.09-3' });
    expect(awaited(m.get(), false)).toBe(false); // quietly, as what is in view is here
    expect(awaited(m.get(), true)).toBe(true);
    w.fail = null;
    await m.look('SG', ['sg_street_1_10_0.zip']);
    await expect.poll(files).toContain('sg_street_1_10_0.zip');
  });
  it('says so when the list of files itself cannot be had', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    for (const k of [...w.disk.keys()]) if (k.endsWith('.zip')) w.disk.delete(k);
    w.online = false;
    m = app();
    await m.start();
    await until('offline');
    expect(m.get().queue.every((i) => i.done)).toBe(true);
    expect(awaited(m.get(), true)).toBe(true);
    w.online = true;
    await m.netChanged();
    await expect.poll(files).toEqual(all);
  });
});

describe('Light 3D', () => {
  const all = ['sg_area_1_0_0.zip', 'sg_island_1_0_0.zip', 'sg_street_1_0_0.zip'];
  it('never fetches the finest level, not for home, nor when looked at, nor for a whole country', async () => {
    await m.setLook('light');
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    expect(files()).toEqual(all.slice(0, 2));
    await m.look('SG', ['sg_street_1_10_0.zip']);
    await m.addAll('SG');
    await until('idle');
    expect(files()).toEqual(all.slice(0, 2));
    expect(w.calls.filter((c) => c.includes('street'))).toEqual([]);
  });
  it('is there at once without internet and frees what it does not need; the full map fetches only that', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    w.online = false; w.calls.length = 0;
    await m.setLook('light');
    expect(files()).toEqual(all.slice(0, 2));
    expect(blocksOnDisk()).toBe(2);
    expect(m.get().status).toBe('idle');
    expect(w.calls).toEqual([]);
    w.online = true;
    await m.setLook('full');
    await until('idle');
    expect(files()).toEqual(all);
    expect(w.calls.filter((c) => c.endsWith('.zip'))).toEqual(['/maps/SG/2026.12.01-1/sg_street_1_0_0.zip']);
    expect(Object.values(m.get().blocks).every((b) => b.pin)).toBe(true);
  });
  it('chosen in the middle of an update, still ends with the new map', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    w.releases.SG!['2026.12.08-1'] = { ...build('sg', 'two'), 'sg_street_1_0_0.zip': 'street new' };
    w.now += 2 * 3_600_000;
    w.fail = (p) => { if (p.endsWith('.zip')) throw new Error('cut off'); };
    await m.check();
    await until('error');
    expect(m.get().countries.SG!.next).toBe('2026.12.08-1');
    w.fail = null;
    await m.setLook('light');
    await until('idle');
    expect(m.get().countries.SG).toMatchObject({ version: '2026.12.08-1' });
    expect(m.get().countries.SG!.next).toBeUndefined();
    expect(files()).toEqual(all.slice(0, 2));
  });
  it('does not carry on with a download that was paused', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await m.pause();
    await m.setLook('light');
    expect(m.get().status).toBe('paused');
  });
});

describe('the 2D map', () => {
  const at = (zoom: number, p = HOME) => web(p).map((v) => Math.floor(v * 2 ** zoom)) as [number, number];
  const name = (lod: string, [i, j]: [number, number]) => `sg_${lod}_1_${i}_${j}.zip`;
  const flat = { [name('wide', at(8))]: 'wide', [name('near', at(12))]: 'near', [name('near', at(12, FAR))]: 'near far' };
  const solid = ['sg_area_1_0_0.zip', 'sg_island_1_0_0.zip', 'sg_street_1_0_0.zip'];
  const home = Object.keys(flat).slice(0, 2).sort();
  beforeEach(() => { w.releases.SG!['2026.12.01-1'] = { ...build('sg', 'one'), ...flat }; });

  it('lies where it belongs: a web tile holds its place, and its box in the metres of the map does too', () => {
    const back = unweb(...web(HOME));
    expect([back.lon, back.lat]).toEqual([expect.closeTo(HOME.lon, 9), expect.closeTo(HOME.lat, 9)]);
    const found = parseManifest(JSON.stringify({ format: 4, country: 'SG', version: '1', origin_lonlat: [HOME.lon, HOME.lat], lods: { island: { tile: 16000 }, area: { tile: 2000 }, street: { tile: 500 } },
      archives: [], flat: { archives: archives(flat, true), zooms: { wide: [8, 11], near: [12, 14] } } }), 'SG', '1');
    const [west, south, east, north] = box(found, found.flat!.archives.find((a) => a.lod === 'near')!);
    expect(west <= 0 && south <= 0 && east >= 0 && north >= 0).toBe(true);
    expect(east - west).toBeCloseTo(40_075_017 / 4096 * Math.cos(HOME.lat * Math.PI / 180), -2);
    expect(north - south).toBeGreaterThan(9_600);
  });
  it('fetches only its own files, and the others only theirs', async () => {
    await m.setLook('flat');
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    expect(files()).toEqual(home);
    await m.look('SG', [name('near', at(12, FAR)), 'sg_street_1_10_0.zip']);
    await until('idle');
    expect(files()).toHaveLength(3);
    expect(w.calls.filter((c) => /street|area|island/.test(c))).toEqual([]);
  });
  it('lets go of the 3D map only once it is here itself', async () => {
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    expect(files()).toEqual(solid);
    w.online = false;
    await m.setLook('flat');
    await until('offline');
    expect(files()).toEqual(solid);
    w.online = true;
    await m.netChanged();
    await until('idle');
    expect(files()).toEqual(home);
    expect(blocksOnDisk()).toBe(2);
    await m.setLook('light');
    await until('idle');
    expect(files()).toEqual(solid.slice(0, 2));
  });
  it('finds a 2D map that joined the same map later', async () => {
    w.releases.SG!['2026.12.01-1'] = build('sg', 'one');
    await m.add('SG', 'Singapore', HOME, true);
    await until('idle');
    expect((await m.manifest('SG'))!.flat).toBeUndefined();
    w.releases.SG!['2026.12.01-1'] = { ...build('sg', 'one'), ...flat };
    await m.setLook('flat');
    await until('idle');
    expect(files()).toEqual(home);
    expect((await m.manifest('SG'))!.flat).toBeDefined();
  });
  it('leaves a country alone that has none', async () => {
    await m.add('MY', 'Malaysia', HOME, true);
    await until('idle');
    const before = files();
    await m.setLook('flat');
    await until('idle');
    expect(files()).toEqual(before);
  });
  it('is refused with an odd level or zoom', () => {
    const [one] = archives(flat, true);
    const say = (f: object) => () => parseManifest(JSON.stringify({ format: 4, country: 'SG', version: '1', origin_lonlat: [1, 1], lods: { island: { tile: 1 }, area: { tile: 1 }, street: { tile: 1 } }, archives: [], flat: f }), 'SG', '1');
    expect(say({ archives: [one], zooms: { wide: [8, 11] } })).toThrow();
    expect(say({ archives: [{ ...one, lod: 'street' }], zooms: { wide: [8, 11], near: [12, 14] } })).toThrow();
  });
});
