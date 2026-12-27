import { describe, expect, it } from 'vitest';
import { fixedOf, shown } from '../src/map/fixed.ts';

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
});
