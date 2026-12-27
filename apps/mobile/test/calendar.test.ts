import { describe, expect, it } from 'vitest';
import { dayAt, daysOf, isOver, momentOf, plan as schema, remindAt, timeAt, timesOf, type Plan, type Thing } from '@zia/shared';
import { byDay, changed, monthOf, monthsOn, nextOf, plansOf, RING_MOST, rings, weekOf } from '../src/plans/plans.ts';
import type { Shelf } from '../src/things/things.ts';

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

describe('the family’s calendar', () => {
  const shelf = (...all: Plan[]): Shelf => ({ things: new Map(all.map((data, i) => [`p${i}`, { id: `p${i}`, kind: 'plan', by: 'mum', at: 0, rev: i, data } as Thing])), waiting: [], ready: true, end: true, loading: false, phones: [], lacks: false });
  const SG = 'Asia/Singapore', now = at('2026-12-28T08:00Z'); // 16:00 there
  it('puts plans on their days, whole days first, longer ones on each day', () => {
    const plans = plansOf(shelf(plan({}), plan({ title: 'Trip', from: null, to: null, days: 3, day: '2026-12-27' }), plan({ title: 'Party', from: '22:00', to: '02:00', day: '2026-12-29' })));
    expect([...byDay(plans, '2026-12-28', '2026-12-30', SG)].map(([d, l]) => [d, l.map((e) => e.p.title)])).toEqual([['2026-12-28', ['Trip', 'Football']], ['2026-12-29', ['Trip', 'Party']]]);
    expect(nextOf(plans, now, 86_400_000, SG)?.p.title).toBe('Football');
    expect(nextOf(plansOf(shelf(plan({ from: '15:00' }))), now, 86_400_000, SG)).toBeNull(); // it is on already
  });
  it('draws whole weeks from Monday', () => {
    expect(weekOf('2027-01-03')[0]).toBe('2026-12-28');
    const m = monthOf('2027-02-10');
    expect([m.length, m[0], m.at(-1)]).toEqual([28, '2027-02-01', '2027-02-28']);
    expect(monthOf('2026-12-10')).toHaveLength(35);
    expect([monthsOn('2027-01-31', 1), monthsOn('2027-01-15', -1)]).toEqual(['2027-02-28', '2026-12-15']);
  });
  it('changes one day of a plan that repeats, or that day and all after, and leaves the past alone', () => {
    const old = plan({ every: 'week' }), next = { ...old, title: 'Tennis', day: '2027-01-05' };
    expect(changed('a', old, '2027-01-04', true, next, 'b')).toEqual([{ id: 'a', plan: { ...old, skip: ['2027-01-04'] } }, { id: 'b', plan: { ...next, every: null } }]);
    expect(changed('a', old, '2027-01-04', false, next, 'b')).toEqual([{ id: 'a', plan: { ...old, until: '2027-01-03' } }, { id: 'b', plan: next }]);
    expect(changed('a', old, '2026-12-28', false, null, 'b')).toEqual([{ id: 'a', plan: null }]);
    expect(changed('a', old, '2027-01-04', false, null, 'b')).toEqual([{ id: 'a', plan: { ...old, until: '2027-01-03' } }]);
  });
  it('rings only for those who take part, and never for what is over', () => {
    const plans = plansOf(shelf(plan({ remind: 60, every: 'week', who: ['aiden'], place: 'sports hall' }), plan({ title: 'Other', remind: 60, day: '2026-12-29', who: ['dad'] }), plan({ title: 'Quiet', day: '2026-12-29' })));
    const all = rings([{ id: 's', plans }], 'aiden', now, SG);
    expect(new Set(all.map((r) => r.title))).toEqual(new Set(['Football']));
    expect(says(all[0]!.at)).toBe('2027-01-04T08:00'); // today's one was due just now
    expect(all[0]!.body).toMatch(/^At .*, sports hall$/);
    expect(all).toHaveLength(8);
    expect(rings([{ id: 's', plans: plansOf(shelf(plan({ remind: 10, every: 'day' }))) }], 'x', now, SG)).toHaveLength(RING_MOST);
  });
});
