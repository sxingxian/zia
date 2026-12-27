import { describe, expect, it } from 'vitest';
import { decodeLine, type LonLat, type TripSaid } from '@zia/shared';
import { around, away, drawn, inside, open, RADIUS } from '../src/trips/hide';
import { Share, type Deps, type Plan } from '../src/trips/share';

const HOME = { lon: 103.8478, lat: 1.2874 };
const off = (east: number, north = 0): LonLat => ({ lon: HOME.lon + east / 111_290, lat: HOME.lat + north / 110_574 });

describe('what a link leaves out', () => {
  it('hides a circle around home that is not centred on it, and always the same one', () => {
    const c = around(HOME, 'family-1');
    expect(around(HOME, 'family-1')).toEqual(c);
    expect(around(HOME, 'family-2')).not.toEqual(c);
    const far = Array.from({ length: 300 }, (_, i) => away(around(HOME, `f${i}`), HOME));
    expect(Math.max(...far)).toBeLessThanOrEqual(121);
    expect(far.filter((d) => d > 40).length).toBeGreaterThan(200); // seldom close to it
    for (const [x, y] of [[0, 0], [170, 0], [0, -170], [-120, 120]]) expect(inside(off(x!, y), [c])).toBe(true);
    expect(inside(off(RADIUS + 130), [c])).toBe(false);
  });
  it('cuts the way before home, and the start when it begins there', () => {
    const c = around(HOME, 'x'), way = Array.from({ length: 41 }, (_, i) => off(2_000 - i * 50));
    const shown = open(way, [c]);
    expect(shown[0]).toEqual(way[0]);
    expect(shown.every((p) => !inside(p, [c]))).toBe(true);
    expect(shown.length).toBeLessThan(41);
    expect(open([...way].reverse(), [c]).at(-1)).toEqual(way[0]);
    expect(open([off(0), off(20)], [c])).toEqual([]);
  });
  it('writes a very long way with fewer bends, and keeps its ends', () => {
    const way = Array.from({ length: 9_000 }, (_, i) => off(i * 20, Math.sin(i / 3) * 40)), text = drawn(way), back = decodeLine(text);
    expect(text.length).toBeLessThan(6_000);
    expect(away(back[0]!, way[0]!)).toBeLessThan(2);
    expect(away(back.at(-1)!, way.at(-1)!)).toBeLessThan(2);
    expect(drawn([off(0)])).toBe('');
  });
});

const link = { token: 't'.repeat(44), key: 'k'.repeat(44), until: 10_000_000 };
const plan = (more: Partial<Plan> = {}): Plan => ({ avatar: 'pal:bunny', home: true, goal: HOME, hide: [around(HOME, 'x')], routed: false, ...more });
function phone(kept: string | null = null) {
  const p = { disk: kept, now: 1_000_000, said: [] as TripSaid[], ended: 0, fails: 0, status: 0, service: false, allowed: true, timers: [] as { at: number; f: () => void }[] };
  const bad = () => { if (p.fails > 0) { p.fails--; throw Object.assign(new Error('no'), { status: p.status }); } };
  const d: Deps = {
    load: async () => (p.disk ? JSON.parse(p.disk) : null), save: async (k) => { p.disk = k && JSON.stringify(k); },
    start: async () => { bad(); return { ...link }; },
    say: async (_, said) => { bad(); p.said.push(said); return { watching: 2, until: link.until }; },
    end: async () => { bad(); p.ended++; },
    allowed: async () => p.allowed, begin: async () => { p.service = true; }, stop: async () => { p.service = false; },
    country: () => 'SG', now: () => p.now, later: (ms, f) => { const t = { at: p.now + ms, f }; p.timers.push(t); return () => { p.timers = p.timers.filter((x) => x !== t); }; },
  };
  const s = new Share(d), rest = () => new Promise((r) => setTimeout(r));
  return Object.assign(p, { d, s, rest, wait: async (ms: number) => { p.now += ms; for (const t of p.timers.splice(0)) if (t.at <= p.now) t.f(); else p.timers.push(t); await rest(); } });
}
const fix = (east: number, north = 0) => ({ ...off(east, north), acc: 8 });

