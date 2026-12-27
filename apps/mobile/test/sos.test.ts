import { beforeEach, describe, expect, it } from 'vitest';
import type { Fix, Sos, SosAct } from '@zia/shared';
import { countries } from '../src/maps/countries.ts';
import { numbers, quick, where } from '../src/sos/numbers.ts';
import { alarms, answered, Hold, message, Own, practices, relatives, ringing, texting, type Mine, type OwnDeps } from '../src/sos/sos.ts';

let t: number;
let timers: { at: number; f: () => void }[];
let disk: Mine | null;
let posts: SosAct[];
let said: SosAct[];
let refuse: { status: number; code?: string } | null; // what our server or the net answers
let held: (() => void)[] | null; // answers that are still on their way
let service: boolean;
let buzzes: number;
let told: (pass: string) => { pausedUntil: null; sos?: true } | null;
let sent: string[];
let n: number;
let d: OwnDeps;
let o: Own;
const fix: Fix = { lon: 103.8, lat: 1.3, acc: 10, moving: false, battery: 50 };
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
async function pass(ms: number) {
  const end = t + ms;
  for (;;) {
    const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    t = next.at; timers = timers.filter((x) => x !== next); next.f(); await settle();
  }
  t = end;
}
const sos = (id: string, s: Partial<Sos> = {}): Sos => ({ id, practice: false, at: t, ended: null, by: null, answers: {}, ...s });
const kinds = () => posts.map((p) => `${p.do} ${p.id}`);

beforeEach(async () => {
  t = 1_000_000; timers = []; disk = null; posts = []; said = []; refuse = null; held = null; service = false; buzzes = 0; sent = []; n = 0;
  told = () => ({ pausedUntil: null, sos: true });
  d = {
    load: async () => disk, save: async (m) => { disk = m; }, newId: () => `id${++n}`, place: async () => fix,
    post: async (a) => { posts.push(a); if (held) await new Promise<void>((r) => held!.push(r)); if (refuse) throw refuse; },
    say: (a) => void said.push(a), spaces: async () => ['s1', 's2'], newPass: async (s) => ({ pass: `pass-${s}`, until: t + 1e9 }),
    send: async (p) => { sent.push(p); return told(p); },
    begin: async () => { service = true; }, end: async () => { service = false; }, buzz: () => { buzzes++; },
    now: () => t, later: (ms, f) => { const x = { at: t + ms, f }; timers.push(x); return () => { timers = timers.filter((y) => y !== x); }; },
  };
  o = new Own(d);
  await o.open('me');
});

