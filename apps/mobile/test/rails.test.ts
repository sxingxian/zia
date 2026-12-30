import { describe, expect, it } from 'vitest';
import { Kept } from '../src/rails/kept.ts';
import { asks, board, leaves } from '../src/rails/live.ts';
import { due } from '../src/rails/arrive.ts';
import { around, dots, entry, gap, byLine, going, inSight, near, often, rhythm, same, search, station, stopsOf, toOf, type Rails, type Way } from '../src/rails/rails.ts';
import { credits, nextAt, ofPlatform, planned, say, trainFor, type Times } from '../src/rails/times.ts';

// About 1.1 km between two stations along the equator; a tram stop beside the first; a ring; a branch; another city
const at = (x: number, y = 0): [number, number] => [Math.round(x * 1000), Math.round(y * 1000)];
const names: [string, number, number][] = [['Harbour', ...at(0)], ['Outram', ...at(1)], ['Châtelet', ...at(2)], ['End', ...at(3)], ['Harbour stop', ...at(0, 0.1)], ['Far tram', ...at(0.4)], ['Side', ...at(2, 1)], ['Other', ...at(500)], ['City', ...at(501)]];
const way = (w: Partial<Way> & Pick<Way, 'id' | 'stops' | 'line'>): Way => ({ no: 'NE', name: 'North East Line', kind: 'metro', colour: '#9900aa', secs: w.stops.map((_, i) => i * 120), ...w });
const r: Rails = {
  format: 1, stations: names.map(([n, x, y]) => [n, x, y, [], []]),
  lines: [
    way({ id: 'a', line: 0, stops: [0, 1, 2, 3], every: [3, 6], from: 330 }), way({ id: 'b', line: 0, stops: [3, 2, 1, 0], as: 0 }), way({ id: 'c', line: 0, stops: [0, 1, 6], pieces: ['??_ibE?', '??_ibE?'] }),
    way({ id: 'd', line: 3, no: '5', name: 'Tram 5', kind: 'tram', stops: [4, 5] }),
    way({ id: 'e', line: 4, no: 'CC', name: 'Circle', stops: [1, 2, 6, 1, 2, 6] }),
    way({ id: 'f', line: 5, no: '1', name: 'Elsewhere', stops: [7, 8] }),
  ],
};
const here = { lon: 0, lat: 0 }, noon = new Date(2026, 11, 28, 12), rush = new Date(2026, 11, 28, 8), night = new Date(2026, 11, 28, 3);

describe('metro and tram lines', () => {
  it('nearest stations come with their lines, and a metro further off goes before a tram stop', () => {
    expect(near(r, here, 1).map((s) => s.name)).toEqual(['Harbour']);
    expect(near(r, { lon: 0.006, lat: 0 }, 1).map((s) => s.name)).toEqual(['Outram']);
    expect(station(r, 1).marks.map((m) => m.no)).toEqual(['CC', 'NE']);
  });
  it('from a station each way once, not to where the train ends, and a ring by its next stop', () => {
    expect(going(r, 1).map((g) => [g.way.no, g.loop ? g.next : g.to])).toEqual([['CC', 'Châtelet'], ['NE', 'End'], ['NE', 'Harbour'], ['NE', 'Side']]);
    expect(going(r, 3).map((g) => g.to)).toEqual(['Harbour']);
    expect(byLine(going(r, 1), () => 'Every 5 min').map((x) => [x.way.no, x.to])).toEqual([['CC', 'Goes in a circle'], ['NE', 'To End, Harbour or Side']]);
  });
  it('says how often only where somebody says so', () => {
    const [a, , c] = r.lines as [Way, Way, Way];
    expect([rush, noon, night].map((d) => often(gap(a, d)))).toEqual(['Every 3 min', 'Every 6 min', 'Not now']);
    expect([often(gap(c, noon)), rhythm(c), rhythm(a)]).toEqual(['', '', 'Every 3 min at rush hour, 6 min otherwise']);
  });
  it('the stops of a line count from where someone is, and a ring is gone round once', () => {
    const line = entry(r, 0)!;
    expect(line.ways.map((w) => toOf(r, w))).toEqual(['To End', 'To Harbour', 'To Side']);
    expect(stopsOf(r, line.ways[0]!, 1).map((s) => [s.name, s.minutes, s.before])).toEqual([['Harbour', null, true], ['Outram', null, false], ['Châtelet', 2, false], ['End', 4, false]]);
    expect(stopsOf(r, r.lines[4]!, 6).map((s) => [s.name, s.minutes])).toEqual([['Side', null], ['Outram', 2], ['Châtelet', 4]]);
  });
  it('lists the lines of this city only, metros first', () => {
    expect(around(r, here).map((e) => e.no)).toEqual(['CC', 'NE', '5']);
  });
  it('finds a station without its accents, and again in a newer file', () => {
    expect(search(r, 'chat', here).map((s) => s.name)).toEqual(['Châtelet']);
    expect(search(r, ' ', here)).toEqual([]);
    expect([same(r, here, 'Harbour'), same(r, here, 'Gone'), same(r, { lon: 9, lat: 9 }, 'Harbour')]).toEqual([0, 0, null]);
  });
  it('draws each track once, pieces apart, and only what is in sight', () => {
    expect(inSight(r, here, 1000).map((t) => t.key)).toEqual(['0.0', '2.0', '2.1', '3.0', '4.0']);
    const both = { ...r, lines: [r.lines[0]!, { ...r.lines[0]!, stops: [...r.lines[0]!.stops].reverse() }] }; // the way back has its own track
    expect(inSight(both, here, 1000).map((t) => t.key)).toEqual(['0.0']);
    expect([dots(r, here, 1000).length, dots(r, here, 9_000).some((s) => s.name === 'Far tram'), dots(r, here, 20_000)]).toEqual([4, false, []]);
  });
});

