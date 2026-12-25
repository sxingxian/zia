import { describe, expect, it } from 'vitest';
import { MOST, name, squares } from '../src/map/squares';

const all = () => true;
describe('sharp squares of the Earth', () => {
  it('are finer the nearer someone looks, and none from far away', () => {
    const at = { lon: 103.8, lat: 1.35 };
    expect(squares(at, 2, 0.46, all)).toEqual([]);
    expect([0.9, 0.4, 0.15].map((d) => name(squares(at, d, 0.46, all)[0]!))).toEqual(['island_1_12_3', 'area_1_25_7', 'street_1_50_15']);
    for (const d of [1, 0.56, 0.31, 0.12]) expect(squares(at, d, 0.46, all).length).toBeLessThanOrEqual(MOST);
  });
  it('go round the date line and stop at the poles', () => {
    const near = squares({ lon: 179.9, lat: -17 }, 0.2, 0.46, all).map((s) => s.i);
    expect(near).toContain(0);
    expect(near).toContain(63);
    expect(Math.min(...squares({ lon: 0, lat: 79 }, 0.3, 0.46, all).map((s) => s.j))).toBeGreaterThanOrEqual(0);
  });
  it('take the coarser square, once, where there is only sea', () => {
    const got = squares({ lon: -140, lat: 0 }, 0.2, 0.46, (s) => s.lod === 'island').map(name);
    expect(new Set(got).size).toBe(got.length);
    expect(got.every((n) => n.startsWith('island'))).toBe(true);
  });
});
