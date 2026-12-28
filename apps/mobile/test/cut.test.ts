import { describe, expect, it } from 'vitest';
import { FILE, VIDEO } from '@zia/shared';
import { howFor, length, longest, move, sizeOf } from '../src/videos/cut';

const film = (ms: number, w: number, h: number, mbit: number) => ({ ms, w, h, bytes: Math.round((ms * mbit * 1_000_000) / 8_000) });
describe('a video on its way out', () => {
  it('is made smaller without Zia Plus, unless it is small already', () => {
    expect(howFor(film(60_000, 1920, 1080, 17), false, 60_000)).toEqual({ short: 720, rate: VIDEO.rate });
    expect(howFor(film(60_000, 720, 1280, 12), false, 60_000)).toEqual({ short: null, rate: VIDEO.rate });
    expect(howFor(film(60_000, 720, 1280, 1.5), false, 60_000)).toEqual({ short: null, rate: null });
  });
  it('goes as it was taken with Zia Plus, as long as that fits', () => {
    const f = film(300_000, 3840, 2160, 40);
    expect(howFor(f, true, 15_000)).toEqual({ short: null, rate: null });
    expect(howFor(f, true, 60_000)).toEqual({ short: 720, rate: VIDEO.rate });
  });
  it('is never longer than what fits', () => {
    const f = film(3_600_000, 1920, 1080, 17), most = longest(f);
    expect(most).toBeGreaterThan(5 * 60_000);
    expect(sizeOf(f, howFor(f, false, most), most)).toBeLessThanOrEqual(VIDEO.most);
    expect(longest(film(20_000, 1920, 1080, 17))).toBe(20_000);
    expect(longest(film(3_600_000, 640, 360, 0.5))).toBeGreaterThan(25 * 60_000);
  });
  it('is cut at both ends, which push each other along', () => {
    const c = { from: 0, until: 60_000 };
    expect(move(c, 'from', 10_000, 100_000, 60_000)).toEqual({ from: 10_000, until: 60_000 });
    expect(move(c, 'until', 90_000, 100_000, 60_000)).toEqual({ from: 30_000, until: 90_000 });
    expect(move(c, 'until', -5, 100_000, 60_000)).toEqual({ from: 0, until: 1_000 });
    expect(move(c, 'from', 200_000, 100_000, 60_000)).toEqual({ from: 99_000, until: 100_000 });
    expect(move({ from: 0, until: 400 }, 'from', 300, 400, 400)).toEqual({ from: 0, until: 400 });
  });
  it('says how long it is', () => { expect([length(200), length(24_400), length(130_000), length(3_723_000)]).toEqual(['0:01', '0:24', '2:10', '1:02:03']); });
  it('a round note always comes by itself', () => { expect(((VIDEO.note.rate + VIDEO.sound) * VIDEO.note.ms) / 8_000).toBeLessThanOrEqual(FILE.alone * 1.01); });
});
