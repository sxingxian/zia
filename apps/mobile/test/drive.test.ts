import { describe, expect, it } from 'vitest';
import { from, Fleet, onto, spotAt } from '../src/bus/drive.ts';

// 500 m east, then north
const road = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 1_000 }];
const bus = (x: number, y: number, r = road) => ({ id: 'a', x, y, road: r });

describe('how a bus drives between two answers', () => {
  it('finds a place on the road, and the road from there on', () => {
    expect(onto(road, { x: 510, y: 200 })).toEqual({ s: 700, off: 10 });
    expect(spotAt(road, 700)).toEqual({ x: 500, y: 200 });
    expect(from(road, 700)).toEqual([{ x: 500, y: 200 }, { x: 500, y: 1_000 }]);
    expect(from(road, 9_999)).toEqual([{ x: 500, y: 1_000 }]);
  });
  it('takes the corner, evenly, and stops where it was last seen', () => {
    const f = new Fleet();
    f.set([bus(400, 0)], 0);
    expect(f.spots(0)[0]).toMatchObject({ x: 300, y: 0, dx: 1, dy: 0 }); // a new one drives in from behind
    expect(f.spots(20_000)[0]).toMatchObject({ x: 400, y: 0 });
    f.set([bus(500, 100)], 20_000);
    expect(f.spots(30_000)[0]).toMatchObject({ x: 500, y: 0 });
    expect(f.moving(39_000)).toBe(true);
    expect(f.spots(99_000)[0]).toMatchObject({ x: 500, y: 100, dx: 0, dy: 1 });
    expect(f.moving(99_000)).toBe(false);
  });
  it('does not drive for who wants less motion', () => {
    const f = new Fleet();
    f.still = true;
    f.set([bus(400, 0)], 0);
    expect(f.spots(0)[0]).toMatchObject({ x: 400, y: 0 });
    f.set([bus(500, 100)], 20_000);
    expect(f.spots(20_000)[0]).toMatchObject({ x: 500, y: 100 });
    expect(f.moving(20_001)).toBe(false);
  });
  it('goes on when the same place is told again, and never drives backwards for a rough one', () => {
    const f = new Fleet();
    f.set([bus(400, 0)], 0);
    f.set([bus(400, 0)], 10_000);
    expect(f.spots(10_000)[0]!.x).toBe(350);
    expect(f.spots(20_000)[0]!.x).toBe(400);
    f.set([bus(360, 0)], 20_000);
    expect(f.spots(30_000)[0]!.x).toBe(400);
  });
  it('is where it was seen when that is not on the road, or far away', () => {
    const f = new Fleet();
    f.set([bus(200, 400)], 0);
    expect(f.spots(0)[0]).toMatchObject({ x: 200, y: 400 });
    f.set([bus(9_000, 0, [{ x: 8_000, y: 0 }, { x: 9_500, y: 0 }])], 20_000);
    expect(f.spots(20_000)[0]).toMatchObject({ x: 9_000, y: 0 });
    f.set([], 20_000);
    expect(f.spots(20_000)).toEqual([]);
  });
});
