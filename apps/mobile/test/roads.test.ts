import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import type { Fetch } from '../src/maps/engine.ts';
import { areaOf, areaToSearch, cellOf, cellsAway, pathOf, Roads } from '../src/roads/roads.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const TILE = 'sg_roads_2_526735.gph.gz';
function setup() {
  const w = { version: '2026.12.25-3', files: { [TILE]: 'roads', 'sg_names_526735.json.gz': 'names' } as Record<string, string>, bad: '', free: 1e9, asked: [] as string[], disk: new Map<string, Uint8Array>(), gone: 0, extra: {} as object };
  const make = (fetch?: Fetch) => new Roads({
    fetch,
    get: async (path) => {
      w.asked.push(path);
      if (w.gone-- > 0) throw new Error('no connection');
      const name = path.split('/')[4];
      if (!name) return bytes(JSON.stringify({ version: w.version }));
      if (name === 'manifest.json') return bytes(JSON.stringify({ format: 1, kind: 'roads', country: 'SG', version: w.version, archives: Object.entries(w.files).map(([file, x]) => ({ file, bytes: x.length, sha256: sha(bytes(x)) })), ...w.extra }));
      return bytes(name === w.bad ? 'wrong' : w.files[name]!);
    },
    sha256: async (b) => sha(b), checkSignature: async () => undefined, free: async () => w.free, wait: async () => undefined,
    files: {
      list: async (f) => [...new Set([...w.disk.keys()].filter((k) => k.startsWith(`${f}/`)).map((k) => k.split('/')[1]!))],
      size: async (n) => w.disk.get(n)?.length ?? null, read: async (n) => w.disk.get(n) ?? null,
      write: async (n, b) => void w.disk.set(n, b),
      remove: async (n) => { for (const k of [...w.disk.keys()]) if (k === n || k.startsWith(`${n}/`)) w.disk.delete(k); },
    },
  });
  return { w, make };
}

