import { expect, test } from 'vitest';
import { levelsOf } from '../src/rails/levels.ts';
import { lookOf } from '../src/rails/looks.ts';
import looks from '../src/rails/looks-sg.json';
import type { Rails, Way } from '../src/rails/rails.ts';
import { realOf, type Real } from '../src/rails/real.ts';
import real from '../src/rails/real-sg.json';

const pack = (all: number[][]) => { // a road the way the line files hold it
  let [lat, lon, out] = [0, 0, ''];
  const put = (n: number) => { let v = n < 0 ? ~(n << 1) : n << 1; for (; v >= 32; v >>= 5) out += String.fromCharCode((32 | (v & 31)) + 63); out += String.fromCharCode(v + 63); };
  for (const [x, y] of all as [number, number][]) { put(y - lat); put(x - lon); [lat, lon] = [y, x]; }
  return out;
};
const line = (id: string, no: string, stops: number[], deep: number, y: number): Way => ({ id, no, name: `${no} line`, kind: 'metro', colour: '#e2231a', stops, secs: stops.map((_, i) => i * 120), line: 1, deep: stops.map(() => deep), road: pack((stops[0] === 0 ? [0, 1, 2] : [2, 1, 0]).map((x) => [10383000 + x * 1000, 130000 + y])) });
const three = (name: string, no: string, deep: number, apart: number): Rails => ({ format: 1, stations: [['Jurong East', 10383000, 130000, []], [name, 10384000, 130000, [['A', 10384000, 130000, '']]], ['Marina South Pier', 10385000, 130000, []]],
  lines: [line('there', no, [0, 1, 2], deep, 0), line('back', no, [2, 1, 0], deep, Math.round(apart / 1.1132))] });
const shape = (r: Rails, cc?: string) => levelsOf(r, 1, cc)!.map((l) => [l.no, l.kind, ...l.rows.map(([a, b], n) => `${l.sides[n] ? 'outside' : 'middle'} ${a.no}${b ? b.no : ''}`)]);

test('Somerset as it was built: one platform between two tracks, under one hall', () => {
  const r = three('Somerset', 'NS', -2, 14);
  expect(shape(r, 'SG')).toEqual([['L1', 'street'], ['B1', 'hall'], ['B2', 'plats', 'middle AB']]);
  const [a, b] = levelsOf(r, 1, 'SG')![2]!.rows[0]!;
  expect([a.ways, a.to, b!.ways, b!.to]).toEqual([['back'], ['Jurong East'], ['there'], ['Marina South Pier']]);
  expect(shape(r, 'MY').map((x) => x[1])).toEqual(['street', 'hall', 'plats']); // a station of that name elsewhere is another one
});
test('elsewhere the tracks say how a line’s platforms lie', () => {
  const rows = (deep: number, apart: number) => levelsOf(three('Nowhere', 'X', deep, apart), 1)!.filter((l) => l.kind === 'plats').map((l) => l.sides);
  expect(rows(-2, 14)).toEqual([[false]]); // far apart: the platform lies between them
  expect(rows(2, 4.5)).toEqual([[true]]); // side by side: the platforms are outside
  expect(rows(-2, 1.5)).toEqual([[false], [false]]); // one over the other: two levels
  expect(rows(2, 1.5)).toHaveLength(1); // never so above the ground
});
test('platforms on the ground are a level too', () => {
  const r = three('Nowhere', 'X', 0, 14), under: Way = { ...line('deep', 'Y', [0, 1, 2], -2, 0), line: 2 };
  expect(levelsOf({ ...r, lines: [...r.lines, under] }, 1)!.map((l) => [l.kind, l.ground, l.rows.length])).toEqual([['plats', true, 1], ['hall', false, 0], ['plats', false, 1]]);
});

const all = Object.entries(real as unknown as Record<string, Real>);
test('every floor of every station in Singapore makes sense', () => {
  expect(all.length).toBeGreaterThan(180);
  for (const [name, { floors }] of all) {
    const plats = floors.flatMap((f) => (f.rows ?? []).flatMap((x) => x.at)).filter((p) => !!p), at = floors.flatMap((f) => (/^[LB]\d$/.test(f.no) ? [Number(f.no.slice(1)) * (f.no[0] === 'B' ? -1 : 1)] : [])); // but for those between two
    expect(floors.filter((f) => f.street), name).toHaveLength(1);
    expect(plats.length, name).toBeGreaterThan(0);
    expect(floors.some((f) => f.hall), name).toBe(true);
    expect(new Set(floors.map((f) => f.no)).size, name).toBe(floors.length);
    expect(new Set(plats.map((p) => `${p[1]} ${p[0]}`)).size, name).toBe(plats.length); // no platform twice
    expect(at, name).toEqual([...at].sort((a, b) => b - a)); // from the top
  }
});
test('the colours are colours, of stations that exist, on lines that stop there', () => {
  const lines = (n: string) => realOf('SG', n)?.floors.flatMap((f) => (f.rows ?? []).flatMap((x) => x.at)).flatMap((p) => (p ? [p[1]] : [])) ?? [], row = /^(-|none|gable|vault|flat)( (-|[0-9a-f]{6}|(?<=^\S+ \S+ \S+ )[0-9a-f]{6}o)){0,8}$/;
  for (const [name, its] of Object.entries(looks.stations as Record<string, Record<string, string>>)) for (const [no, x] of Object.entries(its)) {
    expect(x, name).toMatch(row);
    if (no !== '*') expect(lines(name), name).toContain(no);
  }
  for (const [, under, up] of Object.values(looks.lines)) { expect(under).toMatch(row); expect(up).toMatch(row); }
  for (const [name] of all) for (const no of lines(name)) expect(looks.lines, name).toHaveProperty(no);
  expect(lookOf('SG', 'Toa Payoh', 'NS', false, '#d42e12')).toMatchObject({ roof: 'none', post: '#e6cf1d', round: false, train: '#c8232c' });
  expect(lookOf('MY', 'Toa Payoh', 'NS', true, '#d42e12')).toMatchObject({ roof: 'flat', train: '#d42e12' });
});
