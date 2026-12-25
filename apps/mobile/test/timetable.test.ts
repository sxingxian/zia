import { describe, expect, it } from 'vitest';
import { vehicles } from '../src/bus/feed.ts';
import { ahead, around, board, covers, fnv1a, road, type Timetable } from '../src/bus/timetable.ts';

// --- a feed, written by hand as the services write it ---
const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))]);
const msg = (no: number, ...b: number[][]) => { const x = b.flat(); return [...varint(no * 8 + 2), ...varint(x.length), ...x]; };
const str = (no: number, s: string) => msg(no, [...new TextEncoder().encode(s)]);
const int = (no: number, n: number) => [...varint(no * 8), ...varint(n)];
const float = (no: number, n: number) => [...varint(no * 8 + 5), ...new Uint8Array(new Float32Array([n]).buffer)];
const bus = (trip: string, lon: number, lat: number, at: number) => msg(2, str(1, 'e'), msg(4, msg(1, str(1, trip), str(2, '11:12:02'), str(5, 'R1')), msg(2, float(1, lat), float(2, lon), float(3, 90)), int(5, at / 1000), msg(8, str(1, 'WXY 1'))));

describe('the feed of live positions', () => {
  it('reads buses and skips the rest', () => {
    const t = Date.UTC(2026, 11, 25, 1);
    const feed = new Uint8Array([...msg(1, str(1, '2.0'), int(3, t / 1000)), ...bus('t1', 101.65, 3.12, t - 5_000), ...msg(2, str(1, 'gone'), int(2, 1)), ...bus('t2', 0, 0, t)]);
    const all = vehicles(feed);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: 'WXY 1', trip: 't1', route: 'R1', at: t - 5_000 });
    expect(all[0]).toMatchObject({ bearing: 90, start: 672 });
    expect(all[0]!.lon).toBeCloseTo(101.65, 4);
  });
  it('does not take an error page for a feed', () => {
    expect(() => vehicles(new TextEncoder().encode('<html>Too many requests</html>'))).toThrow();
    expect(vehicles(new Uint8Array())).toEqual([]);
    expect(() => vehicles(new Uint8Array([18, 200, 1, 0]))).toThrow(); // cut off
  });
});

// Friday 25 December 2026, clocks 8 hours ahead. Stops 1.1 km apart going north, 5 minutes each.
const at = (h: number, m = 0, day = 25) => Date.UTC(2026, 11, day, h - 8, m);
const t: Timetable = {
  format: 1, zone: 'Asia/Kuala_Lumpur', until: 20271231, box: [101.6, 3.1, 101.6, 3.13],
  stops: [['A', 'Alpha', 10160000, 310000], ['B', 'Beta', 10160000, 311000], ['C', 'Gamma', 10160000, 312000], ['D', 'Delta', 10160000, 313000]],
  days: [[31, 20260101, 20271231, [], [20261224]], [96, 20260101, 20271231, [], []]],
  lines: [{ no: 'T789', to: 'Delta', route: 'R1', stops: [0, 1, 2, 3], runs: [[0, 5, 10, 15]], trips: [0, 0, 480, 0, 0, 510, 1, 0, 490, 0, 0, 1445], ids: [fnv1a('t1'), fnv1a('t2'), fnv1a('sat'), fnv1a('night')] }],
};
const times = (stop: string, now: number, v: Parameters<typeof board>[3] = []) => board(t, stop, now, v).flatMap((l) => l.times);

describe('planned times', () => {
  it('knows the clocks and the days', () => {
    expect(ahead('Asia/Kuala_Lumpur', at(8))).toBe(8 * 3_600_000);
    expect(around(t, at(0, 30)).map((d) => d.runs)).toEqual([[false, false], [true, false], [false, true]]); // the 24th was taken out, the 26th is a Saturday
  });
  it('lists the next buses, planned', () => {
    expect(board(t, 'B', at(8))).toEqual([{ no: 'T789', to: 'D', times: [{ at: at(8, 5), live: false, load: null, place: null }, { at: at(8, 35), live: false, load: null, place: null }] }]);
    expect(times('B', at(8, 7)).map((x) => x.at)).toEqual([at(8, 35)]);
    expect(board(t, 'D', at(8))).toEqual([]); // it ends there
    expect(board(t, '?', at(8))).toEqual([]);
  });
  it('still has the bus of the evening before after midnight', () => {
    expect(times('B', at(0, 2, 26)).map((x) => x.at)).toEqual([at(0, 10, 26)]);
    expect(times('B', at(0, 2, 25))).toEqual([]); // not after a day it did not run
  });
});

