import { describe, expect, it } from 'vitest';
import { find, index, nameAt, type Row } from '../src/roads/names';

const rows: Row[] = [
  ['Changi Airport', 'a', '', 10400207, 135070],
  ['Changi Airport Famous Noodle', 'p', '411 Balestier Road', 10385000, 132600],
  ['Toa Payoh', 't', '', 10384700, 133250],
  ['Toa Payoh', 'a', '', 10385600, 133400],
  ['Toa Payoh Public Library', 'p', '6 Toa Payoh Central 319191', 10384900, 133200],
  ['Toa Payoh Public Library', 'b', '', 10384910, 133205],
  ['Library', 'p', '', 10377000, 129700],
  ['54 Lorong 5 Toa Payoh', 'b', '310054', 10385200, 133700],
  ['520 Lorong 6 Toa Payoh', 'b', '310520', 10384850, 133300],
  ['Café Été', 'p', '', 10384000, 133000],
  ['中山公园', 'p', '', 10384600, 132700, 'Zhongshan Park'],
];
const here = { lon: 103.8478, lat: 1.3343 };
const all = await index([JSON.stringify(rows.slice(0, 5)), JSON.stringify(rows.slice(5))], async () => undefined);
const names = (typed: string) => find(all, typed, here).map((x) => x.name);

describe('finding a place', () => {
  it('puts the airport before the noodle shop that is nearer', () => expect(names('Changi Airport')).toEqual(['Changi Airport', 'Changi Airport Famous Noodle']));
  it('tells one place once', () => expect(names('library')).toEqual(['Toa Payoh Public Library', 'Library']));
  it('knows a number from a longer one', () => expect(names('lor 5 toa payoh')).toEqual(['54 Lorong 5 Toa Payoh']));
  it('finds blocks, postcodes and stations the way people say them', () => {
    expect(names('blk 520 toa payoh')).toEqual(['520 Lorong 6 Toa Payoh']);
    expect(names('310054')).toEqual(['54 Lorong 5 Toa Payoh']);
    expect(find(all, 'toa payoh mrt', here)).toMatchObject([{ name: 'Toa Payoh', note: 'Station' }]);
  });
  it('needs no accents, and takes other scripts and names', () => {
    expect(names('cafe ete')).toEqual(['Café Été']);
    expect(names('中山')).toEqual(['中山公园']);
    expect(names('zhongshan')).toEqual(['中山公园']);
  });
  it('finds nothing for next to nothing', () => { expect(names(' ')).toEqual([]); expect(names('.*')).toEqual([]); expect(names('blk')).toEqual([]); });
  it('names a spot after what stands there', () => {
    expect(nameAt(all, { lon: 103.8521, lat: 1.3371 })).toBe('54 Lorong 5 Toa Payoh');
    expect(nameAt(all, { lon: 103.9, lat: 1.3 })).toBeNull();
  });
});
it('can be searched while the rest is still being opened, and stops when nobody looks any more', async () => {
  const many = (name: string, n = 5_000) => JSON.stringify(Array.from({ length: n }, (_, i): Row => [`${name} ${i}`, 's', '', 10_380_000 + i * 50, 130_000]));
  const got: number[] = [];
  await index([many('Jalan'), many('Lorong'), many('Lebuh')], async () => undefined, (n) => got.push(find(n, 'jalan 7', null).length) < 2);
  expect(got).toEqual([20, 20]); // after 5,000 and after 10,000
});
it('finds the nearest of thousands of the same', async () => {
  const n = await index([JSON.stringify(Array.from({ length: 9_000 }, (_, i): Row => [`Jalan ${i}`, 's', '', 10_380_000 + i * 50, 130_000]))], async () => undefined);
  expect(find(n, 'jalan', { lon: 103.8 + 8_000 * 0.0005, lat: 1.3 }, 1)[0]!.name).toBe('Jalan 8000');
});
