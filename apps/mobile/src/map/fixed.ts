// The stations and bus stops of the map itself: which of them have a sign, from how high up. Few, so that the map stays clear.
// Pure, tested in Node.
import type { Tile } from './tile.ts';

export type Fixed = { id: string; kind: 'station' | 'halt'; x: number; y: number; name: string; codes: [code: string, colour: string][] }; // halt: a bus stop
const SHOWN = { station: { from: 9_000, within: 2, least: 900, apart: 0.11 }, halt: { from: 700, within: 0.9, least: 300, apart: 0.05 } }; // from: the highest camera, metres; within: times that height around the middle, stations up to where the tilted map ends; apart: also times the height, closer together only one of two has a sign, and a station's has room for its name
const MOST = 60; // the nearest

export const fixedOf = (t: Pick<Tile, 'stations' | 'stops'>, by: number, x: number, y: number): Fixed[] => [
  ...(t.stations ?? []).map(([name, a, b, codes]) => ({ kind: 'station' as const, x: a * by + x, y: b * by + y, name, codes })),
  ...(t.stops ?? []).map(([name, a, b]) => ({ kind: 'halt' as const, x: a * by + x, y: b * by + y, name, codes: [] })),
].map((f) => ({ ...f, id: `${f.kind}:${Math.round(f.x)},${Math.round(f.y)}` }));

// Those that are there already come first and stand a little closer, so that a sign does not come and go while the map moves
export function shown(all: Fixed[], at: { x: number; y: number; distance: number }, stops: boolean, before?: ReadonlySet<string>): Fixed[] {
  const out: Fixed[] = [];
  const off = (f: Fixed) => Math.hypot(f.x - at.x, f.y - at.y);
  const near = all.filter((f) => {
    const { from, within, least } = SHOWN[f.kind];
    return at.distance < from && (stops || f.kind === 'station') && off(f) < Math.max(within * at.distance, least);
  }).sort((a, b) => (a.kind === b.kind ? off(a) - off(b) : a.kind === 'station' ? -1 : 1)).slice(0, MOST);
  const was = (f: Fixed) => Number(!!before?.has(f.id));
  for (const f of near.sort((a, b) => (a.kind === b.kind ? was(b) - was(a) || b.codes.length - a.codes.length || (a.id < b.id ? -1 : 1) : a.kind === 'station' ? -1 : 1))) {
    const apart = SHOWN[f.kind].apart * Math.hypot(at.distance, off(f)) * (was(f) ? 0.7 : 1); // what lies further off is smaller
    if (out.every((o) => Math.hypot(o.x - f.x, o.y - f.y) > apart)) out.push(f);
  }
  return out;
}
