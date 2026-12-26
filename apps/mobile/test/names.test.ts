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
    expect(names('中山')).toEqual(['中山公园 Zhongshan Park']);
    expect(names('zhongshan')).toEqual(['中山公园 Zhongshan Park']);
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
it('finds Chinese names by any part of them, and by their English ones', async () => {
  const n = await index([JSON.stringify([
    ['臺北車站', 't', '', 12151700, 2504800, 'Taipei Main Station'], ['忠孝東路四段200號', 'b', '', 12155000, 2504100], ['中環 Central', 't', '', 11415800, 2228200],
  ] satisfies Row[])], async () => undefined);
  const first = (q: string) => find(n, q, null)[0]?.name;
  expect(first('車站')).toBe('臺北車站 Taipei Main Station');
  expect(first('台北')).toBe('臺北車站 Taipei Main Station');
  expect(first('taipei main')).toBe('臺北車站 Taipei Main Station');
  expect(first('四段200')).toBe('忠孝東路四段200號');
  expect(first('central')).toBe('中環 Central');
  expect(first('環')).toBe('中環 Central');
});
it('finds a house by the numbers of its street', async () => {
  const n = await index([JSON.stringify([
    ['忠孝東路四段', 'n', '臺北市大安區', 12155000, 2504100, 'Section 4, Zhongxiao East Road', '1,-900,3;2,-900,-3;101,0,3;200,310,-3;210,350,-3;300,900,-3'],
    ['中正路100巷', 'n', '新北市板橋區', 12146000, 2501000, '', '1,0,0;3,20,0;9,60,0'],
    ['中正路100巷', 'n', '臺中市北區', 12068000, 2415000, '', '1,0,0;5,20,0'],
  ] satisfies Row[])], async () => undefined);
  const first = (q: string) => find(n, q, null)[0];
  for (const q of ['忠孝東路四段200號', '台北市大安區忠孝東路四段200號', '忠孝東路四段 200', 'zhongxiao east road section 4 200', '200 zhongxiao east road'])
    expect(first(q), q).toEqual({ name: '忠孝東路四段200號 Section 4, Zhongxiao East Road', note: '臺北市大安區', lon: 121.5531, lat: 25.04097, metres: null });
  const lane = await index([JSON.stringify([['忠孝東路四段17巷', 'n', '臺北市大安區', 12151700, 2504700, '', '1,0,0'], ['忠孝東路四段', 'n', '臺北市大安區', 12155000, 2504100, '', '200,0,0']] satisfies Row[])], async () => undefined);
  expect(find(lane, '台北市大安區忠孝東路四段200號', { lon: 121.517, lat: 25.047 })[0]!.name).toBe('忠孝東路四段200號'); // not the nearer lane without a 200
  expect(first('忠孝東路四段206號')).toMatchObject({ lon: 121.5535 }); // the closest there is
  expect(first('忠孝東路四段900號')).toMatchObject({ name: '忠孝東路四段 Section 4, Zhongxiao East Road' }); // no such house: the street
  expect(first('板橋區中正路100巷5之1號')).toMatchObject({ name: '中正路100巷5號', note: '新北市板橋區' });
  expect(find(n, '中正路100巷5號', { lon: 120.68, lat: 24.15 }).map((x) => x.note)).toEqual(['臺中市北區', '新北市板橋區']);
});
it('knows a place by its whole name in either language, and a house number written the Chinese way', async () => {
  const n = await index([JSON.stringify([
    ['旺角西通風樓', 'b', '', 11416000, 2231000, 'Mong Kok West Ventilation Building'], ['旺角', 't', '', 11417000, 2231900, 'Mong Kok'], ['546-548 彌敦道 Nathan Road', 'b', '', 11417000, 2231500],
  ] satisfies Row[])], async () => undefined);
  const first = (q: string) => find(n, q, { lon: 114.158, lat: 22.282 })[0]?.name;
  for (const q of ['旺角', 'mong kok', 'mong kok station', 'Mong Kok MRT']) expect(first(q), q).toBe('旺角 Mong Kok');
  const twice = await index([JSON.stringify([['中環 Central', 't', '', 11415800, 2228300, 'Central'], ['Central Air Station', 'b', '', 11415800, 2228100]] satisfies Row[])], async () => undefined);
  for (const q of ['central', 'central station', '中環']) expect(find(twice, q, { lon: 114.158, lat: 22.282 })[0]!.name, q).toBe('中環 Central');
  for (const q of ['彌敦道546號', '彌敦道 546號', '546 nathan road']) expect(first(q), q).toBe('546-548 彌敦道 Nathan Road');
});
