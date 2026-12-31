import { readFileSync } from 'node:fs';
import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { flatStyle, WAY_UNDER } from '../src/flat/style';
import { makeTiles, type Folder } from '../src/flat/tiles';
import { distanceAt, onScreen, pieces, under, zoomAt } from '../src/flat/view';
import { suggest } from '../src/maps/fit';
import { around, project, unweb, web, type Archive, type FlatLod, type Manifest } from '../src/maps/pack';

const at = { lon: 103.85, lat: 1.29 }, [x, y] = web(at), size = { width: 400, height: 800 };
const tile = (z: number) => [Math.floor(x * 2 ** z), Math.floor(y * 2 ** z)] as [number, number];
const a = (lod: FlatLod, [i, j]: [number, number]): Archive<FlatLod> => ({ file: `sg_${lod}_1_${i}_${j}.zip`, lod, size: 1, block: [i, j], bytes: 1, sha256: `${lod}${i}${j}` });
const [i, j] = tile(12);
const m: Manifest = {
  country: 'SG', version: '1', origin: [103.8, 1.3], lods: { island: { tile: 16000 }, area: { tile: 2000 }, street: { tile: 500 } }, archives: [],
  flat: { zooms: { wide: [8, 11], near: [12, 14] }, archives: [a('wide', tile(8)), a('near', [i, j]), a('near', [i + 5, j])] },
};

describe('where things are on the 2D map', () => {
  it('shows as much ground as the 3D map from that height', () => {
    const zoom = zoomAt(900, 800, m.origin);
    expect(distanceAt(zoom, 800, m.origin)).toBeCloseTo(900);
    const metres = 900 * 2 * Math.tan(Math.PI / 8), c = { x, y, zoom };
    const [, top] = under(0, 0, c, size), [, foot] = under(0, 800, c, size), north = unweb(x, top), south = unweb(x, foot);
    expect(project(m.origin, north.lon, north.lat)[1] - project(m.origin, south.lon, south.lat)[1]).toBeCloseTo(metres, -1);
  });
  it('finds a point of the screen again', () => {
    const c = { x, y, zoom: 15.3 }, p = onScreen(unweb(...under(33, 710, c, size)), c, size);
    expect(p.x).toBeCloseTo(33, 3); expect(p.y).toBeCloseTo(710, 3);
    expect(onScreen(at, c, size)).toMatchObject({ x: 200, y: 400 });
  });
  it('asks for what is in sight, the near files only from close by', () => {
    const [px, py] = project(m.origin, at.lon, at.lat), here: [number, number, number, number] = [px - 300, py - 300, px + 300, py + 300];
    expect(pieces(m, here, 15).map((p) => p.lod)).toEqual(['wide', 'near']);
    expect(pieces(m, here, 11.9).map((p) => p.lod)).toEqual(['wide']);
    expect(pieces({ ...m, flat: undefined }, here, 15)).toEqual([]);
  });
  it('knows the blocks that are half or all of the world, as small countries have, also beside the date line', () => {
    const wide = (size: number, i: number): Archive<FlatLod> => ({ ...a('wide', [i, 0]), size, file: `${size}_${i}` });
    const got = (lon: number, lat: number, seen: number) => {
      const land = { ...m, origin: [lon, lat] as [number, number], flat: { ...m.flat!, archives: [wide(256, 0), wide(128, 0), wide(128, 1)] } }, [px, py] = project(land.origin, seen, lat);
      const names = pieces(land, [px - 9, py - 9, px + 9, py + 9], 9).map((p) => p.file);
      expect(around(land, [{ name: '', lon: seen, lat }]).map((p) => p.file)).toEqual(names);
      return names;
    };
    expect(got(103.8, 10, 103.9)).toEqual(['256_0', '128_1']); // Singapore's side
    expect(got(-150, 60, -140)).toEqual(['256_0', '128_0']); // Alaska
    expect(got(-150, 60, 170)).toEqual(['256_0', '128_1']);
    expect(got(178, 17, -179)).toEqual(['256_0', '128_0']); // Fiji's side
  });
});

describe('how the 2D map is drawn', () => {
  it('has every country in sight, all letters from the phone, and names above the way', () => {
    const s = flatStyle(false, 'file:///maps', 'file:///letters', [{ cc: 'SG', zooms: m.flat!.zooms }, { cc: 'MY', zooms: m.flat!.zooms }]);
    expect(Object.keys(s.sources).sort()).toEqual(['near-MY', 'near-SG', 'wide-MY', 'wide-SG']);
    expect(new Set(s.layers.map((l) => l.id)).size).toBe(s.layers.length);
    expect(JSON.stringify(s)).not.toContain('http');
    const n = s.layers.findIndex((l) => l.id === WAY_UNDER);
    expect(s.layers.slice(0, n).some((l) => l.type === 'symbol')).toBe(false);
    expect(s.layers.slice(n + 1).every((l) => l.type === 'symbol')).toBe(true);
    for (const l of s.layers) if (l.type !== 'background') expect(s.sources).toHaveProperty([(l as { source: string }).source]);
  });
});

