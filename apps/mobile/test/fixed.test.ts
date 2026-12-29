import { describe, expect, it } from 'vitest';
import { fixedOf, shown } from '../src/map/fixed.ts';
import { room } from '../src/map/room.ts';

const all = fixedOf({
  stations: [['Bishan', 100, 0, [['CC15', '#fa9e0d'], ['NS17', '#dc241f']]], ['Bishan Depot', 110, 0, []], ['Far Away', 20_000, 0, []]],
  stops: [['Bishan Station', 90, 40], ['Opposite Bishan Station', 90, 70], ['', 250, 0]],
}, 1, 0, 0);
const at = (distance: number) => ({ x: 0, y: 0, distance });
const names = (distance: number, stops = true) => shown(all, at(distance), stops).map((f) => f.name).sort();

describe('the stations and bus stops of the map', () => {
  it('stand where they are in the metres of the country opened first', () => {
    expect(fixedOf({ stations: [['A', 10, 20, []]] }, 2, 100, 0)).toEqual([{ id: 'station:120,40', kind: 'station', x: 120, y: 40, name: 'A', codes: [] }]);
    expect(fixedOf({}, 1, 0, 0)).toEqual([]); // a map from before there were any
  });
  it('show from near only: stations from further up than bus stops, and none from high above', () => {
    expect(names(300)).toEqual(['', 'Bishan', 'Bishan Station', 'Opposite Bishan Station']);
    expect(names(5_000)).toEqual(['Bishan']);
    expect(names(20_000)).toEqual([]);
  });
  it('leave out what would lie on another, the station of most lines first', () => {
    expect(names(650)).toEqual(['', 'Bishan', 'Bishan Station']);
  });
  it('are stations alone while the buses are looked at, or someone finds a way', () => {
    expect(names(300, false)).toEqual(['Bishan']);
  });
  it('do not go again while the map moves over them, and neither do their names', () => {
    // a town with a station every 600 m or so, looked at from the south as the 3D map does, on a phone of 412 by 915
    const town = fixedOf({ stations: Array.from({ length: 400 }, (_, i) => [`Station ${i}`, (i % 20) * 600 + (i * 7919) % 250, Math.floor(i / 20) * 600 + (i * 104729) % 250, i % 6 ? [['A1', '#000']] : [['A1', '#000'], ['B1', '#000']]]) }, 1, 0, 0);
    for (const distance of [1_500, 3_000, 5_000]) {
      let signs = new Set<string>(), named = new Set<string>(), gone = 0, bare = 0, seen = 0;
      for (let step = 0; step < 300; step++) {
        const at = { x: 4_000 + step * distance * 0.002, y: 4_000 + step * distance * 0.001, distance };
        const now = shown(town, at, false, signs);
        const spots = now.map((f) => {
          const deep = distance + (f.y - at.y) * 0.78, big = 1_257 / deep;
          return { id: f.id, x: 206 + (f.x - at.x) * big, y: 457 - (f.y - at.y) * 0.62 * big };
        }).filter((w) => w.x > -50 && w.x < 462 && w.y > -60 && w.y < 935);
        const has = room(spots.map(({ x, y }) => ({ x0: x - 50, x1: x + 50, y0: y - 15, y1: y + 55 })), (i) => named.has(spots[i]!.id));
        const names = new Set(spots.flatMap((w, i) => (has[i] ? [w.id] : [])));
        for (const w of spots.filter((x) => x.x > 40 && x.x < 372 && x.y > 150 && x.y < 650)) { seen++; if (!names.has(w.id)) { bare++; if (named.has(w.id)) gone++; } }
        signs = new Set(now.map((f) => f.id)); named = names;
      }
      expect(gone / seen, `${distance} m`).toBeLessThan(0.002);
      expect(bare / seen, `${distance} m`).toBeLessThan(0.25); // the sign and its name come together, or not at all
    }
  });
});
