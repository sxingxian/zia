import { describe, expect, it } from 'vitest';
import { dayAt, daysOf, isOver, momentOf, plan as schema, remindAt, timeAt, timesOf, type Plan } from '@zia/shared';

const plan = (p: Partial<Plan>): Plan => ({ title: 'Football', day: '2026-12-28', from: '17:00', to: '18:30', zone: 'Asia/Singapore', who: [], every: null, until: null, remind: null, ...p });
const at = (s: string) => Date.parse(s);
const says = (t: number) => new Date(t).toISOString().slice(0, 16);

describe('when a plan is', () => {
  it('reads the clock of its place, also when the clocks change', () => {
    expect(says(momentOf('2026-12-28', '17:00', 'Asia/Singapore'))).toBe('2026-12-28T09:00');
    const weekly = plan({ day: '2027-03-22', every: 'week', zone: 'Europe/London' });
    expect(timesOf([['a', weekly]], at('2027-03-20T00:00Z'), at('2027-04-06T00:00Z'), 'Europe/London').map((t) => says(t.start))).toEqual(['2027-03-22T17:00', '2027-03-29T16:00', '2027-04-05T16:00']);
    expect(says(momentOf('2027-03-28', '01:30', 'Europe/London'))).toMatch(/2027-03-28T0[01]:30/); // a time that is skipped
    expect([dayAt(at('2026-12-28T20:00Z'), 'Asia/Singapore'), timeAt(at('2026-12-28T20:00Z'), 'Asia/Singapore')]).toEqual(['2026-12-29', '04:00']);
  });
  it('repeats', () => {
    expect(daysOf(plan({ every: 'day', until: '2026-12-30' }), '2026-12-01', '2027-02-01')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
    expect(daysOf(plan({ every: 'week', skip: ['2027-01-04'] }), '2027-01-01', '2027-01-20')).toEqual(['2027-01-11', '2027-01-18']);
    expect(daysOf(plan({ day: '2027-01-31', every: 'month' }), '2027-02-01', '2027-05-01')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
    expect(daysOf(plan({ day: '2024-02-29', every: 'year' }), '2026-01-01', '2028-12-31')).toEqual(['2026-02-28', '2027-02-28', '2028-02-29']);
    expect(daysOf(plan({ day: '1990-05-05', every: 'week' }), '2026-12-28', '2027-01-03')).toHaveLength(1);
  });
  it('is found while it goes on, over midnight and over days', () => {
    const party = plan({ from: '22:00', to: '02:00' }), trip = plan({ from: null, to: null, days: 3 });
    const found = (p: Plan, a: string, b: string) => timesOf([['a', p]], at(a), at(b), 'Asia/Singapore').length;
    expect(found(party, '2026-12-28T17:00Z', '2026-12-28T17:30Z')).toBe(1);
    expect(found(party, '2026-12-28T18:00Z', '2026-12-29T17:30Z')).toBe(0);
    expect(found(trip, '2026-12-30T10:00Z', '2026-12-30T11:00Z')).toBe(1);
    expect(found(trip, '2026-12-30T16:00Z', '2026-12-31T11:00Z')).toBe(0);
    const [day] = timesOf([['a', trip]], at('2026-12-27T00:00Z'), at('2027-01-02T00:00Z'), 'Europe/London'); // a day is a day everywhere
    expect([says(day!.start), says(day!.end)]).toEqual(['2026-12-28T00:00', '2026-12-31T00:00']);
  });
  it('reminds before, and a whole day in the morning', () => {
    const one = (p: Plan) => says(remindAt(p, timesOf([['a', p]], at('2026-12-01T00:00Z'), at('2027-01-01T00:00Z'), 'Asia/Singapore')[0]!, 'Asia/Singapore')!);
    expect(one(plan({ remind: 60 }))).toBe('2026-12-28T08:00');
    expect(one(plan({ from: null, to: null, remind: 1_440 }))).toBe('2026-12-27T01:00');
  });
  it('is over some time after its last day', () => {
    expect([isOver(plan({}), at('2026-12-29T00:00Z')), isOver(plan({}), at('2027-01-01T00:00Z')), isOver(plan({ every: 'week' }), at('2099-01-01T00:00Z')), isOver(plan({ every: 'week', until: '2027-01-04' }), at('2027-02-01T00:00Z'))]).toEqual([false, true, false, true]);
  });
  it('is written properly', () => {
    expect(schema.safeParse(plan({})).success).toBe(true);
    for (const bad of [{ day: '2026-13-01' }, { from: '7:00' }, { zone: 'x' }, { title: '' }]) expect(schema.safeParse(plan(bad)).success).toBe(false);
  });
});
