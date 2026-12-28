import { describe, expect, it, vi } from 'vitest';
import { isSlow, slowDays, suggest, watchSpeed } from '../src/maps/fit';
import { pieces, Land } from '../src/map/levels';
import type { Lod, Manifest } from '../src/maps/pack';
import { byCode, countries, sizeOf } from '../src/maps/countries';

describe('which map suits a phone', () => {
  it('goes by memory first, on Android, and otherwise by the test', () => {
    expect(suggest(3.8e9)).toBe('light'); // sold with 4 GB
    expect(suggest(3.8e9, { fps: 60 })).toBe('light');
    expect(suggest(5.6e9)).toBeNull(); // sold with 6 GB: try it
    expect(suggest(null)).toBeNull();
    expect(suggest(7e9, { fps: 58 })).toBe('full');
    expect(suggest(null, { fps: 31 })).toBe('light');
  });
  it('does not try again on a phone that gave up during the test', () => expect(suggest(null, {})).toBe('light'));
  it('asks once, after two slow days', () => {
    const one = slowDays({ fps: 60 }, 'Mon');
    expect(isSlow('full', slowDays(one, 'Mon'))).toBe(false);
    const two = slowDays(one, 'Tue');
    expect(isSlow(undefined, two)).toBe(true);
    expect(suggest(8e9, two)).toBe('light');
    expect(isSlow('light', two)).toBe(false);
    expect(isSlow('full', { ...two, asked: true })).toBe(false);
  });
  it('counts a day only when the map was slow for most of it', () => {
    const [bad, good] = [vi.fn(), vi.fn()];
    const [slow, mixed] = [watchSpeed(bad), watchSpeed(good)];
    for (let i = 0; i < 40; i++) { slow(22); mixed(i % 3 ? 58 : 22); }
    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).not.toHaveBeenCalled();
  });
});

describe('Light 3D', () => {
  const lods = { island: { tile: 16_000 }, area: { tile: 2_000 }, street: { tile: 500 } };
  const m: Manifest = { country: 'SG', version: '1', origin: [103.8, 1.3], lods, archives: (['island', 'area', 'street'] as Lod[]).map((lod) => ({ file: lod, lod, size: 256, block: [0, 0], bytes: 1, sha256: lod })) };
  const seen = (fine: number) => new Set(pieces([new Land(m, m)], { x: 20_000, y: 20_000, distance: 900, fine }).map((p) => p.lod));
  it('leaves out the finest level and nothing else', () => {
    expect([...seen(1)].sort()).toEqual(['area', 'island', 'street']);
    expect([...seen(0)].sort()).toEqual(['area', 'island']);
  });
  it('is never the larger download, anywhere', () => {
    for (const c of countries) for (const x of [c, ...c.towns]) { expect(x.light).toBeGreaterThan(0); expect(x.light).toBeLessThanOrEqual(x.mb); }
    expect(sizeOf(byCode.get('SG')!, 'light')).toBeLessThan(sizeOf(byCode.get('SG')!) / 5);
  });
});
