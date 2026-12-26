import { describe, expect, test, vi } from 'vitest';
import { lean, most, tipped, usual } from '../src/map/levels.ts';
import { CELLS, topAt, tops } from '../src/map/tops.ts';

vi.mock('react-native', () => ({ PanResponder: { create: (c: object) => c } }));
const { gestures } = await import('../src/map/gestures.ts');

describe('leaning', () => {
  test('looks almost to the horizon close up, and never from high above', () => {
    expect(lean(200, 5)).toBeCloseTo(1.42);
    expect(lean(40_000, 5)).toBeCloseTo(0.65);
    expect(lean(200, -5)).toBeCloseTo(0.05);
  });
  test('stays inside the limits at every height by itself', () => { for (let d = 60; d < 60_000; d *= 1.3) expect(usual(d)).toBeLessThan(most(d)); });
  test('a finger beyond the limit has nothing to undo', () => {
    const tip = tipped(200, 0, 9);
    expect(lean(200, tipped(200, tip, -0.1))).toBeCloseTo(1.32);
  });
});

describe('roofs under the camera', () => {
  const step = 32767 / 250; // a scale of 250 m
  const slab = (x0: number, z0: number, x1: number, z1: number, up: number) => ({
    positions: Int16Array.from([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([x, z]) => [x! * step, up * step, z! * step, 0])), indices: Uint16Array.from([0, 1, 2, 0, 2, 3]),
  });
  test('a roof is as high as it is, and only where it is', () => {
    const top = tops([slab(-50, -20, 50, 20, 80), slab(-10, -10, 10, 10, 30)], 250, 500);
    expect(topAt(top, 500, 0, 0)).toBeCloseTo(80, 0);
    expect(topAt(top, 500, 45, -15)).toBeCloseTo(80, 0);
    expect(topAt(top, 500, 60, 0)).toBe(0);
    expect(topAt(top, 500, 0, 30)).toBe(0);
    expect(topAt(top, 500, 9_999, 0)).toBe(0);
  });
  test('a roof smaller than a cell still counts', () => {
    const cell = 500 / CELLS;
    expect(topAt(tops([slab(1, 1, 2, 2, 12)], 250, 500), 500, cell / 2, cell / 2)).toBeCloseTo(12, 0);
  });
});

describe('fingers', () => {
  function hand(slide = false) {
    const scene = { pan: vi.fn(), pinch: vi.fn(), look: vi.fn(), swing: vi.fn(), fling: vi.fn() };
    const [tap, moved, hold] = [vi.fn(), vi.fn(), vi.fn()];
    const g = gestures(() => scene as never, () => ({ width: 400, height: 800 }), tap, moved, () => slide, hold) as unknown as Record<string, (e: object) => void>;
    const e = (t: number, now: number[][], left: number[][] = []) => {
      const p = (a: number[]) => ({ pageX: a[0], pageY: a[1] });
      return { nativeEvent: { timestamp: t, touches: now.map(p), changedTouches: left.map(p), pageX: (now[0] ?? left[0])![0], pageY: (now[0] ?? left[0])![1] } };
    };
    return { scene, tap, moved, hold, down: (t: number, ...p: number[][]) => g.onPanResponderGrant!(e(t, p)), move: (t: number, ...p: number[][]) => g.onPanResponderMove!(e(t, p)), up: (t: number, p: number[]) => g.onPanResponderRelease!(e(t, [], [p])) };
  }
  test('one looks around and never moves the map', () => {
    const h = hand();
    h.down(1000, [100, 100]); h.move(1016, [120, 90]); h.move(1032, [140, 80]); h.up(1040, [140, 80]);
    expect(h.scene.look).toHaveBeenCalledWith(20, -10);
    expect(h.scene.swing).toHaveBeenCalledOnce();
    expect(h.scene.pan).not.toHaveBeenCalled(); expect(h.scene.fling).not.toHaveBeenCalled(); expect(h.tap).not.toHaveBeenCalled();
  });
  test('two move and zoom about the point between them, and never turn', () => {
    const h = hand();
    h.down(1000, [100, 400], [300, 400]); h.move(1016, [60, 410], [360, 410]);
    expect(h.scene.pan).toHaveBeenCalledWith(10, 10);
    expect(h.scene.pinch).toHaveBeenCalledWith(1.5, 10, 10);
    expect(h.moved).toHaveBeenCalled(); expect(h.scene.look).not.toHaveBeenCalled();
  });
  test('the last finger of two leaves without turning the map, but turns it when it stays', () => {
    const h = hand();
    h.down(1000, [100, 400], [300, 400]); h.move(1016, [100, 400], [300, 420]);
    h.move(1032, [100, 400]); h.move(1048, [110, 400]);
    expect(h.scene.look).not.toHaveBeenCalled();
    h.move(1300, [130, 400]);
    expect(h.scene.look).toHaveBeenCalledWith(20, 0);
  });
  test('one that stays where it is asks once, and is no tap', () => {
    vi.useFakeTimers();
    const h = hand(); h.down(1000, [50, 60]); h.move(1300, [53, 61]); vi.advanceTimersByTime(600); h.up(1700, [53, 61]);
    expect(h.hold).toHaveBeenCalledExactlyOnceWith(50, 60); expect(h.tap).not.toHaveBeenCalled();
    const s = hand(); s.down(1000, [50, 60]); s.move(1100, [80, 60]); vi.advanceTimersByTime(600);
    const q = hand(); q.down(1000, [50, 60]); q.up(1100, [50, 60]); vi.advanceTimersByTime(600);
    const two = hand(); two.down(1000, [50, 60]); two.move(1100, [50, 60], [90, 60]); vi.advanceTimersByTime(600);
    expect(s.hold).not.toHaveBeenCalled(); expect(q.hold).not.toHaveBeenCalled(); expect(two.hold).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
  test('a tap picks, and Shift moves with one', () => {
    const h = hand(); h.down(1000, [50, 60]); h.up(1100, [50, 60]);
    expect(h.tap).toHaveBeenCalledWith(50, 60);
    const s = hand(true); s.down(1000, [50, 60]); s.move(1016, [70, 60]);
    expect(s.scene.pan).toHaveBeenCalledWith(20, 0); expect(s.scene.look).not.toHaveBeenCalled();
  });
});
