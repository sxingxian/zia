// A way shown as a little film: which part comes when, and where on it one is. Pure, tested in Node.
import type { Way } from './way.ts';

export type Part = { leg: number; from: number; to: number; ms: number }; // from, to: metres along the way
const LEAST = 20; // metres: a shorter walk, as in a change inside a station, is not shown by itself
// Long parts take longer, but not by much: a walk of 200 m is seen as well as an hour on the train
const time = (metres: number) => Math.min(9_000, 1_800 + 60 * Math.sqrt(metres));

export function parts(way: Way): Part[] {
  const cuts = [0, ...(way.rides ?? []).flatMap((r) => [r.at[0]!, r.at.at(-1)!]), way.metres];
  const all = cuts.slice(1).map((to, leg) => ({ leg, from: cuts[leg]!, to })).filter((p) => p.leg % 2 || p.to - p.from >= LEAST);
  return all.map((p) => ({ ...p, ms: time(p.to - p.from) }));
}
// Slow at both ends of a part
export const eased = (f: number) => { const x = Math.min(1, Math.max(0, f)); return x * x * (3 - 2 * x); };