describe('sharing a trip', () => {
  it('tells where this phone is now and then, and stays quiet near home', async () => {
    const p = phone();
    expect(await p.s.start('me', plan(), null)).toBe(`https://ziaapp.midnightpoetry.studio/trip/#${link.token}`);
    expect(p.service).toBe(true);
    await p.s.at(fix(2_000));
    expect(p.said).toMatchObject([{ state: 'going', cc: 'SG', line: '', eta: null }]);
    expect(p.s.get().on).toMatchObject({ watching: 2, state: 'going' });
    await p.s.at(fix(1_900)); // too soon
    p.now += 11_000;
    await p.s.at(fix(1_998)); // hardly moved
    expect(p.said).toHaveLength(1);
    p.now += 50_000;
    await p.s.at(fix(1_998)); // still there: "live now" stays true
    await p.s.at({ ...fix(1_000), acc: 900 }); // nobody knows where that is
    expect(p.said).toHaveLength(2);
    p.now += 11_000;
    await p.s.at(fix(150)); await p.s.at(fix(140)); await p.s.at(fix(120));
    expect(p.said.slice(2)).toEqual([{ state: 'near', cc: 'SG', place: null, line: '', eta: null }]);
    await p.s.at(fix(20));
    expect(p.said.at(-1)).toEqual({ state: 'there', cc: 'SG', place: null, line: '', eta: null });
    expect(p.s.get().on).toBeNull(); expect(p.disk).toBeNull(); expect(p.service).toBe(false);
    for (const x of p.said) if (x.place) expect(inside(x.place, plan().hide)).toBe(false);
  });
  it('says nothing before it is away from home, or on the way past another one', async () => {
    const p = phone(), gran = off(5_000);
    await p.s.start('me', plan({ goal: off(9_000), home: false, hide: [around(HOME, 'x'), around(gran, 'y')] }), null);
    await p.s.at(fix(10)); await p.s.at(fix(90));
    expect(p.said).toEqual([]);
    await p.s.at(fix(1_000)); p.now += 11_000; await p.s.at(fix(5_010)); p.now += 11_000; await p.s.at(fix(6_000));
    expect(p.said.map((x) => x.state)).toEqual(['going', 'going']);
  });
  it('shows the way without its last part, and hides a person it goes to', async () => {
    const p = phone(), gran = off(9_000);
    await p.s.start('me', plan({ goal: gran, home: false, routed: true }), 5);
    await p.s.at(fix(2_000)); // the way is not known yet
    expect(p.said).toEqual([]);
    await p.s.at(fix(2_000), { way: Array.from({ length: 141 }, (_, i) => off(2_000 + i * 50)), eta: 99.4, hide: around(gran, 'gran') });
    expect(p.said[0]!.eta).toBe(99);
    const last = decodeLine(p.said[0]!.line).at(-1)!;
    expect(away(last, gran)).toBeGreaterThan(170); expect(away(last, gran)).toBeLessThan(480);
    p.now += 11_000;
    await p.s.at(fix(8_900), { way: [gran], eta: 5, hide: around(gran, 'gran') });
    expect(p.said.at(-1)!.state).toBe('near');
    await p.s.there();
    expect(p.said.at(-1)!.state).toBe('there');
  });
  it('gets "there" through later when there is no internet', async () => {
    const p = phone();
    await p.s.start('me', plan(), null);
    await p.s.at(fix(2_000)); p.fails = 2;
    await p.s.there();
    expect(p.s.get()).toMatchObject({ cut: true, on: { state: 'there' } });
    await p.wait(15_000); expect(p.said).toHaveLength(1);
    await p.wait(15_000); expect(p.said.at(-1)!.state).toBe('there');
    expect(p.s.get().on).toBeNull();
  });
  it('ends at once on this phone, and on the server as soon as that hears of it', async () => {
    const p = phone();
    await p.s.start('me', plan(), null); p.fails = 1;
    await p.s.end();
    expect(p.s.get()).toMatchObject({ on: null, ending: true, cut: true }); expect(p.service).toBe(false);
    await p.s.at(fix(3_000)); // a place on its way says nothing anymore
    expect(p.said).toEqual([]); expect(p.ended).toBe(1); expect(p.disk).toBeNull();
    // and after Zia was closed meanwhile
    const q = phone(); await q.s.start('me', plan(), null); q.fails = 1; await q.s.end();
    const r = phone(q.disk); await r.s.open('me'); await r.rest();
    expect(r.ended).toBe(1); expect(r.disk).toBeNull();
  });
  it('tells the server at once, however long the phone takes to stop its service', async () => {
    const p = phone(); await p.s.start('me', plan(), null);
    const waiting: (() => void)[] = [], stop = p.d.stop;
    p.d.stop = async () => { await new Promise<void>((r) => { waiting.push(r); }); await stop(); };
    const done = p.s.end(); await p.rest();
    expect(p.ended).toBe(1); expect(p.s.get()).toMatchObject({ on: null, ending: false });
    for (const go of waiting) go();
    await done;
    expect(p.service).toBe(false);
  });
  it('goes on after the phone put Zia away, but not for someone else, nor after its time', async () => {
    const p = phone(); await p.s.start('me', plan({ routed: true }), null);
    const q = phone(p.disk); await q.s.at(fix(2_000)); // only a place came in, and no way is known anymore
    expect(q.said).toHaveLength(1);
    const other = phone(p.disk); await other.s.open('you'); expect(other.disk).toBeNull();
    const late = phone(p.disk); late.now = link.until + 1; await late.s.at(fix(2_000)); expect(late.said).toEqual([]); expect(late.disk).toBeNull();
  });
  it('is over when the server says so, and does not begin without the position', async () => {
    const p = phone(); await p.s.start('me', plan(), null); p.fails = 1; p.status = 404;
    await p.s.at(fix(2_000));
    expect(p.s.get().on).toBeNull(); expect(p.service).toBe(false);
    p.allowed = false;
    await expect(p.s.start('me', plan(), null)).rejects.toThrow(/location/);
  });
});