describe('the lines on this phone', () => {
  const make = (more: { fail?: boolean; version?: string; disk?: Map<string, string>; halls?: string[] } = {}) => {
    const disk = more.disk ?? new Map<string, string>(), asked: string[] = [], state = { fail: !!more.fail, now: 1e12 };
    const k = new Kept({
      api: async (p) => { asked.push(p); if (state.fail) throw new Error('offline'); return { version: more.version ?? '2026.12.28-1', countries: ['SG', 'US'], timed: ['SG'], halls: more.halls } as never; },
      bytes: async (p) => { asked.push(p); if (state.fail) throw new Error('offline'); return new TextEncoder().encode(JSON.stringify(r)); },
      load: async (n) => disk.get(n) ?? null, save: async (n, t) => void disk.set(n, t), now: () => state.now,
    });
    return { k, disk, asked, state };
  };
  it('fetches a country once, whole, and all states as one', async () => {
    const { k, asked } = make();
    await k.open('US-NY'); await k.open('US-NJ');
    expect(asked).toEqual(['/rails', '/rails/2026.12.28-1/US']);
    expect(k.get().rails?.lines.length).toBe(6);
  });
  it('knows where there are none without asking for them', async () => {
    const { k, asked } = make();
    await k.open('IS');
    expect([k.get().none, k.get().rails, asked]).toEqual([true, null, ['/rails']]);
  });
  it('keeps what it has without internet, says so when it has nothing, and tries again', async () => {
    const first = make(); await first.k.open('SG');
    const off = make({ fail: true, disk: first.disk }); await off.k.open('SG');
    expect([off.k.get().rails !== null, off.k.get().failed]).toEqual([true, false]);
    const none = make({ fail: true }); await none.k.open('SG');
    expect([none.k.get().rails, none.k.get().failed]).toEqual([null, true]);
    none.state.fail = false; await none.k.open('SG');
    expect([none.k.get().rails !== null, none.k.get().failed]).toEqual([true, false]);
  });
  it('takes a newer file, and leaves the same one alone', async () => {
    const first = make(); await first.k.open('SG');
    const again = make({ disk: first.disk }); await again.k.open('SG');
    expect(again.asked).toEqual(['/rails']);
    const newer = make({ disk: first.disk, version: '2027.01.06-2' }); await newer.k.open('SG');
    expect(newer.asked).toEqual(['/rails', '/rails/2027.01.06-2/SG']);
  });
  it('fetches the timetable once a station is open, and never one of another version', async () => {
    const first = make(); await first.k.open('SG'); await Promise.all([first.k.timed(), first.k.timed()]);
    expect([first.asked.slice(2), first.k.get().times !== null]).toEqual([['/rails/2026.12.28-1/SG-times'], true]);
    const off = make({ fail: true, disk: first.disk }); await off.k.open('SG'); await off.k.timed();
    expect(off.k.get().times).not.toBeNull();
    const newer = make({ disk: first.disk, version: '2027.01.06-2' }); await newer.k.open('SG'); await newer.k.timed();
    expect(newer.asked.at(-1)).toBe('/rails/2027.01.06-2/SG-times');
    const none = make(); await none.k.open('US'); await none.k.timed();
    expect([none.asked.length, none.k.get().times]).toEqual([2, null]);
  });
  it('fetches the plans of the stations with it, only where there are some', async () => {
    const { k, asked } = make({ halls: ['US'] });
    await k.open('SG'); await k.timed(); await k.open('US'); await k.timed();
    expect(asked.filter((p) => p.endsWith('-halls'))).toEqual(['/rails/2026.12.28-1/US-halls']);
    expect([k.get().halls !== null, k.get().times]).toEqual([true, null]);
  });
  it('remembers saved stations and whether lines are shown', async () => {
    const a = make(); await a.k.open('SG');
    a.k.star({ cc: 'SG', name: 'Outram', lon: 0.01, lat: 0 }); a.k.show(false);
    const b = make({ disk: a.disk }); await b.k.open('SG');
    expect([b.k.get().on, b.k.get().saved.map((s) => s.name)]).toEqual([false, ['Outram']]);
    b.k.star({ cc: 'SG', name: 'Outram', lon: 0.01, lat: 0 });
    expect(b.k.get().saved).toEqual([]);
  });
});

