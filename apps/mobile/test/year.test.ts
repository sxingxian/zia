import { describe, expect, it } from 'vitest';
import { blur, camera, FILM, hour, layers, LEAST, MOST, pick, reachable, script, yearOf, type Taken } from '../src/year/film';
import { lines, month, yearNow } from '../src/year/words';
import { km } from '../src/maps/pack';

const day = (m: number, d = 10) => new Date(2026, m - 1, d, 12).getTime();
const shot = (id: string, m: number, more: Partial<Taken> = {}): Taken => ({ id, by: 'mum', taken: day(m), at: { lon: 103.8 + m / 100, lat: 1.3 }, hearts: [], ...more });
const HOME = { lon: 103.85, lat: 1.29 };

describe('the photos of a year', () => {
  it('leaves out other years, and all that children took', () => {
    const all = [shot('c', 5), shot('kid', 3, { by: 'kid' }), shot('old', 4, { taken: new Date(2025, 11, 31, 23).getTime() }), shot('a', 1)];
    expect(yearOf(all, 2026, new Set(['kid'])).map((s) => s.id)).toEqual(['a', 'c']);
  });
  it('takes the most loved of each part of the year, in order, and never one twice', () => {
    const all = yearOf(Array.from({ length: 48 }, (_, i) => shot(`${i}`, 1 + Math.floor(i / 4), { taken: day(1 + Math.floor(i / 4), 1 + (i % 4)), hearts: i % 4 === 2 ? ['x', 'y'] : [] })), 2026, new Set());
    const got = pick(all);
    expect(got).toHaveLength(MOST); expect(new Set(got).size).toBe(MOST);
    expect(got.every((id) => Number(id) % 4 === 2)).toBe(true);
    expect(got).toEqual([...got].sort((a, b) => Number(a) - Number(b)));
    expect(new Set(got.map((id) => Math.floor(Number(id) / 6))).size).toBe(MOST);
  });
  it('fills up from the rest when a part of the year is empty', () => {
    const all = yearOf([...Array.from({ length: 12 }, (_, i) => shot(`j${i}`, 1, { taken: day(1, i + 1) })), shot('dec', 12)], 2026, new Set());
    expect(pick(all)).toHaveLength(MOST); expect(pick(all)).toContain('dec');
    expect(pick(all.slice(0, 5))).toHaveLength(5);
  });
});

describe('what the film gives away', () => {
  it('has no place near home, and none more exact than some hundred metres', () => {
    expect(blur(HOME, HOME)).toBeNull(); expect(blur({ lon: HOME.lon + 0.004, lat: HOME.lat }, HOME)).toBeNull(); expect(blur(null, HOME)).toBeNull();
    const at = { lon: 103.9123, lat: 1.3015 }, seen = blur(at, HOME)!;
    expect(seen).not.toEqual(at); expect(km(seen, at)).toBeLessThan(0.22);
    expect(blur({ lon: at.lon + 0.0001, lat: at.lat + 0.0001 }, HOME)).toEqual(seen); // two photos of one spot show the same
  });
  it('knows a journey from the city itself', () => { expect(reachable({ lon: 103.7, lat: 1.35 }, HOME)).toBe(true); expect(reachable({ lon: 101.7, lat: 3.1 }, HOME)).toBe(false); });
});

describe('the film', () => {
  const at = (n: number) => Array.from({ length: n }, (_, i) => (i === 1 ? null : { x: i * 2_500 - 6_000, y: (i % 3) * 3_000 }));
  it('is half a minute with many photos and shorter with few', () => {
    expect(script(at(MOST), { x: 0, y: 0 }).ends).toBeCloseTo(30, 5);
    const few = script(at(LEAST), { x: 0, y: 0 }).ends;
    expect(few).toBeGreaterThan(20); expect(few).toBeLessThan(30);
  });
  it('flies without a jump, never through the ground and never too high for the map', () => {
    const s = script(at(MOST), { x: 0, y: 0 });
    let last = camera(s, 0);
    for (let t = 1 / FILM.fps; t <= s.ends; t += 1 / FILM.fps) {
      const c = camera(s, t);
      expect(Math.hypot(c.x - last.x, c.y - last.y)).toBeLessThan(c.distance * 0.12);
      expect(Math.abs(Math.log(c.distance / last.distance))).toBeLessThan(0.2);
      expect(c.distance).toBeGreaterThan(300); expect(c.distance).toBeLessThan(10_000);
      last = c;
    }
  });
  it('goes from the morning into the evening', () => {
    const s = script(at(6), { x: 0, y: 0 });
    expect(hour(s, 0)).toBeLessThan(8); expect(hour(s, s.ends)).toBeGreaterThan(18.5);
    for (let t = 0; t < s.ends; t++) expect(hour(s, t + 1)).toBeGreaterThanOrEqual(hour(s, t));
  });
  it('shows every photo with its words, one after the other', () => {
    const s = script(at(MOST), { x: 0, y: 0 }), seen = new Set<number>();
    for (let t = 0; t < s.ends; t += 0.1) {
      const photos = layers(s, t).filter((l) => l.what === 'photo' && l.scale > 0.5);
      expect(photos.length).toBeLessThan(2);
      for (const p of photos) seen.add(p.stop);
    }
    expect([...seen]).toEqual(Array.from({ length: MOST }, (_, i) => i));
    expect(layers(s, 1).map((l) => l.what)).toEqual(['shade', 'title']); expect(layers(s, s.ends - 0.1).map((l) => l.what)).toEqual(['shade', 'end']);
  });
});

describe('its words', () => {
  it('keeps what someone wrote to two lines', () => {
    expect(lines('First goal!')).toEqual(['First goal!']); expect(lines('')).toEqual(['']);
    expect(lines('We walked all the way round the reservoir and then it rained on us')).toHaveLength(2);
    for (const l of lines(`${'a'.repeat(80)} ${'b '.repeat(60)}`)) expect([...l].length).toBeLessThanOrEqual(32);
  });
  it('is offered in December and January only', () => {
    expect(yearNow(day(12))).toBe(2026); expect(yearNow(new Date(2027, 0, 31, 20).getTime())).toBe(2026); expect(yearNow(day(11))).toBeNull(); expect(month(day(3))).toBe('March');
  });
});
