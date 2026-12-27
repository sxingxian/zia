// The stations and bus stops of the map itself: which of them have a sign, from how high up. Few, so that the map stays clear.
// Pure, tested in Node.
import type { Tile } from './tile.ts';

export type Fixed = { id: string; kind: 'station' | 'halt'; x: number; y: number; name: string; codes: [code: string, colour: string][] }; // halt: a bus stop
const SHOWN = { station: { from: 9_000, within: 1.1 }, halt: { from: 700, within: 0.9 } }; // from: the highest camera, metres; within: times that height around the middle
export const NAMED = 4_000; // stations have their names from this height down
const MOST = 60;
const APART = 0.05; // times the height: closer together, only one of two has a sign

export const fixedOf = (t: Pick<Tile, 'stations' | 'stops'>, by: number, x: number, y: number): Fixed[] => [
  ...(t.stations ?? []).map(([name, a, b, codes]) => ({ kind: 'station' as const, x: a * by + x, y: b * by + y, name, codes })),
  ...(t.stops ?? []).map(([name, a, b]) => ({ kind: 'halt' as const, x: a * by + x, y: b * by + y, name, codes: [] })),
].map((f) => ({ ...f, id: `${f.kind}:${Math.round(f.x)},${Math.round(f.y)}` }));

// Always in the same order, so that a sign does not come and go while the map moves
export function shown(all: Fixed[], at: { x: number; y: number; distance: number }, stops: boolean): Fixed[] {
  const out: Fixed[] = [];
  const near = all.filter((f) => {
    const { from, within } = SHOWN[f.kind];
    return at.distance < from && (stops || f.kind === 'station') && Math.hypot(f.x - at.x, f.y - at.y) < Math.max(within * at.distance, 300);
  });
  for (const f of near.sort((a, b) => (a.kind === b.kind ? b.codes.length - a.codes.length || (a.id < b.id ? -1 : 1) : a.kind === 'station' ? -1 : 1))) {
    if (out.length < MOST && out.every((o) => Math.hypot(o.x - f.x, o.y - f.y) > APART * at.distance)) out.push(f);
  }
  return out;
}
