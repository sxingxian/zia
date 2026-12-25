// Which of NASA's squares (zia-maps pipeline/earth.py) the globe needs where someone looks. Pure, tested in Node.
import type { Lod } from '../maps/pack.ts';
import type { Spot } from './sky.ts';

export type Square = { lod: Lod; i: number; j: number }; // counted east from 180 W and south from the North Pole
export const SPAN: Record<Lod, number> = { island: 22.5, area: 11.25, street: 5.625 }; // degrees across
const COARSER: Partial<Record<Lod, Lod>> = { street: 'area', area: 'island' };
export const MOST = 12; // drawn at once, about 8 MB of memory each

// `distance` from the ground in Earth's radii, `aspect` of the screen. Open sea has only the coarser squares.
export function squares(at: Spot, distance: number, aspect: number, has: (s: Square) => boolean): Square[] {
  const lod: Lod | null = distance > 1 ? null : distance > 0.55 ? 'island' : distance > 0.3 ? 'area' : 'street';
  if (!lod) return [];
  const span = SPAN[lod];
  const [cols, rows] = [360 / span, 180 / span];
  // half of what the screen shows, whichever way the globe is turned
  const reach = (distance * Math.tan(Math.PI / 8) * 180) / Math.PI * 1.08;
  const [ry, rx] = [reach, (reach * Math.max(aspect, 0.5)) / Math.max(0.2, Math.cos((at.lat * Math.PI) / 180))];
  const [x, y] = [(at.lon + 180) / span, (90 - at.lat) / span];
  const out: { s: Square; d: number }[] = [];
  for (let j = Math.max(0, Math.floor(y - ry / span)); j <= Math.min(rows - 1, Math.floor(y + ry / span)); j++) {
    const from = Math.floor(x - rx / span);
    for (let i = from; i <= Math.min(from + cols - 1, Math.floor(x + rx / span)); i++) {
      let s: Square | null = { lod, i: ((i % cols) + cols) % cols, j };
      while (s && !has(s)) { const up: Lod | undefined = COARSER[s.lod]; s = up ? { lod: up, i: s.i >> 1, j: s.j >> 1 } : null; }
      if (s && !out.some((o) => name(o.s) === name(s!))) out.push({ s, d: Math.hypot((i + 0.5 - x) * Math.cos((at.lat * Math.PI) / 180), j + 0.5 - y) });
    }
  }
  return out.sort((a, b) => a.d - b.d).slice(0, MOST).map((o) => o.s);
}
export const name = (s: Square) => `${s.lod}_1_${s.i}_${s.j}`;
