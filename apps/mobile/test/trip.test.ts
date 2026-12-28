import { describe, expect, it } from 'vitest';
import type { LonLat } from '@zia/shared';
import ways from './ways.json';
import { Trip, type Fix } from '../src/roads/trip.ts';
import { left, locate, metres, minutes, parseWay, part, point, question, spoken, type Mode, sayable } from '../src/roads/way.ts';

const answer = (m: Exclude<Mode, 'bus'>) => JSON.stringify(ways[m]); // real ones, in Toa Payoh and down to Marina Bay
const walk = parseWay(answer('walk'), 'walk')!;
const drive = parseWay(answer('drive'), 'drive')!;

describe('a way', () => {
  it('joins the many short turns of footpaths into the ones that matter', () => {
    expect(walk.steps.map((s) => s.turn)).toEqual(['ahead', 'right', 'left', 'right', 'slightLeft', 'right', 'stairs', 'left', 'sharpLeft', 'end']);
    expect(ways.walk.trip.legs[0]!.maneuvers.length).toBe(18);
    expect(walk.steps.reduce((n, s) => n + s.seconds, 0)).toBeCloseTo(walk.seconds);
    expect([metres(walk.metres), minutes(walk.seconds)]).toEqual(['1.4 km', '17 min']);
  });
  it('keeps every instruction by car', () => {
    expect(drive.steps.slice(0, 2).map((s) => s.text)).toEqual(['Drive south on Lorong 6 Toa Payoh', 'Turn left onto Lorong 2 Toa Payoh']);
  });
  it('knows where on it someone is, and what is left', () => {
    const at = locate(walk, point(walk, 500), 480, 35);
    expect(at.along).toBeCloseTo(500, 0);
    expect(at.off).toBeLessThan(1);
    expect(left(walk, 0)).toBeCloseTo(walk.seconds);
    expect(left(walk, walk.metres)).toBe(0);
    const p = part(walk, 100, 500);
    expect([p[0], p.at(-1)]).toEqual([point(walk, 100), point(walk, 500)]);
  });
  it('is none when the route finder has no answer', () => expect(parseWay('{"error_code":442,"error":"No path could be found for input"}', 'walk')).toBeNull());
  it('asks with the two ends only', () => expect(Object.keys(JSON.parse(question('walk', walk.points[0]!, walk.points[1]!)))).toEqual(['locations', 'costing', 'units', 'language']));
  it('says distances the way people do', () => {
    expect([metres(4), metres(123), metres(1250), metres(12_400)]).toEqual(['10 m', '120 m', '1.3 km', '12 km']);
    expect([spoken(83), spoken(420), spoken(2000)]).toEqual(['80 metres', '400 metres', '2 kilometres']);
    expect(minutes(4000)).toBe('1 h 7 min');
  });
});

const tick = () => new Promise((r) => setTimeout(r, 0));
function setup() {
  const w = { now: 0, said: [] as string[], awake: false, watching: 0, asked: [] as [Mode, LonLat, LonLat, number | undefined][], tell: (_: Fix) => {}, refuse: false, none: false };
  const trip = new Trip({
    rides: async () => ({ ways: [] }), later: () => () => {},
    route: async (m, from, to, turn) => { w.asked.push([m, from, to, turn]); return w.none ? null : m === 'walk' ? walk : drive; },
    watch: async (on) => { if (w.refuse) throw new Error('no'); w.watching++; w.tell = on; return () => void w.watching--; },
    say: (t) => void w.said.push(t), awake: (on) => { w.awake = on; }, now: () => w.now,
  });
  const go = (p: LonLat, more: Partial<Fix> = {}) => { w.now += 5_000; w.tell({ ...p, acc: 5, speed: 1.3, ...more }); };
  return { w, trip, go };
}
const start = { ...walk.points[0]!, acc: 5, speed: 0 };
const lena = { ...walk.points.at(-1)!, name: 'Lena', person: 'lena' };

