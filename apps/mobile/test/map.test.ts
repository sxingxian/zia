import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { startDraco, unpackWith } from '../src/map/draco';
import { FURTHEST, Land, Levels, NEAREST, pieces, reach, walk } from '../src/map/levels';
import { openBlock, openTile, readUnpacked } from '../src/map/tile';
import { beside, project, type Lod, type Manifest } from '../src/maps/pack';

const a = (lod: Lod, size: number, i: number, j: number) => ({ file: `sg_${lod}_${size}_${i}_${j}.zip`, lod, size, block: [i, j] as [number, number], bytes: 1, sha256: `${lod}${size}${i}${j}` });
const m: Manifest = {
  country: 'SG', version: '1', origin: [103.8, 1.3], lods: { island: { tile: 16000 }, area: { tile: 2000 }, street: { tile: 500 } },
  archives: [a('island', 256, 0, 0), a('island', 256, -1, 0), a('area', 256, 0, 0), a('street', 8, 0, 0), a('street', 4, -1, 0)],
};

describe('levels', () => {
  const l = new Levels(m);
  it('finds the archive of a tile whatever its block size', () => {
    expect(l.archive('street', 7, 7)?.size).toBe(8);
    expect(l.archive('street', -4, 3)?.size).toBe(4);
    expect(l.archive('street', 8, 0)).toBeUndefined();
  });
  it('shows streets only close up, and always something underneath', () => {
    const kinds = (distance: number) => [...new Set(l.wanted({ x: 1000, y: 1000, distance }).map((w) => w.lod))];
    expect(kinds(NEAREST)).toEqual(['island', 'area', 'street']);
    expect(kinds(5_000)).toEqual(['island', 'area']);
    expect(kinds(FURTHEST)).toEqual(['island']);
  });
  it('asks for the nearest tiles first and stays within reach', () => {
    const w = l.wanted({ x: 1100, y: 1100, distance: 500 }).filter((x) => x.lod === 'street');
    expect(l.wanted({ x: 1100, y: 1100, distance: 500, fine: 0.55 }).filter((x) => x.lod === 'street').length).toBeLessThanOrEqual(w.length);
    expect([w[0]!.i, w[0]!.j]).toEqual([2, 2]);
    expect(w.every((x) => x.away <= reach('street', 500))).toBe(true);
    expect(w.length).toBeLessThan(25);
  });
});

describe('countries side by side', () => {
  const my: Manifest = { ...m, country: 'MY', origin: [109.5, 4.1], archives: [a('island', 256, -3, -2), a('island', 256, -3, -1), a('area', 256, -2, -1)] };
  it('puts a place on the same spot in both', () => {
    const at = beside(m, my);
    for (const p of [[103.77, 1.45], [101.7, 3.1], [116, 6], [100.3, 6.5]] as [number, number][]) {
      const [x, y] = project(m.origin, ...p);
      const [u, v] = project(my.origin, ...p);
      expect(Math.hypot(u * at.by + at.x - x, v * at.by + at.y - y)).toBeLessThan(0.001);
    }
  });
  it('mixes the tiles of both, nearest first, and leaves out a country far away', () => {
    const lands = [new Land(m, m), new Land(m, my)];
    const [x, y] = project(m.origin, 103.77, 1.45);
    const w = pieces(lands, { x, y, distance: 2_000 });
    expect(new Set(w.map((p) => p.cc))).toEqual(new Set(['SG', 'MY']));
    expect(w.every((p, i) => !i || p.away >= w[i - 1]!.away)).toBe(true);
    expect(new Set(w.map((p) => p.key)).size).toBe(w.length);
    const l = lands[1]!;
    expect(l.cell('area', ...l.middle('area', -700, -150))).toEqual([-700, -150]);
    const far = project(m.origin, -0.1, 51.5);
    expect(pieces(lands, { x: far[0], y: far[1], distance: 2_000 })).toEqual([]);
  });
  it('stops at the edge, slides along it, and never jumps across', () => {
    const free = (x: number) => x < 100;
    expect(walk({ x: 0, y: 0 }, 50, 20, 25, free)).toEqual({ x: 50, y: 20, edge: null });
    const at = walk({ x: 90, y: 0 }, 190, 80, 25, free);
    expect(at.x).toBeLessThan(100);
    expect(at.y).toBeCloseTo(80);
    expect(at.edge!.x).toBeGreaterThan(100);
    expect(walk({ x: 0, y: 0 }, 1_000, 0, 10, (x) => x < 100 || x > 200).x).toBeLessThan(100);
  });
});