describe('estimates from where the buses are', () => {
  const v = (trip: string, lat: number, seen: number, lon = 101.6) => ({ id: 'x', trip, route: 'R1', lon, lat, at: seen });
  it('brings a late bus as late as it is', () => {
    // planned half way between A and B at 8:02:30, seen there at 8:09
    const [first, second] = times('C', at(8, 9), [v('t1', 3.105, at(8, 9))]);
    expect(first).toMatchObject({ at: at(8, 16) + 30_000, live: true, place: { lat: 3.105 } });
    expect(second).toMatchObject({ at: at(8, 40), live: false });
  });
  it('leaves out a bus that has been here, even before its time', () => {
    expect(times('B', at(8, 3), [v('t1', 3.115, at(8, 3))]).map((x) => x.at)).toEqual([at(8, 35)]);
  });
  it('trusts no old, far or unknown position', () => {
    for (const x of [v('t1', 3.105, at(7, 50)), v('t1', 3.105, at(8), 101.7), v('nobody', 3.105, at(8)), v('', 3.105, at(8))])
      expect(times('B', at(8), [x])[0]).toMatchObject({ at: at(8, 5), live: false });
  });
});

describe('what real buses do', () => {
  const v = (trip: string, lat: number, seen: number, more = {}) => ({ id: `${trip}${lat}`, trip, route: 'R1', lon: 101.6, lat, at: seen, ...more });
  it('waits at the first stop until it is time', () => {
    expect(times('B', at(7, 50), [v('t1', 3.1, at(7, 50))])[0]).toMatchObject({ at: at(8, 5), live: true });
  });
  // from A to D and back on the same road, 5 minutes a stop
  const loop: Timetable = { ...t, lines: [{ ...t.lines[0]!, stops: [0, 1, 2, 3, 2, 1, 0], runs: [[0, 5, 10, 15, 20, 25, 30]], trips: [0, 0, 480], ids: [fnv1a('t1')] }] };
  const back = (b: ReturnType<typeof v>, now: number) => board(loop, 'B', now, [b]).flatMap((l) => l.times.map((x) => x.at));
  it('tells the way there from the way back, by the plan or by where the bus faces', () => {
    expect(back(v('t1', 3.115, at(8, 8)), at(8, 8))).toEqual([at(8, 25) + 30_000]); // 30 seconds late, on the way there
    expect(back(v('t1', 3.115, at(8, 22)), at(8, 22))).toEqual([at(8, 24) + 30_000]);
    expect(back(v('t1', 3.115, at(8, 15), { bearing: 180 }), at(8, 15))).toEqual([at(8, 17) + 30_000]);
    expect(back(v('t1', 3.115, at(8, 15), { bearing: 1 }), at(8, 15))).toEqual([at(8, 32) + 30_000]);
  });
  it('knows buses that go every so many minutes by when they began', () => {
    const id = fnv1a('often');
    const often: Timetable = { ...t, lines: [{ ...t.lines[0]!, trips: [0, 0, 480, 0, 0, 495, 0, 0, 510], ids: [id, id, id] }] };
    const seen = [v('often', 3.105, at(8, 7), { start: 483 }), v('often', 3.1, at(8, 7), { start: 487 })];
    // the first takes the place of 8:00, the second that of 8:15, and 8:30 is as planned
    expect(board(often, 'C', at(8, 7), seen)[0]!.times).toMatchObject([{ at: at(8, 14) + 30_000, live: true }, { at: at(8, 17), live: true }, { at: at(8, 40), live: false }]);
  });
});

it('unpacks a road', () => {
  expect(road('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([{ lat: 38.5, lon: -120.2 }, { lat: 40.7, lon: -120.95 }, { lat: 43.252, lon: -126.453 }]);
  expect(covers(t, { lon: 101.61, lat: 3.11 })).toBe(true);
  expect(covers(t, { lon: 103.8, lat: 1.3 })).toBe(false);
});