describe('the files of the 2D map', () => {
  const pack = (...names: string[]) => zipSync(Object.fromEntries([...names, 'index.json'].map((n) => [n, new Uint8Array([1, 2, 3])])));
  function phone(zips: Record<string, Uint8Array>) {
    const files = new Map<string, Uint8Array>();
    let note: string | null = null, reads = 0;
    const folder: Folder = { list: async () => [...files.keys()], write: (n, b) => void files.set(n, b), remove: (n) => void files.delete(n), note: async () => note, keep: (t) => { note = t; } };
    return { files, start: () => makeTiles(folder, async (x) => { reads++; return zips[x.sha256] ?? null; }), get reads() { return reads; } };
  }
  const w = a('wide', [1, 1]), n = a('near', [2, 2]), newer = { ...a('near', [2, 2]), sha256: 'new' };
  const zips = { [w.sha256]: pack('wide-8-1-1.pbf'), [n.sha256]: pack('near-12-2-2.pbf', 'near-14-8-8.pbf'), new: pack('near-12-2-2.pbf') };

  it('lie there once, also after a new start', async () => {
    const p = phone(zips), told: boolean[] = [];
    await p.start().lay([{ cc: 'SG', archives: [n, w] }], (whole) => told.push(whole));
    expect([...p.files.keys()]).toEqual(['SG-wide-8-1-1.pbf', 'SG-near-12-2-2.pbf', 'SG-near-14-8-8.pbf']);
    expect(told).toEqual([false, false, true]);
    await p.start().lay([{ cc: 'SG', archives: [n, w] }], () => told.push(true));
    expect(p.reads).toBe(2);
    expect(told).toHaveLength(3);
  });
  it('are laid out again when the phone cleared some', async () => {
    const p = phone(zips);
    await p.start().lay([{ cc: 'SG', archives: [n, w] }], () => undefined);
    p.files.delete('SG-near-14-8-8.pbf');
    await p.start().lay([{ cc: 'SG', archives: [n, w] }], () => undefined);
    expect(p.files.size).toBe(3);
  });
  it('of an old map or a country that went do not stay', async () => {
    const p = phone(zips), t = p.start();
    await t.lay([{ cc: 'SG', archives: [n, w] }, { cc: 'MY', archives: [w] }], () => undefined);
    await t.lay([{ cc: 'SG', archives: [newer, w] }], () => undefined);
    expect([...p.files.keys()].sort()).toEqual(['SG-near-12-2-2.pbf', 'SG-wide-8-1-1.pbf']);
    await t.forget();
    expect(p.files.size).toBe(0);
  });
  it('never go anywhere else than into their folder', async () => {
    const p = phone({ [w.sha256]: pack('../wide-8-1-1.pbf'), [n.sha256]: pack('near-12-2-2.pbf') });
    await p.start().lay([{ cc: 'SG', archives: [w, n] }], () => undefined);
    expect([...p.files.keys()]).toEqual(['SG-near-12-2-2.pbf']);
  });
});

describe('the letters of the 2D map', () => {
  it('are there for Greek, Russian, Armenian, Hebrew, Arabic, Thai, Lao and Georgian too, in both weights', () => {
    const files = unzipSync(readFileSync('assets/map/letters.zip'));
    for (const font of ['Zia', 'ZiaBold']) for (const start of [0x300, 0x400, 0x500, 0x600, 0xe00, 0x1000, 0xfe00]) expect(files[`${font}/${start}-${start + 255}.pbf`]!.length, `${font} ${start.toString(16)}`).toBeGreaterThan(20_000);
  });
});

describe('2D for the weakest phones', () => {
  it('is suggested only where there is such a map', () => {
    expect(suggest(2.8e9, undefined, true)).toBe('flat');
    expect(suggest(2.8e9)).toBe('light');
    expect(suggest(3.8e9, undefined, true)).toBe('light');
  });
  it('is suggested when 3D could not be drawn, not when it was only slow', () => {
    expect(suggest(8e9, { fps: 0 }, true)).toBe('flat');
    expect(suggest(8e9, {}, true)).toBe('flat');
    expect(suggest(8e9, { fps: 20 }, true)).toBe('light');
    expect(suggest(8e9, { slow: ['a', 'b'] }, true)).toBe('light');
  });
});
