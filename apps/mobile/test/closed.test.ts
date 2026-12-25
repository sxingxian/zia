import { beforeEach, describe, expect, it } from 'vitest';
import { PASS_MS, type Fix, type Told } from '@zia/shared';
import { Closed, notice, type ClosedDeps, type Notice, type Saved, type Sharing } from '../src/family/closed.ts';
import type { Person } from '../src/family/family.ts';
import { clock } from '../src/family/say.ts';

let t: number;
let store: Saved | null;
let allowed: boolean;
let net: boolean;
let given: number; // passes handed out
let sent: { pass: string; fix: Fix }[];
let told: Told | null;
let shown: Notice | null;
let begins: number;
let c: Closed;

const MIN = 60_000;
const person = (id: string, p: Partial<Person> = {}): Person => ({ id, displayName: id, avatar: null, role: 'adult', sharing: true, pausedUntil: null, pauseLocked: false, shareRides: false, place: null, ...p });
const family = (me: Partial<Person> = {}, id = 'tans', name = 'The Tans'): Sharing => { const p = person('kid', me); return { id, name, me: p, people: [p, person('Mum', { role: 'owner' })] }; };
const at = (lat: number, acc = 20) => ({ lon: 103.8, lat, acc, speed: null });
const make = () => new Closed({
  load: async () => structuredClone(store), save: async (s) => { store = structuredClone(s); },
  newPass: async (space) => { if (!net) throw new Error('offline'); return { pass: `${space}-${++given}`, until: t + PASS_MS }; },
  send: async (pass, fix) => { if (!net) throw new Error('offline'); sent.push({ pass, fix }); return told; },
  allowed: async () => allowed, begin: async (n) => { shown = n; begins++; }, end: async () => { shown = null; },
  battery: async () => 50, now: () => t,
} satisfies ClosedDeps);
async function on(s = family()) { await c.answer('kid', s.id, true); await c.arrange('kid', [s]); }

beforeEach(() => { t = 1e12; store = null; allowed = net = true; given = begins = 0; sent = []; told = { pausedUntil: null }; shown = null; c = make(); });

describe('sharing while Zia is closed', () => {
  it('does nothing before a yes, or after a no', async () => {
    await c.arrange('kid', [family()]);
    expect([shown, given, c.get().asked]).toEqual([null, 0, []]);
    await c.answer('kid', 'tans', false);
    await c.arrange('kid', [family()]);
    await c.report(at(1.3));
    expect([shown, given, sent, c.get().asked]).toEqual([null, 0, [], ['tans']]);
  });

  it('says so on the phone after a yes, and only once', async () => {
    await on();
    await c.arrange('kid', [family()]);
    expect([shown!.title, begins, given]).toEqual(['Sharing with The Tans', 1, 1]);
  });

  it('shares nothing, and shows no notice, when the phone allows it only while open', async () => {
    allowed = false;
    await on();
    expect([shown, given, c.get().on, c.get().allowed]).toEqual([null, 0, ['tans'], false]);
    allowed = true;
    await c.arrange('kid', [family()]);
    expect(shown).not.toBeNull();
  });

  it('shows no notice while it has no pass, and says to try again', async () => {
    net = false;
    await c.answer('kid', 'tans', true);
    expect(await c.arrange('kid', [family()])).toBe(false);
    expect(shown).toBeNull();
    net = true;
    expect(await c.arrange('kid', [family()])).toBe(true);
    expect(shown).not.toBeNull();
  });

  it('sends when someone moved, every half hour when not, and never faster than two minutes', async () => {
    await on();
    await c.report(at(1.3));
    expect(sent).toEqual([{ pass: 'tans-1', fix: { lon: 103.8, lat: 1.3, acc: 20, moving: false, battery: 50 } }]);
    t += MIN; await c.report(at(1.31)); // too soon
    t += MIN; await c.report(at(1.3005)); // 55 m
    expect(sent).toHaveLength(1);
    await c.report(at(1.302)); // 220 m
    expect(sent.at(-1)!.fix).toMatchObject({ lat: 1.302, moving: true });
    t += 2 * MIN; await c.report(at(1.306, 900)); // a rough guess: could be the same place
    expect(sent).toHaveLength(2);
    t += 28 * MIN; await c.report(at(1.302));
    expect(sent).toHaveLength(3);
    expect(sent.at(-1)!.fix.moving).toBe(false);
  });

  it('tries again when there was no net', async () => {
    await on();
    net = false; await c.report(at(1.3));
    net = true; t += 2 * MIN; await c.report(at(1.3));
    expect(sent).toHaveLength(1);
  });

  it('sends nothing during a pause, starts again by itself, and learns of one from the server', async () => {
    const end = t + 60 * MIN;
    await on(family({ pausedUntil: end }));
    expect(shown).toEqual({ title: `Paused to ${clock(end)}`, body: 'Then sharing starts again by itself' });
    await c.report(at(1.3));
    expect(sent).toEqual([]);
    t = end + 1000; told = { pausedUntil: t + 60 * MIN };
    await c.report(at(1.3));
    expect(sent).toHaveLength(1);
    t += 40 * MIN; await c.report(at(1.4));
    expect(sent).toHaveLength(1);
  });

  it('stops, notice and all, when the pass has ended', async () => {
    await on();
    told = null;
    await c.report(at(1.3));
    expect(shown).toBeNull();
    t += 60 * MIN; await c.report(at(1.4));
    expect(sent).toHaveLength(1);
    await c.arrange('kid', [family()]); // Zia is opened, and the server gives a new one
    expect([shown!.title, given]).toEqual(['Sharing with The Tans', 2]);
  });

  it('gets a new pass after half its time, also without being opened, and keeps the old one without a net', async () => {
    await on();
    t += PASS_MS / 2 - MIN; await c.report(at(1.3));
    expect(given).toBe(1);
    t += 30 * MIN; await c.report(at(1.3));
    expect(given).toBe(2);
    t += 30 * MIN; await c.report(at(1.3));
    expect(sent.at(-1)!.pass).toBe('tans-2');
    t += PASS_MS / 2; net = false; await c.arrange('kid', [family()]);
    expect(store!.spaces[0]!.pass!.pass).toBe('tans-2');
  });

  it('goes on after a restart of the phone', async () => {
    await on();
    c = make();
    await c.report(at(1.3));
    expect(sent).toHaveLength(1);
  });

  it('ends for a family that was left, on signing out, and for someone else on this phone', async () => {
    await on(); await c.arrange('kid', []);
    expect([shown, c.get().on]).toEqual([null, []]);
    await on(); await c.forget();
    expect([shown, store]).toEqual([null, null]);
    await on(); await c.arrange('dad', [family()]);
    expect([shown, store, c.get().asked]).toEqual([null, null, []]);
    await c.report(at(1.3));
    expect(sent).toEqual([]);
  });

  it('keeps two families apart', async () => {
    const other = family({ pausedUntil: t + 60 * MIN }, 'lims', 'The Lims');
    await c.answer('kid', 'tans', true); await c.answer('kid', 'lims', true);
    await c.arrange('kid', [family(), other]);
    expect(shown!.title).toBe('Sharing with The Tans');
    await c.report(at(1.3));
    expect(sent.map((s) => s.pass)).toEqual(['tans-1']);
  });

  it('names the guardian who keeps it on', () => {
    expect(notice([family({ pauseLocked: true })], t)).toEqual({ title: 'Your location is on', body: 'Mum keeps it on for you' });
    const two = family({ pauseLocked: true }); two.people.push(person('Dad', { role: 'guardian' }));
    expect(notice([two], t).body).toBe('A guardian keeps it on for you');
  });
});
