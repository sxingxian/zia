import { beforeEach, describe, expect, it } from 'vitest';
import type { Live, Member, Space } from '@zia/shared';
import { Family, type Deps, type Here } from '../src/family/family.ts';
import { ago, bearing, far, list, status } from '../src/family/say.ts';
import { group, labels } from '../src/map/labels.ts';
import { avatarCell, avatarOf, avatars } from '../src/family/avatars.ts';

let t: number;
let timers: { at: number; f: () => void }[];
let calls: string[];
let lines: { path: string; sent: string[]; closed: boolean; on: Parameters<Deps['socket']>[1] }[];
let onHere: ((h: Here) => void) | null;
let granted: boolean;
let members: Member[];
let spaces: Space[];
let down: boolean;
let f: Family;

const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
async function pass(ms: number) {
  const end = t + ms;
  for (;;) {
    const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    t = next.at;
    timers = timers.filter((x) => x !== next);
    next.f();
    await settle();
  }
  t = end;
}
const member = (id: string, m: Partial<Member> = {}): Member => ({ id, displayName: id, avatar: null, role: 'adult', sharing: true, pausedUntil: null, pauseLocked: false, shareRides: false, number: null, alarm: null, alarmsOff: false, ...m });
const live = (id: string, l: Partial<Live> = {}): Live => ({ id, sharing: true, pausedUntil: null, place: null, ...l });
const say = async (m: unknown, line = lines.at(-1)!) => { line.on.message(JSON.stringify(m)); await settle(); };
const at = (lat: number, more: Partial<Here> = {}): Here => ({ lon: 103.8, lat, acc: 10, speed: null, ...more });
const places = (line = lines.at(-1)!) => line.sent.filter((s) => s !== 'ping').map((s) => JSON.parse(s));
async function begin() { await f.start('mum'); await settle(); lines.at(-1)!.on.open(); await settle(); }

beforeEach(() => {
  t = 1_000_000; timers = []; calls = []; lines = []; onHere = null; granted = true; down = false;
  members = [member('mum'), member('kid')];
  spaces = [{ id: 's1', name: 'Tans', role: 'owner', members: 2, home: null, ends: null, place: null, plus: false, full: true, keep: null, offer: null }];
  f = new Family({
    api: async (path, init) => {
      if (down) throw new Error('down');
      calls.push(`${init?.method ?? (init?.body ? 'POST' : 'GET')} ${path}`);
      return (path === '/spaces' ? spaces : path.endsWith('/members') ? members.map((m) => ({ ...m })) : { ok: true }) as never;
    },
    socket: async (path, on) => { const l = { path, sent: [] as string[], closed: false, on }; lines.push(l); return { send: (x) => void l.sent.push(x), close: () => { l.closed = true; } }; },
    allowed: async () => granted,
    watch: async (on) => { onHere = on; return () => { onHere = null; }; },
    battery: async () => 62,
    now: () => t,
    later: (ms, g) => { const x = { at: t + ms, f: g }; timers.push(x); return () => { timers = timers.filter((y) => y !== x); }; },
  });
});

