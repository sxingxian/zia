import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Space } from '@zia/shared';
import { choices, codeIn, date, endsSays, goneOn, inFamilies, inOrder, isOver, said, spotOf, when } from '../src/events/events';
import { isHome, longStatus } from '../src/family/say';
import type { Person } from '../src/family/family';

const zone = process.env.TZ;
beforeAll(() => { process.env.TZ = 'Asia/Singapore'; });
afterAll(() => { process.env.TZ = zone; });
const at = (t: string) => Date.parse(`${t}+08:00`), now = at('2026-12-27T10:05:00');
const space = (more: Partial<Space> = {}): Space => ({ id: 'e', name: 'Visiting', role: 'owner', members: 2, home: null, ends: at('2026-12-28T23:59:00'), place: null, plus: false, full: true, keep: null, offer: null, ...more });

describe('an event', () => {
  it('ends on a night that one chooses, never too soon and never after 8 days', () => {
    expect(choices(now).map((c) => [c.title, new Date(c.ends).toISOString()])).toEqual([
      ['Tonight', '2026-12-27T15:59:00.000Z'], ['Tomorrow night', '2026-12-28T15:59:00.000Z'], ['In 3 days', '2026-12-30T15:59:00.000Z'], ['In a week', '2027-01-03T15:59:00.000Z']]);
    expect(choices(at('2026-12-27T23:20:00'))[0]!.title).toBe('Tomorrow night');
    expect(choices(at('2026-12-27T00:01:00')).at(-1)!.ends - at('2026-12-27T00:01:00')).toBeLessThanOrEqual(8 * 86_400_000);
  });
  it('says when it ends, and when all is gone', () => {
    expect(when(at('2026-12-27T23:59:00'), now)).toMatch(/^today at /);
    expect(when(at('2026-12-28T00:10:00'), at('2026-12-27T23:50:00'))).toMatch(/^tomorrow at /);
    expect(when(at('2026-12-30T23:59:00'), now)).toMatch(/^Wednesday at /);
    expect(when(at('2027-01-03T23:59:00'), now)).toMatch(/^3 January at /);
    expect(endsSays(space(), now)).toMatch(/^Ends tomorrow at /);
    expect(endsSays(space({ ends: now }), now)).toBe('Over');
    expect(goneOn(space())).toBe('4 January'); expect(date(now)).toBe('27 December');
  });
  it('lends its guests to nothing that is about the family', () => {
    expect(inFamilies({ spaces: [space(), space({ id: 'home', ends: null }), space({ id: 'new', ends: null })], people: { e: ['guest'], home: ['gran'] } })).toEqual({ home: ['gran'], new: [] });
  });
  it('comes after the families, and one that is over last', () => {
    const all = [space({ id: 'over', ends: now - 1 }), space({ id: 'later', ends: now + 9e6 }), space({ id: 'home', ends: null }), space({ id: 'soon', ends: now + 1e6 }), space({ id: 'gran', ends: null })];
    expect(inOrder(all, now).map((s) => s.id)).toEqual(['home', 'gran', 'soon', 'later', 'over']);
    expect(isOver(space({ ends: null }), now)).toBe(false);
    expect(isOver({ id: 'old' } as Space, now)).toBe(false); // as an older app kept it
  });
  it('has its own word for being there', () => {
    const home = { lon: 103.85, lat: 1.29 };
    const p = { sharing: true, pausedUntil: null, place: { ...home, acc: 5, moving: false, battery: null, at: now } } as Person;
    expect(isHome(p, home)).toBe(true);
    expect(longStatus(p, spotOf(space({ home })), now)).toBe('There, just now');
    expect(longStatus(p, spotOf(space({ home, ends: null })), now)).toBe('At home, just now');
  });
});
it('finds the code in a link, or as someone types it', () => {
  for (const t of ['ABCD-23XYZ9', 'abcd23xyz9', ' ABCD 23XYZ9 ', 'https://ziaapp.midnightpoetry.studio/join#ABCD23XYZ9', '#ABCD23XYZ9']) expect(codeIn(t)).toBe('ABCD23XYZ9');
  for (const t of ['', '#', 'ABCD', 'https://x.co/join#ABCD23XYZ9ABC']) expect(codeIn(t)).toBeNull();
  expect(said('ABCD23XYZ9')).toBe('ABCD-23XYZ9');
});
