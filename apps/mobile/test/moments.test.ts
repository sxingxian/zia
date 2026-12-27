import { describe, expect, it } from 'vitest';
import type { Thing } from '@zia/shared';
import { prints } from '../src/map/prints.ts';
import { held, spread } from '../src/moments/zoom.ts';
import { byDay, fit, momentsOf, said } from '../src/moments/moments.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const noon = (d: number) => new Date(2026, 11, d, 12).getTime();
const shot = (n: number, by: string, taken: number): Thing => ({ id: ID(n), kind: 'moment', by, at: 0, rev: n, data: { at: null, taken, w: 3, h: 4 } });
const shelf = (things: Thing[], waiting: { id: string; failed?: true }[] = []) => ({ things: new Map(things.map((t) => [t.id, t])), waiting, ready: true }) as never;

describe('the family’s photos', () => {
  it('are in order of when they were taken, by day', () => {
    const { all } = momentsOf(shelf([shot(1, 'dad', noon(3)), shot(2, 'mum', noon(5)), shot(3, 'dad', noon(5) + 1)], [{ id: ID(1) }, { id: ID(2), failed: true }]), 'mum');
    expect(all.map((s) => [s.id, s.state])).toEqual([[ID(3), 'sent'], [ID(2), 'failed'], [ID(1), 'waiting']]);
    expect(byDay(all).map((d) => [d.day, d.shots.length])).toEqual([['2026-12-05', 2], ['2026-12-03', 1]]);
  });
  it('leave out a hidden person, and their hearts', () => {
    const heart = (n: number, by: string): Thing => ({ id: `${ID(n)}:${by}`, kind: 'react', by, at: 0, rev: 9, data: { e: '❤️' } });
    const { all } = momentsOf(shelf([shot(1, 'dad', 1), shot(2, 'lena', 2), heart(1, 'lena'), heart(1, 'mum'), { id: 'hide:mum:lena', kind: 'hide', by: 'mum', at: 0, rev: 8, data: { on: true } } as never]), 'mum');
    expect(all.map((s) => [s.id, s.hearts])).toEqual([[ID(1), ['mum']]]);
  });
});

describe('a photo', () => {
  it('says when and where it was taken, if that makes sense', () => {
    const now = noon(20);
    expect(said({ DateTimeOriginal: '2026:12:05 12:00:00', GPSLatitude: 33.9, GPSLatitudeRef: 'S', GPSLongitude: 151.2, GPSLongitudeRef: 'E' }, now)).toEqual({ taken: noon(5), at: { lon: 151.2, lat: -33.9 } });
    expect(said({ DateTimeOriginal: '2030:01:01 00:00:00', GPSLatitude: 0, GPSLongitude: 0 }, now)).toEqual({ taken: now, at: null });
    expect(said(null, now)).toEqual({ taken: now, at: null });
  });
  it('is made smaller, never larger', () => {
    expect(fit(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fit(100, 50, 1600)).toEqual({ width: 100, height: 50 });
  });
});

describe('photos on the map', () => {
  const at = (id: string, x: number, y: number) => ({ id, x, y, d: 100 });
  it('become one where they would cover each other, the newest on top', () => {
    expect(prints([at('a', 100, 100), at('b', 300, 100), at('c', 110, 120)], [], 54).map((g) => g.ids)).toEqual([['a', 'c'], ['b']]);
  });
  it('stand beside whoever is there', () => {
    const [g] = prints([at('a', 100, 145)], [{ x: 100, y: 100, half: 31 }], 54);
    expect(g!.x).toBeLessThan(100 - 31 - 26);
    expect(g!.aside).toBe(g!.x - 100);
  });
});

describe('looking closely', () => {
  const at = { box: { w: 400, h: 300 }, width: 400, height: 800 };
  it('never leaves the photo, nor makes it smaller than the screen', () => {
    expect(held({ s: 0.4, x: 50, y: 50 }, at)).toEqual({ s: 1, x: 0, y: 0 });
    expect(held({ s: 2, x: 999, y: 999 }, at)).toEqual({ s: 2, x: 200, y: 0 }); // twice as large it is still lower than the screen
    expect(held({ s: 99, x: -9_999, y: -9_999 }, at)).toEqual({ s: 5, x: -800, y: -350 });
  });
  it('knows one finger from two', () => {
    expect(spread([])).toBeNull();
    expect(spread([{ x: 3, y: 4 }])).toEqual({ d: 0, cx: 3, cy: 4 });
    expect(spread([{ x: 0, y: 0 }, { x: 6, y: 8 }])).toEqual({ d: 10, cx: 3, cy: 4 });
  });
});