describe('sharing from this phone', () => {
  it('sends a ride where the place goes, and again on a new line', async () => {
    const ride = { cc: 'SG', no: '14', dir: 1, from: '00001', off: null, on: t, next: null, nextAt: null, left: 0, offAt: null, done: false };
    const rides = () => places().filter((m) => 'ride' in m).map((m) => m.ride?.no ?? null);
    await begin();
    f.ride(ride);
    expect(rides()).toEqual(['14']);
    lines.at(-1)!.on.close(4000); await pass(1_000);
    lines.at(-1)!.on.open(); await settle();
    expect(rides()).toEqual(['14']);
    await say({ all: [live('mum', { pausedUntil: t + 3_600_000 })] });
    f.ride({ ...ride, left: 1 });
    expect(rides()).toEqual(['14']); // paused: nothing goes out
    f.ride(null);
    expect(rides()).toEqual(['14', null]);
  });
  it('sends where it is during their own SOS, whatever the rules say, and stops with it', async () => {
    members = [member('mum', { sharing: false }), member('kid')];
    const sos = { id: 'x', practice: false, at: t, ended: null, by: null, answers: {} };
    await begin();
    expect(onHere).toBeNull();
    f.need(true); await settle();
    onHere!(at(1.3)); await settle();
    expect(f.get().here).not.toBeNull();
    expect(places()).toEqual([]); // only on this phone until the room has the SOS
    f.say('{"sos":1}');
    expect(places()).toEqual([{ sos: 1 }]);
    await say({ all: [live('mum', { sharing: false, sos }), live('kid')] });
    expect(places().at(-1)).toMatchObject({ lat: 1.3 });
    expect(status(f.get().people.s1![0]!, null, t)).toBe('Needs help');
    f.need(false);
    await say({ one: live('mum', { sharing: false, sos: { ...sos, ended: t, by: 'mum' } }) });
    expect(onHere).toBeNull();
  });
  it('sends where it is, but not every wobble', async () => {
    await begin();
    onHere!(at(1.3)); await settle();
    expect(places()).toEqual([{ lon: 103.8, lat: 1.3, acc: 10, moving: false, battery: 62 }]);
    await pass(11_000); onHere!(at(1.30005)); await settle(); // 5 m
    expect(places()).toHaveLength(1);
    onHere!(at(1.301)); await settle(); // 110 m
    expect(places().at(-1)).toMatchObject({ lat: 1.301, moving: true });
    await pass(3_000); onHere!(at(1.305)); await settle(); // too soon
    expect(places()).toHaveLength(2);
    await pass(60_000); onHere!(at(1.301)); await settle(); // still here
    expect(places()).toHaveLength(3);
  });

  it('stops for an event the moment it ends, and goes on for the family', async () => {
    spaces = [{ ...spaces[0]!, id: 'party', ends: t + 100_000 }];
    await begin();
    onHere!(at(1.3)); await settle();
    expect(places()).toHaveLength(1);
    await pass(100_600);
    expect(onHere).toBeNull(); // nothing is read any more
    f.stop(); spaces = [spaces[0]!, { ...spaces[0]!, id: 's1', ends: null }];
    await f.start('mum'); await settle();
    expect(f.get().spaces.map((s) => s.id)).toEqual(['s1', 'party']);
    for (const l of lines.slice(-2)) l.on.open();
    await settle();
    onHere!(at(1.4)); await settle(); await pass(20_000); onHere!(at(1.41)); await settle();
    expect(lines.slice(-2).map((l) => [l.path, places(l).length > 0])).toEqual([['/spaces/s1/live', true], ['/spaces/party/live', false]]);
  });
  it('never reads the position without a yes, during a pause, or in the background', async () => {
    members[0]!.sharing = false;
    await begin();
    expect(onHere).toBeNull();
    members[0]!.sharing = true;
    expect(await f.share('s1')).toBe(true);
    expect(calls).toContain('POST /spaces/s1/sharing');
    await settle();
    expect(onHere).not.toBeNull();

    members[0]!.pausedUntil = t + 3600e3;
    await f.pause('s1', 'mum', 1);
    expect(onHere).toBeNull();
    members[0]!.pausedUntil = null;
    await pass(3600e3 + 1000); // ends by itself
    await settle();
    expect(onHere).not.toBeNull();
    f.stop();
    expect(onHere).toBeNull();
    expect(lines.every((l) => l.closed)).toBe(true);
  });

  it('does not say yes for someone whose phone says no', async () => {
    members[0]!.sharing = false;
    await begin();
    granted = false;
    expect(await f.share('s1')).toBe(false);
    expect(calls).not.toContain('POST /spaces/s1/sharing');
  });
});

describe('seeing the family', () => {
  it('follows what the room says, and learns of newcomers', async () => {
    await begin();
    const place = { lon: 1, lat: 2, acc: 5, moving: true, battery: null, at: t };
    await say({ all: [live('mum'), live('kid', { place })] });
    expect(f.get().people.s1!.find((p) => p.id === 'kid')!.place).toEqual(place);
    await say({ one: live('kid', { pausedUntil: t + 1000 }) });
    expect(f.get().people.s1!.find((p) => p.id === 'kid')).toMatchObject({ pausedUntil: t + 1000, place: null });
    members.push(member('gran'));
    await say({ all: [live('mum'), live('kid'), live('gran', { place })] });
    expect(f.get().people.s1!.find((p) => p.id === 'gran')!.place).toEqual(place);
  });

  it('connects again: later and later when the net is gone, at once when asked to', async () => {
    await begin();
    lines[0]!.on.close(1006);
    await pass(900); expect(lines).toHaveLength(1);
    await pass(200); expect(lines).toHaveLength(2);
    lines[1]!.on.close(1006);
    await pass(1_900); expect(lines).toHaveLength(2);
    await pass(200); expect(lines).toHaveLength(3);
    lines[2]!.on.open(); lines[2]!.on.close(4000);
    await pass(600); expect(lines).toHaveLength(4);
  });

  it('notices a line that died quietly', async () => {
    await begin();
    await pass(45_000);
    expect(lines[0]!.sent).toEqual(['ping']);
    lines[0]!.on.message('pong');
    await pass(130_000);
    expect(lines[0]!.closed).toBe(true);
    expect(lines.length).toBeGreaterThan(1);
  });

  it('drops a family it was removed from, and forgets all on signing out', async () => {
    await begin();
    spaces = [];
    lines[0]!.on.close(4001); await settle();
    expect(f.get().spaces).toEqual([]);
    expect(lines).toHaveLength(1);
    f.stop(true);
    expect(f.get()).toMatchObject({ me: null, people: {}, here: null });
  });

  it('tries again when the first look failed', async () => {
    down = true;
    await f.start('mum');
    expect(f.get()).toMatchObject({ ready: false, error: true });
    down = false;
    await pass(16_000); await settle();
    expect(f.get().ready).toBe(true);
  });
});

