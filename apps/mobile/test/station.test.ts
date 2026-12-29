import { expect, test } from 'vitest';
import { Berth, due, IN, OUT, WAIT } from '../src/rails/arrive.ts';
import { levelsOf } from '../src/rails/levels.ts';
import { ofSide } from '../src/rails/live.ts';
import type { Rails, Way } from '../src/rails/rails.ts';

// Four stations in a row and one across: the Island Line runs one level below the Tsuen Wan Line
const way = (id: string, no: string, line: number, stops: number[], more: Partial<Way>): Way => ({ id, no, name: `${no} line`, kind: 'metro', colour: '#e2231a', stops, secs: stops.map((_, i) => i * 120), line, ...more });
const r: Rails = {
  format: 1,
  stations: [['Chai Wan', 11424000, 2226000, []], ['Admiralty', 11416500, 2227900, [['A', 11416500, 2227900, 'Queensway'], ['', 0, 0]]], ['Kennedy Town', 11412800, 2228100, []], ['Tsuen Wan', 11411800, 2237300, []], ['Central', 11415800, 2228200, []]],
  lines: [
    way('i1', 'ISL', 1, [0, 1, 2], { deep: [-1, -2, -1], plats: ['', '2', ''] }), way('i2', 'ISL', 1, [2, 1, 0], { deep: [-1, -3, -1], plats: ['', '3', ''] }),
    way('t1', 'TWL', 2, [3, 1, 4], { deep: [0, -3, -2], plats: ['', '4', ''] }), way('t2', 'TWL', 2, [4, 1, 3], { deep: [-2, -2, 0], plats: ['', '1', ''], every: [2, 4], from: 360 }),
  ],
};

test('a station comes apart into its levels, from the street down', () => {
  const all = levelsOf(r, 1)!;
  expect(all.map((l) => [l.kind, l.title])).toEqual([['street', 'Street'], ['hall', 'Ticket hall'], ['plats', 'Platforms 1 and 2'], ['plats', 'Platforms 3 and 4']]);
  expect(all[0]!.exits).toEqual([{ id: 'A', at: 'Queensway' }]);
  expect(all[2]!.rows[0]!.map((s) => s && [s.no, s.to])).toEqual([['2', ['Kennedy Town']], ['1', ['Tsuen Wan']]]);
  expect(levelsOf({ ...r, lines: r.lines.map((w) => ({ ...w, deep: undefined })) }, 1)).toBeNull(); // all on the ground: nothing to take apart
});

test('above the street the hall lies between', () => {
  const up = levelsOf({ ...r, lines: r.lines.map((w) => ({ ...w, deep: w.stops.map(() => 2) })) }, 1)!;
  expect(up.map((l) => l.kind)).toEqual(['plats', 'hall', 'street']);
});

const side = (no: string) => levelsOf(r, 1)!.flatMap((l) => l.rows.flat()).find((s) => s?.no === no)!;
const noon = new Date(2026, 11, 28, 12).getTime(), night = new Date(2026, 11, 28, 3).getTime();
const at = (t: number) => ({ at: t, live: true, load: null, place: null });

test('trains are due when they really come, on the side they leave from', () => {
  const got = { at: noon, times: { 'TISL-ADM': [{ no: 'ISL', to: 'KET', says: 'Platform 9', times: [at(noon + 240_000), at(noon + 60_000)] }, { no: 'ISL', to: 'CHW', times: [at(noon + 90_000)] }] } };
  expect(due(r, 1, side('2'), got, noon)).toEqual([noon + 60_000, noon + 240_000]);
  expect(due(r, 1, side('3'), got, noon)).toEqual([noon + 90_000]);
  expect(ofSide(r, 1, side('2'), got.times)).toHaveLength(1);
  expect(due(r, 1, side('1'), got, noon)).toBeNull(); // nobody says for this line
  expect(due(r, 1, side('2'), got, noon + 200_000)).toBeNull(); // too old to be true
  expect(due(r, 1, side('1'), undefined, night)).toEqual([]); // no trains at night
});

const run = (b: Berth, plan: (t: number) => number[] | null, from: number, to: number, step = 500) => { const out: [number, number | null][] = []; for (let t = from; t <= to; t += step) out.push([t, b.at(t, plan(t))]); return out; };
const stood = (all: [number, number | null][]) => all.filter(([, x], i) => x === 0 && all[i - 1]?.[1] !== 0).map(([t]) => t);

test('a train glides in, stands from its time on, and leaves', () => {
  const all = run(new Berth(), () => [60_000, 240_000], 0, 300_000);
  expect(stood(all)).toEqual([60_000, 240_000]);
  const x = (t: number) => all.find(([a]) => a === t)![1];
  expect([x(60_000 - IN - 500), x(60_000 - 2_500)! < 0, x(60_000 + WAIT - 500), x(60_000 + WAIT + 2_500)! > 0, x(60_000 + WAIT + OUT + 500)]).toEqual([null, true, 0, true, null]);
  for (let i = 1; i < all.length; i++) if (all[i]![1] !== null && all[i - 1]![1] !== null) expect(all[i]![1]).toBeGreaterThanOrEqual(all[i - 1]![1]!); // never backwards
});
test('a time that is corrected brings no second train, and one that is due already never jumps in', () => {
  expect(stood(run(new Berth(), (t) => [t < 70_000 ? 60_000 : 95_000], 0, 200_000))).toEqual([60_000]);
  const late = run(new Berth(), (t) => (t < 30_000 ? [] : [29_000]), 0, 90_000);
  expect(stood(late)).toEqual([30_000 + IN]);
  expect(new Berth().at(65_000, [60_000])).toBe(0); // it was there before the page opened
});
test('without times they come now and then', () => {
  const all = stood(run(new Berth(() => 0.5), () => null, 0, 300_000));
  expect(all.length).toBeGreaterThan(4);
  expect(run(new Berth(), () => [], 0, 300_000).every(([, x]) => x === null)).toBe(true);
});
