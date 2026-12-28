import { describe, expect, it } from 'vitest';
import { dayAt, daysOf, isOver, mayEdit, momentOf, nextReminder, plan as schema, remindsAt, timeAt, timesOf, type Plan, type Thing } from '@zia/shared';
import { after, allDay, byDay, changed, dayNow, editors, ends, everySays, fit, handed, lastDay, monthOf, monthsOn, nextOf, noteOf, plansOf, remindSays, RING_MOST, rings, starts, weekOf, whenSays } from '../src/plans/plans.ts';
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
  it('repeats on some days of the week, and every few weeks', () => {
    const two = plan({ day: '2026-12-30', every: 'week', on: [0, 2] }); // from a Wednesday on: its Monday is over
    expect(daysOf(two, '2026-12-01', '2027-01-07')).toEqual(['2026-12-30', '2027-01-04', '2027-01-06']);
    expect(daysOf({ ...two, step: 2, skip: ['2027-01-13'] }, '2026-12-01', '2027-01-31')).toEqual(['2026-12-30', '2027-01-11', '2027-01-25', '2027-01-27']);
    expect(daysOf({ ...two, step: 2 }, '2027-01-12', '2027-01-20')).toEqual(['2027-01-13']); // asked for from the middle
    expect(daysOf({ ...two, until: '2027-01-05' }, '2026-12-01', '2027-02-01')).toHaveLength(2);
    expect(daysOf(two, '2026-12-01', '2027-12-01', 3)).toHaveLength(3);
    expect(daysOf(plan({ every: 'day', step: 3 }), '2026-12-30', '2027-01-04')).toEqual(['2026-12-31', '2027-01-03']);
    expect(daysOf(plan({ day: '2026-11-30', every: 'month', step: 3 }), '2026-12-01', '2027-06-01')).toEqual(['2027-02-28', '2027-05-30']);
    expect(daysOf(plan({ every: 'year', step: 4 }), '2027-01-01', '2031-01-01')).toEqual(['2030-12-28']);
    expect(after(plan({ every: 'year', step: 4 }), '2026-12-28')).toBe('2030-12-28');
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
    const one = (p: Plan) => remindsAt(p, timesOf([['a', p]], at('2026-12-01T00:00Z'), at('2027-01-01T00:00Z'), 'Asia/Singapore')[0]!, 'Asia/Singapore').map(says).join();
    expect(one(plan({ remind: 60 }))).toBe('2026-12-28T08:00');
    expect(one(plan({ from: null, to: null, remind: 1_440 }))).toBe('2026-12-27T01:00');
    expect(one(plan({ remind: 60, also: [1_440, 60, 0] }))).toBe('2026-12-27T09:00,2026-12-28T08:00,2026-12-28T09:00');
    expect(one(plan({ remind: null, also: [60] }))).toBe('');
    const next = (p: Partial<Plan>, t: string) => { const n = nextReminder(plan({ every: 'day', ...p }), at(t)); return n && says(n); };
    expect(next({ remind: 10, also: [2_880] }, '2026-12-29T08:00Z')).toBe('2026-12-29T08:50');
    expect(next({ remind: 10, also: [1_380] }, '2026-12-29T08:55Z')).toBe('2026-12-29T10:00'); // tomorrow's
    expect([next({}, '2026-12-29T08:00Z'), next({ remind: 0, until: '2026-12-28' }, '2026-12-29T08:00Z')]).toEqual([null, null]);
  });
  it('may last several days with a time', () => {
    const camp = plan({ from: '15:00', to: '11:00', days: 3 }), [t] = timesOf([['a', camp]], at('2026-12-30T01:00Z'), at('2026-12-30T02:00Z'), 'Asia/Singapore');
    expect([says(t!.start), says(t!.end)]).toEqual(['2026-12-28T07:00', '2026-12-30T03:00']);
    expect([isOver(camp, at('2026-12-31T00:00Z')), isOver(camp, at('2027-01-02T00:00Z'))]).toEqual([false, true]);
  });
  it('may be changed by guardians, whoever planned it, and those who were chosen', () => {
    const may = (p: Partial<Plan>, me: string, role: string | undefined) => mayEdit(plan(p), 'mum', me, role);
    expect([may({}, 'dad', 'adult'), may({}, 'kid', 'child'), may({ who: ['kid'] }, 'kid', 'child'), may({}, 'x', undefined)]).toEqual([true, false, true, false]);
    expect([may({ edit: [] }, 'dad', 'adult'), may({ edit: [] }, 'dad', 'guardian'), may({ edit: [] }, 'mum', 'adult'), may({ edit: [], who: ['kid'] }, 'kid', 'child'), may({ edit: ['kid'] }, 'kid', 'child')]).toEqual([false, true, true, false, true]);
  });
  it('is over some time after its last day', () => {
    expect([isOver(plan({}), at('2026-12-29T00:00Z')), isOver(plan({}), at('2027-01-01T00:00Z')), isOver(plan({ every: 'week' }), at('2099-01-01T00:00Z')), isOver(plan({ every: 'week', until: '2027-01-04' }), at('2027-02-01T00:00Z'))]).toEqual([false, true, false, true]);
  });
  it('is written properly', () => {
    expect(schema.safeParse(plan({})).success).toBe(true);
    for (const bad of [{ day: '2026-13-01' }, { from: '7:00' }, { zone: 'x' }, { title: '' }, { on: [] }, { on: [7] }, { on: [2, 0] }, { step: 0 }, { days: 61 }, { also: [1, 2, 3, 4, 5] }]) expect(schema.safeParse(plan(bad)).success).toBe(false);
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
  it('shows one of several days with a time on each of them, and says how it goes on', () => {
    const plans = plansOf(shelf(plan({ title: 'Swim', from: '07:00', to: null }), plan({ title: 'Camp', day: '2026-12-27', from: '15:00', to: '11:00', days: 3 }))), all = byDay(plans, '2026-12-27', '2026-12-31', SG);
    expect([...all].map(([d, l]) => [d, l.map((e) => e.p.title)])).toEqual([['2026-12-27', ['Camp']], ['2026-12-28', ['Camp', 'Swim']], ['2026-12-29', ['Camp']]]);
    expect(noteOf(all.get('2026-12-28')![0]!, '2026-12-28', SG)).toBe('Day 2 of 3');
  });
  it('keeps its length when it starts at another time, and never ends before it starts', () => {
    const short = (p: Plan) => [p.from, p.to, p.days, lastDay(p)];
    expect(short(starts(plan({}), '23:00'))).toEqual(['23:00', '00:30', undefined, '2026-12-29']);
    expect(short(starts(plan({ from: '23:00', to: '00:30' }), '17:00'))).toEqual(['17:00', '18:30', undefined, '2026-12-28']);
    expect(short(starts(plan({ from: '15:00', to: '11:00', days: 3 }), '10:00'))).toEqual(['10:00', '06:00', 3, '2026-12-30']);
    expect(short(ends(plan({}), 0, '16:00'))).toEqual(['17:00', '16:00', undefined, '2026-12-29']);
    expect(short(ends(plan({}), 1, '18:00'))).toEqual(['17:00', '18:00', 2, '2026-12-29']);
    expect(short(ends(plan({}), 99, '18:00'))[2]).toBe(60);
    expect(short(ends(plan({ days: 2 }), 1, null))).toEqual(['17:00', null, undefined, '2026-12-28']);
    expect(short(ends(plan({ from: null, to: null }), 2, null))).toEqual([null, null, 3, '2026-12-30']);
  });
  it('becomes one for the whole day and back, with reminders that go with it', () => {
    const p = plan({ from: '15:00', to: '11:00', days: 3, remind: 60, also: [1_440] }), day = allDay(p, true, '09:00');
    expect(day).toMatchObject({ from: null, to: null, days: 3, remind: 1_440, also: undefined });
    expect(allDay(day, false, '09:00')).toMatchObject({ from: '09:00', to: '10:00', days: 3, remind: 1_440 });
    expect([allDay(plan({ remind: 60 }), true, '09:00').remind, allDay(plan({}), true, '09:00').remind, allDay(plan({ from: null, to: null, remind: 2_880 }), false, '09:00').remind]).toEqual([1_440, null, 2_880]);
    expect(allDay(plan({}), false, '09:00')).toEqual(plan({}));
  });
  it('knows who may change it, and keeps its planner among them', () => {
    const people = [{ id: 'mum', role: 'owner' }, { id: 'gran', role: 'adult' }, { id: 'kid', role: 'child' }, { id: 'lena', role: 'adult' }];
    expect(editors(plan({}), 'mum', people, ['gran', 'lena'])).toBeUndefined(); // as it is anyway
    expect(editors(plan({}), 'mum', people, ['mum', 'kid'])).toEqual(['kid']);
    expect(editors(plan({ who: ['kid'], edit: [] }), 'gran', people, ['kid', 'lena'])).toBeUndefined();
    expect(handed(plan({}), 'kid', 'lena', people).edit).toEqual(['mum', 'gran', 'kid', 'lena']);
    expect(handed(plan({ edit: ['lena'] }), 'gran', 'lena', people).edit).toEqual(['mum', 'gran', 'lena']);
    expect([handed(plan({}), 'gran', 'lena', people).edit, handed(plan({}), 'left', 'lena', people).edit]).toEqual([undefined, undefined]);
  });
  it('is found again where someone pointed at it', () => {
    const weekly = plan({ every: 'week', skip: ['2027-01-04'], until: '2027-01-12' });
    expect([dayNow(plan({}), '2026-12-01'), dayNow(weekly, '2026-12-28'), dayNow(weekly, '2027-01-04'), dayNow(weekly, '2027-01-18')]).toEqual(['2026-12-28', '2026-12-28', '2027-01-11', null]);
  });
  it('drops what does not belong together', () => {
    expect(fit(plan({ on: [1], step: 2, until: '2027-01-01' }))).toEqual(plan({}));
    expect(fit(plan({ every: 'week', on: [0], step: 1 }))).toEqual(plan({ every: 'week' }));
    expect(fit(plan({ every: 'week', on: [2, 4], until: '2026-12-29' }))).toMatchObject({ day: '2026-12-30', until: null });
  });
  it('is said in few words', () => {
    const w = (p: Partial<Plan>) => everySays(plan({ every: 'week', ...p }));
    expect([w({}), w({ on: [0, 2] }), w({ step: 2 }), w({ step: 2, on: [0, 2, 4] }), w({ on: [0, 1, 2, 3, 4, 5, 6] }), w({ every: 'month', step: 3 }), w({ every: null })]).toEqual(['Every Monday', 'Every Mon and Wed', 'Every 2 weeks on Monday', 'Every 2 weeks on Mon, Wed and Fri', 'Every day', 'Every 3 months', 'Just once']);
    const r = (...m: number[]) => remindSays(plan({ remind: m[0] ?? null, also: m.slice(1) }));
    expect([r(), r(0), r(60), r(120, 1_440), r(0, 10, 10_080), r(90)]).toEqual(['No', 'When it starts', '1 hour before', '1 day and 2 hours before', '1 week and 10 minutes before, and when it starts', '90 minutes before']);
    expect(whenSays(plan({ from: '15:00', to: '11:00', days: 3 }), '2026-12-28', '2026-12-28')).toMatch(/^Monday.*28.*, .*3.* to Wednesday.*30.*, .*11.*$/);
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
    expect(changed('a', { ...old, on: [0, 2], step: 2 }, '2026-12-30', true, { ...next, on: [0, 2], step: 2 }, 'b')[1]!.plan).toEqual({ ...next, every: null });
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
    expect(rings([{ id: 's', plans: plansOf(shelf(plan({ day: '2026-12-30', remind: 60, also: [1_440] }))) }], 'x', now, SG).map((r) => [says(r.at), r.body.split(' ')[0]])).toEqual([['2026-12-29T09:00', 'Tomorrow'], ['2026-12-30T08:00', 'At']]);
  });
});
