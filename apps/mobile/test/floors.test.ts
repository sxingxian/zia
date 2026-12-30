import { expect, test } from 'vitest';
import { reach, type Hall } from '../src/rails/halls.ts';
import { levelsOf } from '../src/rails/levels.ts';
import { lookOf } from '../src/rails/looks.ts';
import looks from '../src/rails/looks-sg.json';
import type { Rails, Way } from '../src/rails/rails.ts';
import { realOf, type Real } from '../src/rails/real.ts';
import my from '../src/rails/real-my.json';
import tw from '../src/rails/real-tw.json';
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
  const lines = (n: string) => (n === 'Tampines' ? ['EW', 'DT'] : ['']).flatMap((l) => realOf('SG', n, [l])?.floors ?? []).flatMap((f) => (f.rows ?? []).flatMap((x) => x.at)).flatMap((p) => (p ? [p[1]] : [])) ?? [], row = /^(-|none|gable|vault|flat)( (-|[0-9a-f]{6}|(?<=^\S+ \S+ \S+ )[0-9a-f]{6}o)){0,8}$/;
  for (const [name, its] of Object.entries(looks.stations as Record<string, Record<string, string>>)) for (const [no, x] of Object.entries(its)) {
    expect(x, name).toMatch(row);
    if (no !== '*') expect(lines(name), name).toContain(no);
  }
  for (const [, under, up] of Object.values(looks.lines)) { expect(under).toMatch(row); expect(up).toMatch(row); }
  for (const [name] of all) for (const no of lines(name)) expect(looks.lines, name).toHaveProperty(no);
  expect(lookOf('SG', 'Toa Payoh', 'NS', false, '#d42e12')).toMatchObject({ roof: 'none', post: '#e6cf1d', round: false, train: '#c8232c' });
  expect(lookOf('MY', 'Toa Payoh', 'NS', true, '#d42e12')).toMatchObject({ roof: 'flat', train: '#d42e12' });
});
test('a real ticket hall: walls that never cross, and all that stands in it is inside', () => {
  type P = readonly [number, number];
  const inside = (area: readonly P[], [x, z]: P) => { let hit = false; area.forEach(([ax, az], i) => { const [bx, bz] = area[(i + 1) % area.length]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit; }); return hit; };
  const near = (area: readonly P[], [x, z]: P) => Math.min(...area.map(([ax, az], i) => { const [bx, bz] = area[(i + 1) % area.length]!, [dx, dz] = [bx - ax, bz - az], t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(ax + dx * t - x, az + dz * t - z); }));
  const side = (a: P, b: P, c: P) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const halls = Object.entries(real as unknown as Record<string, Real>).filter(([, s]) => s.plan);
  expect(halls.length).toBeGreaterThan(60);
  for (const [name, { plan, under, floors }] of halls) for (const p of [plan, under]) if (p) {
    const w = p!.walls as readonly P[], n = w.length;
    expect(floors.map((f) => f.no), name).toContain(p!.no);
    expect(p!.out.length, name).toBeGreaterThan(0);
    const beside = floors.find((f) => f.no === p!.no)!.rows?.length; // then the lift stands on the platforms, not in the hall
    expect(inside(w, p!.office && (beside || p!.inside) ? [p!.office[0], p!.office[1]] : p!.office ? [p!.mid, 0] : [p!.out[0]!.at[0], 0]), `${name}: the lift`).toBe(true);
    for (const g of p!.gates) expect(inside(w, [g[0], g[1]]), `${name}: gates`).toBe(true);
    for (const o of p!.out) expect(near(w, o.at as P), `${name}: Exit ${o.id}`).toBeLessThan(2.5);
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (i || j < n - 1) {
      const [a, b, c, d] = [w[i]!, w[i + 1]!, w[j]!, w[(j + 1) % n]!];
      expect(side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0, `${name}: walls ${i} and ${j}`).toBe(false);
    }
  }
});
test('a station drawn from its whole plan: its own floors and as many platforms as there are, each with its trains', () => {
  const box = (y: number) => ({ y: 0, floor: [[[-900, -100, 900, -100, 900, 100, -900, 100]]], walls: [], wells: [], ...(y > 0 && { exits: [['A', 0, 0] as [string, number, number]] }) });
  const plat = (no: string, to: string[]) => [no, 'X', to, [-900, 50, 900, 50], [-900, 66, 900, 66]] as [string, string, string[], number[], number[]];
  const hall: Hall = { floors: [
    { no: 'G', title: 'Exit A & B1 Ground Level', y: 60, parts: [box(1)] }, { no: 'M', title: 'Exit D3 & D4 Mezzanine Level', y: 30, parts: [box(0)] },
    { no: 'C', title: 'Concourse Level', y: 0, parts: [{ ...box(0), rail: [[1, 0, 0, 80, 0]] }] },
    { no: 'P', title: 'Platform Level', y: -60, parts: [box(0)], plats: [plat('1', ['Marina South Pier']), plat('2', ['Jurong East']), plat('3', ['Jurong East']), plat('4', ['Nowhere'])] }], runs: [], cores: [] };
  const levels = levelsOf(three('Drawn', 'X', -2, 20), 1, 'HK', { format: 1, credit: '', stations: { Drawn: hall } })!;
  expect(levels.map((l) => [l.no, l.kind, l.title, l.high])).toEqual([['G', 'street', 'Street', 0], ['M', 'link', 'Mezzanine', -1], ['', 'hall', 'Ticket hall', -2], ['P', 'plats', 'Platforms 1, 2 and 3', -3]]);
  expect(levels[3]!.rows.map(([s]) => [s.no, s.ways, !!s.idle])).toEqual([['1', ['there'], false], ['2', ['back'], false], ['3', ['back'], false], ['4', [], true]]);
  expect(levels.every((l) => l.left && l.drawn === hall)).toBe(true);
  expect(reach(hall)).toEqual([90, 10]);
});

test('knows the floors of Taiwan and Malaysia from the top down, each with one street and a hall', () => {
  for (const [name, { floors }] of Object.entries({ ...tw, ...my } as unknown as Record<string, Real>)) {
    const high = floors.map((f) => (f.no === 'G' ? 0 : Number(f.no.slice(1)) * (f.no[0] === 'B' ? -1 : 1)));
    expect(high, name).toEqual([...new Set(high)].sort((a, b) => b - a));
    expect(floors.filter((f) => f.street), name).toHaveLength(1);
    expect(floors.some((f) => f.hall) && floors.some((f) => f.rows?.length), name).toBe(true);
  }
});
test('two stations of one name are told apart by their lines', () => {
  expect(shape(three('Tampines', 'EW', 2, 14), 'SG')).toEqual([['L2', 'plats', 'middle AB'], ['L1', 'hall']]);
  expect(shape(three('Tampines', 'DT', -2, 14), 'SG')).toEqual([['L1', 'street'], ['B1', 'link'], ['B2', 'hall'], ['B3', 'plats', 'middle AB']]);
});