// a stored zip the way Python's zipfile writes it
function zip(files: Record<string, string>) {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const [n, b] = [enc.encode(name), enc.encode(body)];
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint32(20, b.length, true); c.setUint32(24, b.length, true); c.setUint16(28, n.length, true); c.setUint32(42, at, true);
    parts.push(new Uint8Array(h.buffer), n, b);
    central.push(new Uint8Array(c.buffer), n);
    at += 30 + n.length + b.length;
  }
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(10, Object.keys(files).length, true); e.setUint32(16, at, true);
  return new Uint8Array(Buffer.concat([...parts, ...central, new Uint8Array(e.buffer)]));
}

describe('files', () => {
  it('opens a block', () => {
    const b = openBlock(zip({ 'street_0_0.glb': 'TILE', 'index.json': '{"tiles":[{"file":"street_0_0.glb","i":0,"j":0}]}' }));
    expect(b.tiles[0]!.file).toBe('street_0_0.glb');
    expect(new TextDecoder().decode(b.entry('street_0_0.glb'))).toBe('TILE');
    expect(() => b.entry('other')).toThrow();
  });
  it('refuses broken files', () => {
    expect(() => openBlock(new Uint8Array(100))).toThrow();
    expect(() => openTile(new Uint8Array(100))).toThrow();
    expect(() => readUnpacked(new Uint8Array())).toThrow();
  });
});

// a wall from a real Singapore map file: its colours are 16-bit numbers without the mark that says they stand for 0 to 1
const WALL = 'RFJBQ08CAgEBAAAACAgCCAEBBwcBA++6Lv8BEYACgBX/AohAA/8AAAABAAEAAAEACQMAAAIBAQkDAAEDAQIEBAACAQEBAQARAwEYMwEIASAEAOgOggAAKXnG3gAAlTwAoGc5JS9QHQAAAAB/6vBZBgC4tQEAAAAA//8AAM3MDEEAAAAAM3tsRZmZUUEQAAMBAAsDATAbAQQBDAQAUmJMABoCAQIA0CsPECAAAP8DAAD/AQAACgEBAQAOAwE4KwEIAwCOhACA5Dn7AAAAAAC0egAA//8AAA==';
// the builder painted it (0.72, 0.74, 0.76), which is 122, 130, 138 in linear light
it('keeps the colours of the buildings', async () => {
  const code = readFileSync(createRequire(import.meta.url).resolve('three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js'), 'utf8');
  const make = new Function('module', 'exports', 'require', '__dirname', '__filename', `${code};return DracoDecoderModule`)({}, {}, createRequire(import.meta.url), '', '');
  const wasm = new Uint8Array(readFileSync(`${import.meta.dirname}/../public/draco/draco_decoder.wasm`));
  const { meshes } = readUnpacked(unpackWith(await startDraco(make, wasm.buffer), new Uint8Array(Buffer.from(WALL, 'base64')), [0, 214, 0, 1, 2], 1000, 3000));
  expect([...meshes[0]!.colors.subarray(0, 4)]).toEqual([122, 130, 138, 255]);
});

describe('the line of a way', () => {
  it('turns its corners round and keeps its ends', async () => {
    const { rounded } = await import('../src/map/line.ts');
    const way = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40.2, y: 0.1 }, { x: 40, y: 30 }, { x: 38, y: 0 }]; // a corner, a kink, and straight back
    const out = rounded(way);
    expect([out[0], out.at(-1)]).toEqual([way[0], way.at(-1)]);
    const turns = out.slice(1, -1).map((b, i) => {
      const [a, c] = [out[i]!, out[i + 2]!];
      const d = Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
      return Math.min(d, 2 * Math.PI - d);
    });
    expect(turns.length).toBeGreaterThan(8);
    expect(turns.filter((t) => t > 0.8).length).toBeLessThanOrEqual(2); // only the tip of the way back
    expect(rounded([{ x: 0, y: 0 }, { x: 9, y: 0, tint: '#1' }, { x: 9, y: 9, tint: '#2' }])).toHaveLength(3); // another line starts there
    expect(rounded([])).toEqual([]);
  });
});