describe('my own SOS', () => {
  it('goes out by two ways with the same id, and the phone goes on saying where it is', async () => {
    await o.start(); await settle();
    expect(posts).toEqual([{ do: 'start', id: 'id1', practice: false, place: fix }]);
    expect(said).toEqual(posts);
    expect(o.get().mine).toMatchObject({ id: 'id1', sent: true });
    expect([service, buzzes, disk!.passes.length]).toEqual([true, 1, 2]);
    await o.start(); // a second press does not start another
    expect(posts).toHaveLength(1);
  });
  it('is tried again and again without internet, and buzzes once it gets through', async () => {
    refuse = { status: 0, code: 'offline' };
    await o.start();
    expect(o.get()).toMatchObject({ trouble: 'offline', mine: { sent: false } });
    await pass(60_000);
    expect(posts.length).toBeGreaterThan(7);
    expect(new Set(kinds())).toEqual(new Set(['start id1']));
    refuse = null;
    await pass(15_000);
    expect(o.get()).toMatchObject({ trouble: null, mine: { sent: true } });
    expect(buzzes).toBe(1);
    const count = posts.length;
    await pass(120_000);
    expect(posts).toHaveLength(count);
  });
  it('counts as sent when the family’s room says so, whatever the other way does', async () => {
    refuse = { status: 503, code: 'sos_failed' };
    await o.start();
    expect(o.get().trouble).toBe('server');
    await o.heard([sos('id1')]);
    expect(o.get()).toMatchObject({ trouble: null, mine: { sent: true } });
    await pass(60_000);
    expect(posts).toHaveLength(1);
  });
  it('goes on after Zia was closed and opened again', async () => {
    refuse = { status: 0 };
    await o.start();
    refuse = null; timers = [];
    const again = new Own(d);
    await again.open('me'); await settle();
    expect(again.get().mine).toMatchObject({ id: 'id1', sent: true });
    const other = new Own(d);
    await other.open('someone else');
    expect(other.get().mine).toBeNull(); // not theirs
    expect(disk).toBeNull();
  });
  it('is sent even when the phone cannot write it down', async () => {
    d.save = async () => { throw new Error('full'); };
    await o.start(); await settle();
    expect(o.get().mine).toMatchObject({ sent: true });
  });
  it('never lets the end overtake the start', async () => {
    held = [];
    const going = o.start(); await settle();
    const ending = o.end(); await settle();
    expect(kinds()).toEqual(['start id1']);
    held.shift()!(); await settle(); held.shift()!();
    await going; await ending;
    expect(kinds()).toEqual(['start id1', 'end id1']);
    expect([o.get().mine, disk, service]).toEqual([null, null, false]);
  });
  it('keeps telling the family that it is over until they know', async () => {
    await o.start(); await settle();
    refuse = { status: 0 };
    await o.end();
    expect(o.get()).toMatchObject({ mine: { ending: true }, trouble: 'offline' });
    expect(service).toBe(false);
    refuse = null;
    await pass(2_000);
    expect(o.get().mine).toBeNull();
  });
  it('stopped before it got through: ends it if it arrived after all', async () => {
    refuse = { status: 0 };
    await o.start();
    refuse = { status: 404, code: 'sos_over' };
    await o.end();
    expect(o.get().mine).toBeNull();
    refuse = null;
    await o.heard([sos('id1')]); // old news just after the end
    expect(kinds().at(-1)).toBe('end id1');
    const count = posts.length;
    t += 20_000;
    await o.heard([sos('id1')]); await settle();
    expect(posts.length).toBe(count + 1);
    expect(o.get().mine).toBeNull();
  });
  it('hears that a guardian ended it, or takes over the one from another phone of theirs', async () => {
    await o.start(); await settle();
    await o.heard([sos('id1', { ended: t + 5, by: 'dad' }), sos('id1', { ended: t + 5, by: 'dad' })]);
    expect(o.get()).toMatchObject({ mine: null, over: { by: 'dad', at: t + 5 } });
    o.dismiss();
    await o.heard([sos('tablet')]); await settle();
    expect(o.get().mine).toMatchObject({ id: 'tablet', sent: true });
    expect(service).toBe(true);
    await o.end();
    expect(kinds().at(-1)).toBe('end tablet');
  });
  it('is not an SOS when it is a practice, and says so when there is no family', async () => {
    await o.heard([sos('p', { practice: true })]);
    expect(o.get().mine).toBeNull();
    refuse = { status: 409, code: 'no_family' };
    await o.start();
    expect(o.get().trouble).toBe('alone');
    await pass(60_000);
    expect(posts).toHaveLength(1);
    await o.end();
    expect(o.get().mine).toBeNull();
  });
  it('sends places from behind other apps with its passes, and stops when every family says it is over', async () => {
    await o.start(); await settle();
    await o.moved(fix);
    expect(sent).toEqual(['pass-s1', 'pass-s2']);
    told = (p) => (p === 'pass-s1' ? { pausedUntil: null } : { pausedUntil: null, sos: true });
    await o.moved(fix);
    expect(o.get().mine).not.toBeNull(); // on in one of them
    told = () => ({ pausedUntil: null });
    await o.moved(fix);
    expect([o.get().mine, service]).toEqual([null, false]);
    await o.moved(fix); // started by the phone without anything to do
    expect(service).toBe(false);
  });
  it('tries again with each place when no clock runs', async () => {
    refuse = { status: 0 };
    await o.start(); timers = [];
    refuse = null;
    await o.moved(fix); await settle();
    expect(o.get().mine).toMatchObject({ sent: true });
    expect(sent).toEqual(['pass-s1', 'pass-s2']);
  });
});

describe('the family', () => {
  const p = (id: string, s?: Sos) => ({ id, sos: s });
  it('sees the one that is on first, each once, and not those put away', () => {
    const [on, over] = [sos('a', { at: 5 }), sos('b', { at: 9, ended: 10, by: 'x' })];
    const people = { s1: [p('me', sos('mine')), p('lena', over), p('kid', on)], s2: [p('kid', on), p('dad', sos('c', { practice: true }))] };
    expect(alarms(people, 'me').map((a) => [a.sos.id, a.space])).toEqual([['a', 's1'], ['b', 's1']]);
    expect(alarms(people, 'me', ['a', 'b']).map((a) => a.sos.id)).toEqual(['a']); // one that is on cannot be put away
  });
  it('shows the best that is known of each person over all families', () => {
    const at = 1, mine1 = sos('x', { answers: { dad: { state: 'sent', at }, gran: { state: 'coming', at } } }), mine2 = sos('x', { answers: { dad: { state: 'seen', at } } });
    const got = answered({ s1: [p('me', mine1), p('dad'), p('gran'), p('kid')], s2: [p('me', mine2), p('dad')] }, 'me', 'x');
    expect(got.map((g) => [g.person.id, g.state])).toEqual([['gran', 'coming'], ['dad', 'seen'], ['kid', 'none']]);
  });
  it('writes a message with the place, or without', () => {
    expect(message({ lon: 103.848, lat: 1.3345 }, '10:23')).toBe('I need help. I am here: 1.33450, 103.84800 (10:23)\nhttps://maps.google.com/?q=1.33450,103.84800');
    expect(message(null, '10:23')).toBe('I need help. (10:23)');
  });
});

