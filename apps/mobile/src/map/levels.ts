// Which tiles to show for a view. Pure, tested in Node. Coordinates are the pack's: metres, x east, y north.
import type { Archive, Lod, Manifest } from '../maps/pack.ts';

export type View = { x: number; y: number; distance: number }; // the point in the middle, and how far the camera is from it
export type Want = { lod: Lod; i: number; j: number; archive: Archive; away: number };

export const NEAREST = 90;
export const FURTHEST = 60_000; // from here on it is the globe's turn (step 4)

// How far around the middle each level reaches, in metres; 0 = not shown
export function reach(lod: Lod, d: number) {
  if (lod === 'street') return d > 2_200 ? 0 : Math.min(1_300, 300 + d);
  if (lod === 'area') return d > 14_000 ? 0 : Math.min(9_000, 1_800 + d * 1.1);
  return Math.min(60_000, 9_000 + d);
}

export class Levels {
  private at = new Map<string, Archive>();
  private sizes = new Map<Lod, number[]>();
  constructor(private m: Manifest) {
    for (const a of m.archives) {
      this.at.set(`${a.lod},${a.size},${a.block[0]},${a.block[1]}`, a);
      const s = this.sizes.get(a.lod) ?? [];
      if (!s.includes(a.size)) this.sizes.set(a.lod, [...s, a.size]);
    }
  }
  get origin() { return this.m.origin; }
  tile(lod: Lod) { return this.m.lods[lod].tile; }

  // the archive that would hold this tile, if the country has anything there
  archive(lod: Lod, i: number, j: number) {
    for (const s of this.sizes.get(lod) ?? []) {
      const a = this.at.get(`${lod},${s},${Math.floor(i / s)},${Math.floor(j / s)}`);
      if (a) return a;
    }
    return undefined;
  }

  // The overview of the spot itself first, then everything nearest first, so there is never a hole
  wanted(v: View): Want[] {
    const out: Want[] = [];
    for (const lod of ['island', 'area', 'street'] as const) {
      const r = reach(lod, v.distance);
      if (!r) continue;
      const t = this.tile(lod);
      for (let i = Math.floor((v.x - r) / t); i * t <= v.x + r; i++) for (let j = Math.floor((v.y - r) / t); j * t <= v.y + r; j++) {
        const away = Math.hypot(Math.max(i * t - v.x, 0, v.x - (i + 1) * t), Math.max(j * t - v.y, 0, v.y - (j + 1) * t));
        const archive = away <= r ? this.archive(lod, i, j) : undefined;
        if (archive) out.push({ lod, i, j, archive, away });
      }
    }
    return out.sort((a, b) => a.away - b.away); // stable: at the same distance the coarser one stays first
  }

  // the country's box, west, south, east, north
  bounds(): [number, number, number, number] {
    const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const a of this.m.archives) {
      const side = a.size * this.tile(a.lod);
      const [x, y] = [a.block[0] * side, a.block[1] * side];
      b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x + side); b[3] = Math.max(b[3], y + side);
    }
    return b;
  }
}