it('puts tiles where the route finder looks for them, and nothing anywhere else', () => {
  expect(pathOf(TILE)).toBe('2/000/526/735.gph.gz');
  expect(pathOf('sg_roads_0_2050.gph.gz')).toBe('0/002/050.gph.gz');
  expect(pathOf('sg_roads_1_33043.gph.gz')).toBe('1/033/043.gph.gz');
  expect(pathOf('../../x.gph.gz')).toBeNull();
});
it('knows which roads reach both ends', () => {
  expect(areaOf([{ lon: 103.85, lat: 1.3 }, { lon: 103.76, lat: 1.46 }])?.code).toBe('SG'); // over the water to Johor Bahru
  expect(areaOf([{ lon: 103.85, lat: 1.3 }, { lon: 101.7, lat: 3.1 }])?.code).toBe('MY'); // to Kuala Lumpur
  expect(areaOf([{ lon: 103.76, lat: 1.46 }], { MY: { version: '1', bytes: 1 } })?.code).toBe('MY'); // on the phone already
  expect(areaOf([{ lon: 101.7, lat: 3.1 }, { lon: 116.1, lat: 6 }])).toBeUndefined(); // over the sea
  expect(cellOf({ lon: 103.85, lat: 1.3 })).toBe('526735.json.gz');
  expect(cellsAway('526735.json.gz', { lon: 103.85, lat: 1.3 })).toBe(0);
  expect(cellsAway('528175.json.gz', { lon: 103.85, lat: 1.3 })).toBe(0.25);
});
it('can look for a place from every view', () => {
  const [sg, kl, tokyo] = [{ lon: 103.85, lat: 1.3 }, { lon: 101.7, lat: 3.1 }, { lon: 139.7, lat: 35.7 }];
  const held = { SG: { version: '1', bytes: 1 } };
  expect(areaToSearch(kl, true, sg, held).code).toBe('MY'); // close up: where the map is
  expect(areaToSearch(kl, false, sg, held).code).toBe('SG'); // from afar: no other download for a globe that stands a little off
  expect(areaToSearch(kl, false, null, {}).code).toBe('MY');
  expect(areaToSearch({ lon: 114.16, lat: 22.28 }, true, sg, held).code).toBe('HK');
  expect(areaToSearch({ lon: 121.52, lat: 25.05 }, true, sg, held).code).toBe('TW');
  expect(areaToSearch({ lon: 114.06, lat: 22.54 }, true, sg, held).code).toBe('SG'); // Shenzhen lies in the box of Hong Kong, and its roads are not all there
  expect(areaToSearch(tokyo, true, tokyo, held).code).toBe('SG');
  expect(areaToSearch(null, false, null, {}).code).toBe('SG');
});
it('downloads, is still there after a restart, and swaps for newer ones', async () => {
  const { w, make } = setup();
  const r = make();
  await r.fetch('SG');
  expect(r.get()).toEqual({ held: { SG: { version: '2026.12.25-3', bytes: 10 } }, getting: null, error: null, news: null });
  const again = make(); await again.open();
  expect(again.folder('SG')).toBe('SG/2026.12.25-3');
  w.version = '2027.01.04-4';
  await again.fetch('SG');
  expect([...w.disk.keys()].every((k) => k.startsWith('SG/2027.01.04-4/'))).toBe(true);
  await again.clear();
  expect(w.disk.size).toBe(0);
});
it('tells of newer ones for a few bytes, and tells again when Wi-Fi goes on the way', async () => {
  const { w, make } = setup();
  const r = make(); await r.fetch('SG'); await r.check();
  expect(r.get().news).toBeNull();
  w.version = '2027.01.04-4'; w.asked = [];
  await r.check();
  expect(r.get().news).toEqual({ area: 'SG', version: '2027.01.04-4' });
  expect(w.asked).toEqual(['/roads/SG']);
  const going = r.fetch('SG');
  expect(r.get()).toMatchObject({ news: null, getting: null });
  await r.halt(); await going;
  expect(r.get()).toMatchObject({ news: { version: '2027.01.04-4' }, held: { SG: { version: '2026.12.25-3' } } });
  await r.fetch('SG');
  expect(r.get()).toMatchObject({ news: null, held: { SG: { version: '2027.01.04-4' } } });
});
it('goes on when the connection is lost for a moment, and says so when it stays away', async () => {
  const { w, make } = setup();
  const r = make();
  w.gone = 2;
  await r.fetch('SG');
  expect(r.get()).toMatchObject({ held: { SG: { bytes: 10 } }, error: null });
  await r.clear();
  w.gone = 99;
  await r.fetch('SG');
  expect(r.get()).toMatchObject({ held: {}, error: expect.stringMatching('didn’t arrive') });
});
it('refuses a damaged file, and goes on from there the next time', async () => {
  const { w, make } = setup();
  const r = make();
  w.bad = 'sg_names_526735.json.gz';
  await r.fetch('SG');
  expect(r.get()).toMatchObject({ held: {}, getting: null, error: expect.stringMatching('didn’t arrive') });
  w.bad = ''; w.asked = [];
  await r.fetch('SG');
  expect(r.get().held.SG).toBeTruthy();
  expect(w.asked.some((a) => a.endsWith(TILE))).toBe(false);
});
it('lets the phone put files straight into the folder, and does not ask again for a damaged one', async () => {
  const { w, make } = setup();
  let [spoil, lost] = [true, false];
  const asked: string[] = [];
  const r = make(async (path, name, _signal, _max, _on, check) => {
    asked.push(name);
    if (lost) { lost = false; throw new Error('no connection'); }
    const b = bytes(spoil ? 'wrong' : w.files[path.split('/')[4]!]!);
    await check(b);
    w.disk.set(name, b);
  });
  await r.fetch('SG');
  expect(r.get().held).toEqual({});
  expect(asked).toEqual(['SG/2026.12.25-3/2/000/526/735.gph.gz']);
  [spoil, lost] = [false, true];
  await r.fetch('SG');
  expect(r.get().held.SG).toBeTruthy();
  expect(asked).toHaveLength(4);
  expect(w.asked.some((a) => a.endsWith('.gz'))).toBe(false);
});
it('does not trust a folder with a file missing, or a manifest that names odd files', async () => {
  const { w, make } = setup();
  await make().fetch('SG');
  w.disk.delete('SG/2026.12.25-3/2/000/526/735.gph.gz');
  const r = make(); await r.open();
  expect(r.get().held).toEqual({});
  w.version = '2026.12.26-1'; w.extra = { archives: [{ file: '../../maps.json', bytes: 1, sha256: 'a'.repeat(64) }] };
  await r.fetch('SG');
  expect(r.get().held).toEqual({});
});
it('says when the phone is full', async () => {
  const { w, make } = setup();
  w.free = 50e6;
  const r = make(); await r.fetch('SG');
  expect(r.get().error).toMatch('full');
});