describe('the next trains', () => {
  const line = (id: string, kind: Way['kind'], stops: number[]): Way => ({ id, no: id, name: id, kind, colour: '#123456', stops, secs: stops.map((_, n) => n * 60), line: stops[0]! });
  const hk: Rails = { format: 1, stations: [['Admiralty', 11416500, 2227900, []], ['Central', 11415800, 2228200, []], ['Kennedy Town', 11412800, 2228100, []], ['Tuen Mun', 11397300, 2239500, []], ['Shan King', 11396700, 2240000, []]],
    lines: [line('ISL', 'metro', [0, 1, 2]), line('TML', 'metro', [3, 0]), line('505', 'light', [4, 3])] };
  it('asks for the lines and stops of a station', () => {
    expect(asks('HK', hk, 0)).toEqual(['TISL-ADM', 'TTML-ADM']);
    expect(asks('HK', hk, 3)).toEqual(['TTML-TUM', 'L295']);
    expect(asks('HK', hk, 4)).toHaveLength(2);
    expect(asks('SG', hk, 0)).toEqual([]);
  });
  it('finds London’s lines and stations by the names it uses', () => {
    const gb: Rails = { ...hk, stations: [['Bank', -8910, 5151263, [], ['940GZZLUBNK']], ['Liverpool Street', -8200, 5151800, []], ["King's Cross St Pancras", 11409, 5169400, []]], lines: [{ ...line('', 'metro', [0, 1, 2]), id: 'c', name: 'Central line' }] };
    const now = 1_000_000_000, got = { at: now, times: { '940GZZLUBNK': [{ no: 'Central', to: "King's Cross St. Pancras", says: 'Eastbound, Platform 6', times: [{ at: now + 120_001, live: true, load: null, place: null }] }] } };
    expect(asks('GB', gb, 0)).toEqual(['940GZZLUBNK']);
    expect(board(gb, 0, got, now)!.map((x) => [x.note, x.first, x.way?.id])).toEqual([['Eastbound, Platform 6', '2 min', 'c']]);
  });
  it('says where they go, until the times are old', () => {
    const now = 1_000_000_000, t = (m: number) => ({ at: now + m * 60_000 + 1, live: true, load: null, place: null });
    const got = { at: now, times: { 'TISL-ADM': [{ no: 'ISL', to: 'CEN', says: 'Platform 2', times: [t(-3), t(0), t(5)] }, { no: 'ISL', to: 'KET', says: 'Platform 2', times: [t(-3)] }, { no: 'XXX', to: 'KET', times: [t(1)] }] } };
    expect(board(hk, 0, got, now)!.map((x) => [x.to, x.note, x.first, x.then, x.way?.id])).toEqual([['To Central', 'Platform 2', 'Now', 'then 5', 'ISL']]);
    expect(board(hk, 0, got, now + 100_000)).toBeNull();
    expect(board(hk, 0, undefined, now)).toBeNull();
    const ride = (stops: number[], ready: number) => leaves(hk, stops.map((i) => ({ lon: hk.stations[i]![1] / 1e5, lat: hk.stations[i]![2] / 1e5 })), { ...got.times, more: [{ no: 'ISL', to: 'KET', times: [t(7)] }] }, ready);
    expect([ride([0, 1], now), ride([0, 1, 2], now), ride([0, 1], now + 6 * 60_000), ride([0, 1], now + 9 * 60_000)]).toEqual([now + 1, now + 7 * 60_000 + 1, now + 7 * 60_000 + 1, undefined]); // that to Central does not go on
  });
});

