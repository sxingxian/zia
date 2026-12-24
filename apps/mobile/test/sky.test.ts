import { describe, expect, it } from 'vitest';
import { litPart, moonAt, sunAt, toward } from '../src/map/sky';
import { project, unproject } from '../src/maps/pack';

const SG = { lon: 103.85, lat: 1.33 };
describe('sky', () => {
  it('puts the sun over the tropics at the solstices and the equator at the equinox', () => {
    expect(sunAt(Date.UTC(2026, 11, 21, 20, 50)).lat).toBeCloseTo(-23.44, 1);
    expect(sunAt(Date.UTC(2026, 5, 21, 8, 24)).lat).toBeCloseTo(23.44, 1);
    expect(Math.abs(sunAt(Date.UTC(2026, 2, 20, 14, 46)).lat)).toBeLessThan(0.3);
  });
  it('sets the sun in Singapore just after seven on 24 December', () => {
    const up = (h: number, m: number) => toward(SG, sunAt(Date.UTC(2026, 11, 24, h - 8, m)))[1];
    expect(up(18, 50)).toBeGreaterThan(0);
    expect(up(19, 15)).toBeLessThan(0);
    expect(toward(SG, sunAt(Date.UTC(2026, 11, 24, 10, 30)))[0]).toBeLessThan(-0.8); // in the west
  });
  it('knows the full and the new moon', () => {
    // 24 December 2026 01:28 UTC full; 12 August 2026 17:37 UTC new (a solar eclipse)
    expect(litPart(sunAt(Date.UTC(2026, 11, 24, 1, 28)), moonAt(Date.UTC(2026, 11, 24, 1, 28)))).toBeGreaterThan(0.99);
    expect(litPart(sunAt(Date.UTC(2026, 7, 12, 17, 37)), moonAt(Date.UTC(2026, 7, 12, 17, 37)))).toBeLessThan(0.01);
  });
  it('goes from the map back to the globe', () => {
    for (const [lon, lat] of [[103.9, 1.4], [-3, 58.6], [170, -46]] as const) {
      const [x, y] = unproject([103.8, 1.3], ...project([103.8, 1.3], lon, lat));
      expect(x).toBeCloseTo(lon, 6);
      expect(y).toBeCloseTo(lat, 6);
    }
  });
});
