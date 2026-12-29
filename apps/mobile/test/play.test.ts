import { expect, it } from 'vitest';
import { eased, parts } from '../src/roads/play.ts';
import type { Way } from '../src/roads/way.ts';

const way = (metres: number, at: [number, number][]) => ({ metres, rides: at.length ? at.map((a) => ({ at: a })) : undefined }) as unknown as Way;

it('plays a walk or a drive as one part', () => {
  expect(parts(way(900, []))).toMatchObject([{ leg: 0, from: 0, to: 900, ms: 3600 }]);
});
it('plays walks and rides in turn, without the few steps of a change', () => {
  const all = parts(way(9_000, [[500, 4_000], [4_010, 8_900]]));
  expect(all.map((p) => [p.leg, p.from, p.to])).toEqual([[0, 0, 500], [1, 500, 4_000], [3, 4_010, 8_900], [4, 8_900, 9_000]]);
});
it('never plays one part for longer than nine seconds, and always begins and ends slowly', () => {
  expect(parts(way(900_000, []))[0]!.ms).toBe(9_000);
  expect([-1, 0, 0.5, 1, 2].map(eased)).toEqual([0, 0, 0.5, 1, 1]);
  expect(eased(0.1)).toBeLessThan(0.1);
});
