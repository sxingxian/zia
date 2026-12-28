// Which tiles to show for a view. Pure, tested in Node. Coordinates are the pack's: metres, x east, y north.
import { beside, type Archive, type Lod, type Manifest } from '../maps/pack.ts';

export type View = { x: number; y: number; distance: number; fine?: number }; // the point in the middle, how far the camera is from it, and how much of the street level a slow phone shows: 0 on Light 3D
export type Want = { lod: Lod; i: number; j: number; archive: Archive; away: number };

export const NEAREST = 90;
export const FURTHEST = 60_000; // from here on it is the globe's turn (step 4)

// How far the camera leans from looking straight down, radians. By itself it looks along the streets close up and
// down on the map from high above; `tip` is what a finger added. Low over the ground it may look almost to the horizon.
const soft = (d: number, from: number, to: number) => { const t = Math.min(1, Math.max(0, Math.log(d / from) / Math.log(to / from))); return t * t * (3 - 2 * t); };
const LEAST = 0.05;
export const most = (d: number) => 1.42 - 0.77 * soft(d, 1_500, 25_000);
export const usual = (d: number) => 1 - 0.65 * soft(d, 500, 25_000);
export const lean = (d: number, tip: number) => Math.min(most(d), Math.max(LEAST, usual(d) + tip));
// a finger moves on from what is seen, not from beyond the limit
export const tipped = (d: number, tip: number, by: number) => lean(d, lean(d, tip) - usual(d) + by) - usual(d);

// On the way somewhere the camera stands behind the person. The tilt up to `tip` from which no building stands between the two:
// among towers it looks down from higher up. `roof` is the height at so many metres east and north of the person
export function clearTip(d: number, tip: number, turn: number, roof: (east: number, north: number) => number) {
  for (let t = tip; ; t -= 0.1) {
    const down = lean(d, t);
    if (down <= LEAST) return t;
    let free = true;
    for (let f = 0.06; f <= 1 && free; f += 0.02) free = roof(Math.sin(turn) * Math.sin(down) * d * f, -Math.cos(turn) * Math.sin(down) * d * f) <= Math.cos(down) * d * f;
    if (free) return t;
  }
}

// How far around the middle each level reaches, in metres; 0 = not shown
export function reach(lod: Lod, d: number, light = false) {
  if (light && lod === 'street') return 0;
  if (light && lod === 'area') return d > 14_000 ? 0 : Math.min(5_000, 1_500 + d);
  if (lod === 'street') return d > 2_200 ? 0 : Math.min(1_300, 300 + d, 2_100 - d * 0.6); // from higher up less of it can be told apart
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
      const r = reach(lod, v.distance, v.fine === 0) * (lod === 'street' ? v.fine ?? 1 : 1);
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

export type Piece = Want & { cc: string; key: string }; // `away` in the metres of the map all countries share

// One country on the shared map: the map of the country opened first, which the others are laid beside
export class Land {
  readonly cc: string;
  readonly version: string;
  readonly levels: Levels;
  readonly x: number;
  readonly y: number;
  readonly by: number;
  private box: [number, number, number, number];
  constructor(base: Manifest, m: Manifest) {
    this.cc = m.country;
    this.version = m.version;
    this.levels = new Levels(m);
    this.box = this.levels.bounds();
    const at = beside(base, m);
    [this.x, this.y, this.by] = [at.x, at.y, at.by];
  }
  key(lod: Lod, i: number, j: number) { return `${this.cc},${lod},${i},${j}`; }
  // the tile a place is in
  cell(lod: Lod, x: number, y: number): [number, number] {
    const t = this.levels.tile(lod) * this.by;
    return [Math.floor((x - this.x) / t), Math.floor((y - this.y) / t)];
  }
  // the middle of a tile
  middle(lod: Lod, i: number, j: number): [number, number] {
    const t = this.levels.tile(lod) * this.by;
    return [(i + 0.5) * t + this.x, (j + 0.5) * t + this.y];
  }
  wanted(v: View): Piece[] {
    const own = { x: (v.x - this.x) / this.by, y: (v.y - this.y) / this.by, distance: v.distance / this.by, fine: v.fine };
    const r = reach('island', own.distance);
    const [w, s, e, n] = this.box;
    if (own.x < w - r || own.y < s - r || own.x > e + r || own.y > n + r) return [];
    return this.levels.wanted(own).map((t) => ({ ...t, away: t.away * this.by, cc: this.cc, key: this.key(t.lod, t.i, t.j) }));
  }
}

const COARSE = { island: 0, area: 1, street: 2 };
// What every country gives to a view, nearest first and at the same distance the coarser one first
export const pieces = (lands: Iterable<Land>, v: View) => [...lands].flatMap((l) => l.wanted(v)).sort((a, b) => a.away - b.away || COARSE[a.lod] - COARSE[b.lod]);

// Walk towards a place in steps and stop where there is no map; slide along the edge if one of the two directions is free
export function walk(from: { x: number; y: number }, x: number, y: number, step: number, free: (x: number, y: number) => boolean) {
  const n = Math.min(8, Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / step)));
  const [dx, dy] = [(x - from.x) / n, (y - from.y) / n];
  const at = { x: from.x, y: from.y, edge: null as { x: number; y: number } | null };
  for (let i = 0; i < n; i++) {
    if (free(at.x + dx, at.y + dy)) { at.x += dx; at.y += dy; continue; }
    at.edge ??= { x: at.x + dx, y: at.y + dy };
    if (dx && free(at.x + dx, at.y)) at.x += dx;
    else if (dy && free(at.x, at.y + dy)) at.y += dy;
    else break;
  }
  return at;
}
