import { describe, expect, it } from 'vitest';
import { byCode } from '../src/maps/countries';
import { km } from '../src/maps/pack';
import { afternoon, bmp, said, views } from '../src/invite/picture';
import { sunAt, toward } from '../src/map/sky';

const sg = byCode.get('SG')!.towns;

describe('the picture of an invitation', () => {
  it('shows a town that is on every map, never where the family lives', () => {
    const home = { lon: 103.9401, lat: 1.3282 }; // near Bedok
    const [area, city] = views(sg, home);
    expect([area!.label, city!.label]).toEqual(['Our area', 'Our city']);
    for (const v of [area!, city!]) expect(sg.some((t) => t.lon === v.at.lon && t.lat === v.at.lat)).toBe(true);
    expect(area!.at).toEqual({ lon: 103.93, lat: 1.324 });
    // everyone of that town gets the same picture
    expect(views(sg, { lon: 103.9365, lat: 1.3311 })).toEqual(views(sg, home));
  });
  it('takes the next town for a home in the very middle of one', () => {
    for (const t of sg) for (const v of views(sg, { lon: t.lon + 0.001, lat: t.lat })) expect(km(v.at, t)).toBeGreaterThan(0.5);
  });
  it('has one picture where there is only the city, and none without a map', () => {
    expect(views(sg.slice(0, 1), { lon: 103.9, lat: 1.35 }).map((v) => v.label)).toEqual(['Our city']);
    expect(views(sg, null).map((v) => v.label)).toEqual(['Our city']);
    expect(views([], null)).toEqual([]);
  });
  it('is lit by an afternoon sun wherever it is and whatever the time', () => {
    for (const [lon, lat] of [[103.8, 1.3], [-74, 40.7], [174.7, -36.8], [-0.1, 51.5]] as const) for (const h of [0, 7, 13, 23]) {
      const now = Date.UTC(2026, 5, 10, h);
      expect(toward({ lon, lat }, sunAt(afternoon(lon, now)))[1]).toBeGreaterThan(0.05);
    }
  });
  it('writes a file with the right dots in the right places', () => {
    const dots = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 8, 7, 255]); // red, green; blue, dark
    const b = bmp(dots, 2);
    expect(b.length).toBe(54 + 16);
    expect([...b.subarray(54, 60)]).toEqual([255, 0, 0, 7, 8, 9]); // the lowest row first, blue before red
    expect([...b.subarray(62, 68)]).toEqual([0, 0, 255, 0, 255, 0]);
  });
  it('says how long the link works', () => {
    expect(said('The Tans', 'https://x/join#ABCD', Date.UTC(2026, 11, 27, 4))).toBe('Join The Tans on Zia. The link works once, until 3 January: https://x/join#ABCD');
  });
});