describe('on the way', () => {
  it('offers both ways, says each turn once, and knows when it is there', async () => {
    const { w, trip, go } = setup();
    await trip.open(lena, start); await tick();
    expect(Object.keys(trip.get().ways)).toEqual(['walk', 'drive', 'bus']);
    trip.start();
    expect(w.awake).toBe(true);
    for (let m = 0; m <= walk.metres; m += 6) go(point(walk, m));
    expect(w.said).toEqual(['Start walking', 'Turn right', 'Turn left', 'Turn right', 'Keep left', 'Turn right', 'Take the stairs', 'Turn left', 'Turn sharp left', 'Your destination is on the left', 'You’re with Lena']);
    expect(trip.get()).toMatchObject({ going: false, there: expect.objectContaining({ metres: expect.closeTo(walk.metres, -2) }) });
    expect([w.awake, w.watching, w.asked.length]).toEqual([false, 0, 2]); // and nothing goes on after it
  });
  it('searches again when the first position was an old one, with no way from there', async () => {
    const { w, trip, go } = setup();
    w.none = true;
    await trip.open(lena, { lon: 114.16, lat: 22.28, acc: 5, speed: 0 }); await tick();
    go({ lon: 114.16, lat: 22.28 }); await tick();
    expect([w.asked.length, trip.get().finding, trip.get().error]).toEqual([2, false, 'No way was found from here.']);
    w.none = false;
    go(start); await tick();
    expect(trip.get()).toMatchObject({ finding: false, error: null, mode: 'walk', ways: { walk } });
  });
  it('finds a new way after leaving the old one, not for one bad position', async () => {
    const { w, trip, go } = setup();
    await trip.open(lena, start); await tick();
    trip.start();
    const off = { lon: start.lon - 0.002, lat: start.lat };
    go(off); go(start); go(off); go(off, { acc: 400 }); await tick();
    expect(w.asked).toHaveLength(2);
    go(off); go(off); await tick();
    expect(w.asked).toHaveLength(3);
    expect(w.asked[2]!.slice(0, 2)).toEqual(['walk', expect.objectContaining(off)]);
    expect(w.said).toContain('Finding a new way');
  });
  it('stays with the old way when there is no new one', async () => {
    const { w, trip, go } = setup();
    await trip.open(lena, start); await tick();
    trip.start(); w.none = true;
    for (let i = 0; i < 4; i++) go({ lon: start.lon - 0.002, lat: start.lat });
    await tick();
    expect(trip.way).toBe(walk);
    expect(trip.get()).toMatchObject({ going: true, finding: false, error: null });
  });
  it('asks before following someone who moves, and after a yes no more', async () => {
    const { w, trip } = setup();
    await trip.open(lena, start); await tick();
    trip.start();
    const to = { lon: lena.lon + 0.003, lat: lena.lat };
    trip.follow(to);
    expect(metres(trip.get().moved!.metres)).toBe('330 m');
    trip.answer(false); trip.follow(to);
    expect([trip.get().moved, w.asked.length]).toEqual([null, 2]);
    trip.follow({ lon: to.lon + 0.003, lat: to.lat });
    expect(trip.get().moved).toBeNull(); // 330 m more is no news after a no
    trip.follow({ lon: to.lon + 0.005, lat: to.lat });
    trip.answer(true); await tick();
    expect(w.asked.at(-1)![2]).toMatchObject({ lon: to.lon + 0.005 });
    w.now += 10_000;
    trip.follow({ lon: to.lon + 0.007, lat: to.lat }); await tick();
    expect([trip.get().moved, w.asked.at(-1)![2].lon]).toEqual([null, to.lon + 0.007]);
  });
  it('is silent when asked, and forgets everything when closed', async () => {
    const { w, trip, go } = setup();
    await trip.open(lena, start); await tick();
    trip.sound(false); trip.start();
    for (let m = 0; m < 300; m += 6) go(point(walk, m));
    expect(w.said.filter(Boolean)).toEqual([]);
    trip.close();
    expect(trip.get()).toMatchObject({ goal: null, here: null, ways: {}, going: false });
    expect([w.watching, w.awake]).toEqual([0, false]);
  });
  it('says so when the phone does not tell where it is', async () => {
    const { w, trip } = setup();
    w.refuse = true;
    await trip.open(lena, null);
    expect(trip.get().error).toMatch('needs your location');
  });
});
it('leaves out of what is said what an English voice cannot read', () => {
  expect(sayable('In 50 metres: Turn left onto 忠孝東路 Zhongxiao East Road.')).toBe('In 50 metres: Turn left onto Zhongxiao East Road.');
  expect(sayable('Turn left onto 忠孝東路.')).toBe('Turn left.');
  expect(sayable('Turn left onto 忠孝東路')).toBe('Turn left');
  expect(sayable('Turn left on Jalan Ampang')).toBe('Turn left on Jalan Ampang');
});