describe('the timetable', () => {
  // from Monday 28 Dec 2026 on; service 0 runs Monday to Thursday, 1 only on Tuesday
  const t = (more: Partial<Times> = {}): Times => ({
    format: 1, from: 20261228, days: 60, zones: ['Asia/Singapore'], credits: [['Us', 'https://example.org', 0, 11]], services: ['f', '2'],
    ways: [
      { line: 0, stops: [0, 1, 2, 3], zone: 0, by: 0, runs: [[0, 2, 4, 6]], trips: [[0, 0, 480, 10, 10, 10], [1, 0, 485]] },
      { line: 0, stops: [0, 1, 6], zone: 0, by: 0, runs: [[0, 2, 9]], trips: [[0, 0, 484], [0, 0, 1439]] },
      { line: 0, stops: [3, 2, 1, 0], to: 'Airport', zone: 0, by: 0, runs: [[0, 2, 4, 6]], often: [[0, 0, 360, 540, 4]] },
    ], ...more,
  });
  const sg = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h - 8, m);
  const times = (x: { times: number[] }) => x.times.map((at) => new Date(at + 8 * 3600_000).toISOString().slice(11, 16));
  it('says when the next trains come here, by where they go', () => {
    const all = nextAt(r, t(), 1, sg(28, 8, 1));
    expect(all.map((n) => [n.name ?? n.to, times(n), n.every, n.way?.id])).toEqual([['Airport', [], 4, 'b'], [3, ['08:02', '08:12', '08:22'], undefined, 'a'], [6, ['08:06'], undefined, 'c']]);
    expect(planned(r, 1, all, sg(28, 8, 1)).map((x) => [x.to, x.note, x.way?.id])).toEqual([['To Airport', 'Next stop Harbour', 'b'], ['To End', 'Next stop Châtelet', 'a'], ['To Side', 'Last stop', 'c']]);
  });
  it('knows the day: one train more on Tuesday, none on Friday, and yesterday’s after midnight', () => {
    expect(times(nextAt(r, t(), 0, sg(29, 8, 1)).find((n) => n.to === 3)!)).toEqual(['08:05', '08:10', '08:20']);
    expect(nextAt(r, t(), 0, sg(1 + 31, 8)).flatMap(times)).toEqual([]); // New Year's Day
    expect(times(nextAt(r, t(), 1, sg(29, 0, 0)).find((n) => n.to === 6)!)[0]).toBe('00:01');
  });
  it('says nothing about days it does not know, nor where a train ends', () => {
    expect(nextAt(r, t(), 0, Date.UTC(2027, 0, 9))).toEqual([]);
    expect(nextAt(r, t(), 3, sg(28, 8)).map((n) => n.name)).toEqual(['Airport']);
    expect(nextAt(r, null, 0, sg(28, 8))).toEqual([]);
  });
  it('at a platform: all that leave from it, and the model’s train comes at that time', () => {
    const now = sg(28, 8, 1), all = nextAt(r, t(), 1, now), side = { no: '1', marks: [], kind: 'metro' as const, to: ['End'], ways: ['a', 'c'] };
    expect(times(ofPlatform(all, side)!)).toEqual(['08:02', '08:06', '08:12']);
    expect(due(r, 1, side, undefined, now, all)).toEqual(ofPlatform(all, side)!.times);
    expect(due(r, 1, { ...side, ways: ['b'] }, undefined, noon.getTime(), all)).toBeNull(); // only how often
    expect([say(ofPlatform(all, { ways: ['b'] })!), say({ ...all[0]!, times: [], every: undefined })]).toEqual([{ first: 'Every 4 min', then: '' }, { first: 'Not now', then: '' }]);
    expect(credits(t(), all)).toEqual([{ name: 'Us', terms: 'https://example.org' }]);
  });
  it('finds the train that is there first for a ride, from the platform on', () => {
    const spot = (i: number) => ({ lon: r.stations[i]![1] / 1e5 + 0.001, lat: r.stations[i]![2] / 1e5 }), ride = (stops: number[], now: number, file = t()) => trainFor(r, file, stops.map(spot), now);
    expect(ride([0, 1, 2, 3], sg(28, 8, 1))).toMatchObject({ leaves: sg(28, 8, 10), ride: 360, by: 'by timetable' });
    expect(ride([0, 1], sg(28, 8, 1))).toMatchObject({ leaves: sg(28, 8, 4), ride: 120 }); // the one to Side does it too
    expect(ride([2, 1, 0], sg(28, 8, 1))).toMatchObject({ leaves: null, wait: 120, ride: 240 });
    expect([ride([0, 1, 2], sg(28, 3)), ride([0, 1, 2], sg(1 + 31, 8)), ride([0, 1, 2], Date.UTC(2027, 0, 9)), ride([7, 8], sg(28, 8))]).toEqual([null, null, undefined, undefined]);
  });
  it('gives the clock at the station', () => {
    const here = new Date(sg(28, 8, 2) + 8 * 3600_000 + new Date(sg(28, 8, 2)).getTimezoneOffset() * 60_000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    expect(say(nextAt(r, t(), 1, sg(28, 8, 1)).find((n) => n.to === 3)!).first).toBe(here);
  });
});
