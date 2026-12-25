import { describe, expect, it } from 'vitest';
import { byCode, countries, countryAt, full, groupOf, listed, statesOf, type Group, type Listed } from '../src/maps/countries';
import { project, unproject } from '../src/maps/pack';

const names = (l: (Listed | Group)[]) => l.map((c) => ('group' in c ? `${c.name} >` : full(c)));

describe('countries that come in states', () => {
  it('shows the United States as one row, where its name belongs', () => {
    const all = names(listed(''));
    expect(all.filter((n) => n.includes('United States'))).toEqual(['United States >']);
    expect(all.indexOf('United States >')).toBe(all.indexOf('United Kingdom') + 1);
    expect(names(listed('unit'))).toEqual(['United Arab Emirates', 'United Kingdom', 'United States >']);
    expect(names(listed('usa'))[0]).toBe('United States >');
  });
  it('finds a state by its name or a town in it, names first', () => {
    const found = names(listed('new '));
    expect(found.slice(0, 5)).toEqual(['New Caledonia', 'New Hampshire, United States', 'New Jersey, United States', 'New York, United States', 'New Zealand']
      .filter((n) => found.includes(n)).slice(0, 5));
    expect(names(listed('Buffalo'))).toContain('New York, United States');
    expect(names(listed('Singapore'))).toEqual(['Singapore']);
  });
  it('leaves the row out when every state is on the phone', () => {
    expect(names(listed('unit', countries.filter((c) => !groupOf(c.code))))).not.toContain('United States >');
  });
  it('tells states from countries', () => {
    expect(statesOf('US').length).toBeGreaterThan(20);
    expect(groupOf('US-NY')).toEqual({ group: 'US', name: 'United States' });
    expect(groupOf('SG')).toBeUndefined();
  });
});

describe('where a place is', () => {
  it('goes by the borders of a state, not by the nearest big town', () => {
    const at = (lon: number, lat: number) => countryAt({ lon, lat })?.code;
    expect(at(-73.968, 40.785)).toBe('US-NY'); // Central Park
    expect(at(-74.03, 40.745)).toBe('US-NJ'); // Hoboken, over the river
    expect(at(-75.71, 39.85)).toBe('US-PA'); // Kennett Square: Wilmington, Delaware is nearer than Philadelphia
    expect(at(-80.05, 25.77)).toBe('US-FL'); // in a boat off Miami
    expect(at(-79.38, 43.65)).toBe('CA'); // Toronto
    expect(at(103.85, 1.3)).toBe('SG');
    expect(at(-40, 40)).toBeUndefined();
  });
});

describe('maps across the date line', () => {
  it('keeps both sides next to each other', () => {
    const fiji: [number, number] = [179.45, -16.75];
    const [suva] = project(fiji, 178.44, -18.14);
    const [taveuni] = project(fiji, -179.95, -16.85); // just past 180
    expect(suva).toBeLessThan(0);
    expect(taveuni).toBeGreaterThan(0);
    expect(taveuni).toBeLessThan(100_000);
    const [lon, lat] = unproject(fiji, ...project(fiji, -179.95, -16.85));
    expect(lon).toBeCloseTo(-179.95, 6);
    expect(lat).toBeCloseTo(-16.85, 6);
  });
  it('offers towns on both sides of Alaska and Kiribati with a real download', () => {
    for (const code of ['US-AK', 'FJ', 'KI']) for (const t of byCode.get(code)?.towns ?? []) expect(t.mb).toBeGreaterThan(0);
  });
});
