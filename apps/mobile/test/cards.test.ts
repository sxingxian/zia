import { expect, test, vi } from 'vitest';
import { ease } from '../src/map/cards.ts';
import { group, labels, type Label } from '../src/map/labels.ts';
import { across, fits } from '../src/map/tags.ts';

vi.mock('../src/map/picture.ts', () => ({}));

const seeded = (n: number) => () => (n = (n * 16807) % 2147483647) / 2147483647;
const area = { width: 412, top: 100, bottom: 700, tools: 200 };
type Spot = { key: string; x: number; y: number };
const step = (spots: Spot[], sides: Map<string, Label['side']>) => new Map(labels(spots.map((s) => ({ ...s, half: 31, width: 110 })).sort((a, b) => Number(sides.has(b.key)) - Number(sides.has(a.key))), area, [], sides).map((l) => [l.key, l.side]));

test('where the names go comes to rest while nobody moves', () => {
  const rnd = seeded(7);
  for (let n = 0; n < 3_000; n++) {
    const spots = Array.from({ length: 2 + Math.floor(rnd() * 7) }, (_, i) => ({ key: `p${i}`, x: rnd() * 412, y: 80 + rnd() * 640 }));
    let sides = new Map<string, Label['side']>(), now = '', steps = 0;
    for (; steps < 12; steps++) { sides = step(spots, sides); const next = JSON.stringify([...sides].sort()); if (next === now) break; now = next; }
    expect(steps).toBeLessThan(12);
  }
});
test('a hand that trembles does not make names come and go, or people part and meet', () => {
  const rnd = seeded(3);
  let changes = 0;
  for (let n = 0; n < 200; n++) {
    const spots = Array.from({ length: 5 }, (_, i) => ({ key: `p${i}`, x: rnd() * 412, y: 120 + rnd() * 560 }));
    let sides = step(spots, step(spots, new Map())), rows = group(spots.map((s) => ({ ...s, id: s.key })), 40);
    for (let i = 0; i < 20; i++) {
      const by = [rnd() * 3 - 1.5, rnd() * 3 - 1.5] as const, z = 1 + (rnd() - 0.5) * 0.01, moved = spots.map((s) => ({ ...s, x: s.x * z + by[0], y: s.y * z + by[1] })), next = step(moved, sides), met = group(moved.map((s) => ({ ...s, id: s.key })), 40, rows);
      if (JSON.stringify([...next].sort()) !== JSON.stringify([...sides].sort()) || met.length !== rows.length) changes++;
      sides = next; rows = met;
    }
  }
  expect(changes / 4_000).toBeLessThan(0.02);
});
test('a name keeps off a station’s, but is there all the same', () => {
  const at = (rather: { x0: number; y0: number; x1: number; y1: number }[]) => labels([{ key: 'a', x: 200, y: 300, half: 31, width: 110 }], area, [], undefined, rather)[0]?.side;
  const [right, left] = [{ x0: 240, y0: 280, x1: 330, y1: 330 }, { x0: 60, y0: 280, x1: 160, y1: 330 }];
  expect([at([]), at([right]), at([right, left])]).toEqual([0, 1, 0]);
});
test('a name that changes sides slides there and rests', () => {
  const o = { dx: 90, dy: 0, ax: -90, ay: 0, fade: 0 };
  let steps = 0, last = -90;
  while (ease(o, 16) && steps++ < 100) { expect(o.ax).toBeGreaterThanOrEqual(last); last = o.ax; }
  expect([o.ax, o.fade, steps < 60]).toEqual([90, 1, true]);
});
test('a card is as wide as its words, and long ones are cut', () => {
  expect(across({ title: 'Grandpa', note: '44 min ago' })).toBeGreaterThan(70);
  expect(across({ title: 'Grandpa, Lena, Aiden, Mum and Dad', note: '' })).toBeLessThan(191);
  expect(fits('Grandpa, Lena, Aiden, Mum and Dad')).toMatch(/^Grandpa, Lena.*\.\.$/);
  expect(across({ title: '爷爷', note: '' })).toBeNull(); // the phone writes it
});
