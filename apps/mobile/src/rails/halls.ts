// Stations whose whole plan is public, as zia-maps writes them (bus/halls_*.py): every floor, wall, way down, gate, lift, shop and
// platform where it is. Decimetres in the file. drawn.ts builds the model from it. Pure.
import type { Plat, Real } from './real.ts';

type Ring = number[]; // x, z, x, z, …
export type Part = {
  y: number; floor: Ring[][]; walls: number[]; wells: Ring[]; beds?: Ring[][]; rooms?: [what: string, Ring][]; // y: over its floor; walls: from, to, with the room on the right; beds: where the tracks lie; rooms nobody walks through
  lifts?: [x: number, z: number, w: number, d: number, turn: number][]; rail?: [gates: 0 | 1, ...Ring][]; exits?: [id: string, x: number, z: number][];
};
export type DrawnFloor = { no: string; title: string; y: number; parts: Part[]; street?: Ring[][]; plats?: [no: string, line: string, to: string[], edge: Ring, track: Ring][] };
export type Hall = { floors: DrawnFloor[]; runs: [stairs: 0 | 1, wide: number, x0: number, z0: number, x1: number, z1: number, top: number, y0: number, foot: number, y1: number][]; cores: [floor: number, Ring, y: number][] };
export type Halls = { format: 1; credit: string; stations: Record<string, Hall> };
export type P2 = [x: number, z: number];
export const pts = (r: Ring): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2]! / 10, r[i * 2 + 1]! / 10]); // in metres
export const inside = (r: P2[], x: number, z: number) => { let hit = false; r.forEach(([ax, az], i) => { const [bx, bz] = r[(i + 1) % r.length]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit; }); return hit; };
export const reach = (h: Hall): P2 => { const all = h.floors.flatMap((f) => f.parts.flatMap((p) => p.floor.flatMap((q) => pts(q[0]!)))); return [0, 1].map((n) => Math.max(...all.map((p) => Math.abs(p[n]!)))) as P2; }; // how far it goes from its middle

// What levels.ts wants to know about it
export function realFrom(h: Hall): Real {
  const outs = h.floors.map((f) => f.parts.reduce((n, p) => n + (p.exits?.length ?? 0), 0)), g = h.floors.findIndex((f) => f.no === 'G'), street = g >= 0 ? g : outs.indexOf(Math.max(...outs));
  return { floors: h.floors.map((f, n) => {
    const gates = f.parts.some((p) => p.rail?.some((x) => x[0])), said = f.title.replace(/^Exit (?:[A-Z]\d*[ ,&/]*)+(?=[A-Z][a-z])/, '').replace(/ Level( \(.*\))?$/, '$1');
    return { no: gates && f.no === 'C' ? '' : f.no, ...(n === street && { street: 1 as const }), ...(gates && { hall: '1' }), ...(!gates && !f.plats?.length && n !== street && { also: [said] }),
      rows: (f.plats ?? []).map(([no, line, to]) => ({ at: [[no, line, ...(to.length ? to : [''])] as Plat, null] })) };
  }) };
}