describe('emergency numbers', () => {
  it('knows Singapore, and shows one number once', () => {
    expect(numbers('SG').map((l) => [l.what, l.number])).toEqual([['Ambulance and fire', '995'], ['Police', '999'], ['Text the police', '70999']]);
    expect(numbers('MY')).toEqual([{ what: 'Ambulance, fire and police', number: '999' }]);
    expect(quick('SG').map((l) => `${l.what} ${l.number}`)).toEqual(['Ambulance 995', 'Police 999']);
    expect(quick('US-NY')).toEqual([{ what: 'Emergency', number: '911' }]);
    expect(quick('LK')).toEqual([{ what: 'Police', number: '119' }]);
    expect(quick('ZW')).toEqual([]); // not checked, so not shown
  });
  it('follows the home country, and the country they are in while away', () => {
    expect(where('SG', null)).toEqual({ code: 'SG', name: 'Singapore', abroad: false });
    expect(where('SG', 'MY')).toEqual({ code: 'MY', name: 'Malaysia', abroad: true });
    expect(where('US-NY', 'US-CA')).toMatchObject({ name: 'United States', abroad: false });
    expect(where(null, null)).toBeNull();
  });
  it('has only whole numbers for countries Zia has a map of', () => {
    for (const c of countries) for (const l of numbers(c.code)) expect(l.number).toMatch(/^\d{2,5}$/);
    expect(new Set(countries.filter((c) => numbers(c.code).length).map((c) => c.code.slice(0, 2))).size).toBe(91);
  });
});

describe('holding the button', () => {
  it('takes a second of held pictures', () => {
    const h = new Hold(0);
    let at = 0;
    while (h.step(at) < 1) at += 16;
    expect(at).toBeGreaterThanOrEqual(1_000);
    expect(at).toBeLessThan(1_040);
  });
  it('does not take a phone that stood still for holding', () => {
    const h = new Hold(5_000);
    h.step(100);
    expect(h.step(4_100)).toBeLessThan(0.2);
    expect(h.enough(5_300)).toBe(false); // the finger had left after 0.3 s
  });
  it('knows a whole second even when the phone was too busy to draw it', () => {
    const h = new Hold(5_000);
    h.step(100);
    expect(h.enough(6_050)).toBe(true);
  });
});

describe('before it is needed', () => {
  const p = (id: string, more = {}) => ({ id, alarm: null, alarmsOff: false, ...more });
  it('says how each phone would ring', () => {
    const tone = (alarm: 'loud' | 'sound' | 'off' | null, alarmsOff = false) => ringing({ alarm, alarmsOff }).tone;
    expect([tone('loud'), tone('sound'), tone('off'), tone(null), tone('loud', true)]).toEqual(['good', 'half', 'bad', 'bad', 'none']);
  });
  it('lists everyone once, over all families, without yourself', () => {
    expect(relatives({ a: [p('me'), p('mum')], b: [p('mum'), p('me'), p('gran')] }, 'me').map((x) => x.id)).toEqual(['mum', 'gran']);
  });
  it('shows a practice until it is answered, never as an alarm', () => {
    const s = sos('x', { practice: true });
    const lena = p('lena', { sos: s });
    expect(practices({ a: [p('me'), lena] }, 'me')).toHaveLength(1);
    expect(alarms({ a: [p('me'), lena] }, 'me')).toEqual([]);
    expect(practices({ a: [p('me'), lena] }, 'lena')).toEqual([]);
    expect(practices({ a: [p('me', { alarmsOff: true }), lena] }, 'me')).toEqual([]);
    expect(practices({ a: [p('me'), p('lena', { sos: { ...s, answers: { me: { state: 'seen', at: 1 } } } })] }, 'me')).toEqual([]);
  });
  it('writes to the whole family at once, or to nobody yet', () => {
    expect(texting(false, ['+6591234567', '+6598765432'], 'Help me')).toBe('sms:+6591234567;+6598765432?body=Help%20me');
    expect(texting(true, ['+6591234567'], 'a')).toBe('sms:/open?addresses=+6591234567&body=a');
    expect([texting(false, [], 'a'), texting(true, [], 'a')]).toEqual(['sms:?body=a', 'sms:&body=a']);
  });
});
