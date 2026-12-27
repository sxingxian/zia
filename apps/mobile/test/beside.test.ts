import type { LonLat } from '@zia/shared';
import { describe, expect, it } from 'vitest';
import { beside, lanesOf } from '../src/roads/beside.ts';
import { measured, type Way } from '../src/roads/way.ts';

// metres east and north of a spot in Singapore
const [lon, lat] = [103.85, 1.37];
const [kx, ky] = [Math.cos((lat * Math.PI) / 180) * 111_320, 110_574];
const spot = ([x, y]: number[]): LonLat => ({ lon: Math.round((lon + x! / kx) * 1e6) / 1e6, lat: Math.round((lat + y! / ky) * 1e6) / 1e6 });
const flat = (p: LonLat) => [(p.lon - lon) * kx, (p.lat - lat) * ky];
function encode(points: LonLat[]) {
  let [out, a, b] = ['', 0, 0];
  const put = (n: number) => { let v = n < 0 ? ~(n << 1) : n << 1; while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); };
  for (const p of points) { const [y, x] = [Math.round(p.lat * 1e6), Math.round(p.lon * 1e6)]; put(y - a); put(x - b); [a, b] = [y, x]; }
  return out;
}
const road = { use: 'road', road_class: 'primary', lane_count: 3, traversability: 'forward', forward: true, sidewalk: 'none', drive_on_right: false, names: ['Avenue 4'] };
const small = { ...road, road_class: 'residential', lane_count: 1, traversability: 'both', names: ['Street 1'] };
const path = { ...road, use: 'footway', road_class: 'service_other', lane_count: 1, traversability: 'none', names: undefined };
// a way over these corners, each stretch between two of them its own piece of road
function drawn(mode: Way['mode'], corners: number[][], ...edges: object[]) {
  const line = measured(corners.map(spot));
  const w: Way = { mode, ...line, metres: line.at.at(-1)!, seconds: 1, steps: [] };
  const all = beside(w, JSON.stringify({ shape: encode(w.points), edges: edges.map((e, i) => ({ ...e, begin_shape_index: i, end_shape_index: i + 1 })) }))!;
  return { w, all, flat: all.points.map(flat) };
}
const north = [[0, 0], [0, 100], [0, 200]];
const xs = (d: { flat: number[][] }) => d.flat.map((p) => Math.round(p[0]! * 10) / 10);
const near = (a: number[][], b: number[][]) => { expect(a.length).toBe(b.length); a.forEach((p, i) => { expect(p[0]).toBeCloseTo(b[i]![0]!, 0); expect(p[1]).toBeCloseTo(b[i]![1]!, 0); }); };

describe('where a way is drawn', () => {
  it('puts a car in its lane on a road for both ways, and leaves it in the middle of a road for one', () => {
    expect(xs(drawn('drive', north, small, small))).toEqual([-1.6, -1.6, -1.6]);
    expect(xs(drawn('drive', north, { ...small, drive_on_right: true }, { ...small, drive_on_right: true }))).toEqual([1.6, 1.6, 1.6]);
    expect(xs(drawn('drive', north, road, road))).toEqual([0, 0, 0]);
  });
  it('puts someone on foot on the pavement: the outer side of half a road, whichever way they walk', () => {
    expect(xs(drawn('walk', north, road, road))).toEqual([-7, -7, -7]);
    const against = { ...road, forward: false };
    expect(xs(drawn('walk', north, against, against))).toEqual([7, 7, 7]);
    expect(xs(drawn('walk', north, path, path))).toEqual([0, 0, 0]);
  });
  it('believes the map about the pavement, for the whole of a road', () => {
    const told = { ...small, sidewalk: 'right' };
    expect(new Set(xs(drawn('walk', north, small, told)))).toEqual(new Set([5.2]));
  });
  it('turns a corner where the two pavements meet', () => {
    near(drawn('walk', [[0, 0], [0, 100], [100, 100]], road, { ...road, names: ['Avenue 1'] }).flat, [[-7, 0], [-7, 107], [100, 107]]);
    near(drawn('walk', [[0, 0], [0, 100], [-100, 100]], road, { ...road, names: ['Avenue 1'] }).flat, [[-7, 0], [-7, 93], [-100, 93]]);
  });
  it('leaves a path at the pavement, and crosses the road only when it must', () => {
    near(drawn('walk', [[-50, 0], [0, 0], [0, 100]], path, road).flat, [[-50, 0], [-7, 0], [-7, 100]]);
    near(drawn('walk', [[50, 0], [0, 0], [0, 100]], path, road).flat, [[50, 0], [0, 0], [-7, 0], [-7, 100]]);
  });
  it('still knows how far along the way each point is', () => {
    const { w, all } = drawn('walk', [[-50, 0], [0, 0], [0, 100], [100, 100]], path, road, { ...road, names: ['Avenue 1'] });
    expect([all.at[0], all.at.at(-1)]).toEqual([0, w.metres]);
    expect([...all.at].sort((a, b) => a - b)).toEqual(all.at);
  });
  it('stays on the road when the answer is of another way, or there are too many points', () => {
    const { w } = drawn('walk', north, road, road);
    expect(beside(w, '{}')).toBeNull();
    expect(beside({ ...w, metres: 400 }, JSON.stringify({ shape: encode(w.points), edges: [{ ...road, begin_shape_index: 0, end_shape_index: 2 }] }))).toBeNull();
    expect(lanesOf({ ...w, points: Array(16_001).fill(w.points[0]) })).toBeNull();
  });
});