describe('words', () => {
  const home = { lon: 103.8, lat: 1.3 };
  const p = (m: Partial<Member>, place: object | null) => ({ ...member('x', m), place: place && { lon: 103.8, lat: 1.3, acc: 10, moving: false, battery: null, at: t, ...place } });
  it('says what matters most', () => {
    expect(status(p({ sharing: false }, null), home, t)).toBe('Not sharing');
    expect(status(p({ pausedUntil: t + 1000 }, {}), home, t)).toMatch(/^Paused to /);
    expect(status(p({ pausedUntil: t - 1 }, {}), home, t)).toBe('At home');
    expect(status(p({}, null), home, t)).toBe('No place yet');
    expect(status(p({}, { lat: 1.4, moving: true }), home, t)).toBe('Moving');
    expect(status(p({}, { at: t - 40 * 60_000 }), home, t)).toBe('At home'); // a phone that lies still reports every half hour
    expect(status(p({}, { at: t - 50 * 60_000 }), home, t)).toBe('50 min ago');
    expect(status(p({}, { lat: 1.4, moving: true, at: t - 20 * 60_000 }), home, t)).toBe('20 min ago');
    expect(status(p({}, {}), home, t, 'Malaysia')).toBe('Malaysia');
  });
  it('writes times, distances, names and directions', () => {
    expect([ago(5_000), ago(61_000), ago(3 * 3600e3)]).toEqual(['Now', '1 min ago', '3 h ago']);
    expect(far(home, { lon: 103.8, lat: 1.3058 })).toBe('640 m');
    expect(far(home, { lon: 103.8, lat: 1.5 })).toBe('22 km');
    expect([list(['A']), list(['A', 'B', 'C'])]).toEqual(['A', 'A, B and C']);
    expect(Math.round(bearing(home, { lon: 103.9, lat: 1.3 }))).toBe(90);
    expect(Math.round(bearing({ lon: 179, lat: 0 }, { lon: -179, lat: 0 }))).toBe(90);
  });
});

describe('on the map', () => {
  it('puts people in the same spot side by side, always in the same order', () => {
    const a = { id: 'a', x: 100, y: 100 }, b = { id: 'b', x: 110, y: 100 }, c = { id: 'c', x: 300, y: 100 };
    expect(group([c, b, a], 40).map((g) => g.map((s) => s.id))).toEqual([['a', 'b'], ['c']]);
  });
  it('places names where they fit', () => {
    const area = { width: 390, top: 120, bottom: 600 };
    const w = (key: string, x: number, y = 300) => ({ key, x, y, half: 30, width: 80 });
    expect(labels([w('a', 100)], area)[0]!.left).toBe(134);
    expect(labels([w('a', 350)], area)[0]!.left).toBe(236); // no room on the right
    expect(labels([w('a', 100), w('b', 180)], area).map((l) => [l.key, l.left])).toEqual([['b', 214]]); // and none left of a at the edge
    const close = [{ x: 80, y: 300, half: 15 }, { x: 165, y: 300, half: 15 }]; // a picture on either side
    expect(labels([w('b', 120)], area, close)).toEqual([]);
    expect(labels([{ ...w('b', 120), must: true }], area, close)).toHaveLength(1); // a bus has its number all the same
    const two = labels([{ ...w('b', 236), half: 19, width: 50, must: true }, { ...w('c', 290), half: 19, width: 50, must: true }], { ...area, tools: 400 });
    expect(two.map((l) => [l.key, l.top])).toEqual([['b', 278], ['c', 278 + 45]]); // no room on either side: below it
    expect(labels([w('a', 230)], area, [], new Map([['a', 1]]))[0]).toMatchObject({ left: 116, side: 1 }); // stays on its side while it fits
    expect(labels([w('a', 100)], area, [], new Map([['a', 1]]))[0]!.side).toBe(0);
    expect(labels([w('a', 100, 60)], area)).toEqual([]); // under the bar
    expect(labels([w('a', -5)], area)).toEqual([]); // the picture has left the screen
    const post = { ...w('s', 350), half: 15, loose: true }; // a station: whole where it can be, else cut like its sign
    expect(labels([post], area)[0]).toMatchObject({ side: 1 });
    expect(labels([{ ...post, x: 398, width: 390 }], area)).toHaveLength(1);
    expect(labels([{ ...post, y: 60 }], area)).toEqual([]);
    expect(labels([w('a', 230, 560)], { ...area, tools: 200 })[0]!.left).toBeLessThan(230); // the buttons are on the right
  });
  it('gives everyone a picture that exists', () => {
    expect(avatars).toHaveLength(60);
    expect(new Set(avatars.map((a) => a.id)).size).toBe(60);
    for (const a of avatars) expect(a.id).toMatch(/^(pal|hobby):[a-z0-9-]{1,32}$/);
    expect(avatarOf({ id: 'x', avatar: 'hobby:kopi' })).toBe('hobby:kopi');
    expect(avatarOf({ id: 'x', avatar: null })).toBe(avatarOf({ id: 'x', avatar: 'pal:gone' }));
    expect(avatarCell('hobby:flower')).toEqual([0, 3]);
  });
});
