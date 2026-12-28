import { describe, expect, it } from 'vitest';
import { dayAt, daysOf, momentOf, plan as schema, plusDays, timesOf, weekday, type Plan } from '@zia/shared';
import { AHEAD, bringIn, find, type Brought, type Found, type PhoneEvent } from '../src/plans/bring.ts';
import type { Plans } from '../src/plans/plans.ts';

const SG = 'Asia/Singapore', TODAY = '2026-12-28', END = plusDays(TODAY, AHEAD - 1);
const at = (day: string, time: string, zone = SG) => momentOf(day, time, zone);
const event = (e: Partial<PhoneEvent> = {}): PhoneEvent => ({ id: 'a', calendar: 'own', title: 'Dentist', place: '', start: at('2026-12-29', '09:00'), end: at('2026-12-29', '09:45'), whole: false, zone: SG, rule: null, says: '', ...e });
const on = (days: string[], e: Partial<PhoneEvent>, from = '16:00', to = '17:00') => days.map((d) => event({ start: at(d, from, e.zone), end: at(d, to, e.zone), says: JSON.stringify(e.rule ?? 'odd'), ...e }));
const every = (e: 'day' | 'week' | 'month' | 'year', step = 1, more = {}) => ({ every: e, step, ends: null, counted: false, ...more });
const plans = (all: Record<string, Plan> = {}): Plans => ({ ready: true, all: new Map(Object.entries(all).map(([id, p]) => [id, { p, by: 'me', waiting: false }])) });
const look = (events: PhoneEvent[], have = plans(), brought: Brought = {}, today = TODAY) => find(events, have, brought, today, SG);
const only = (events: PhoneEvent[]) => { const f = look(events); expect(f).toHaveLength(1); for (const p of f[0]!.plans) expect(schema.safeParse(p).error).toBeUndefined(); return f[0]!; };
const run = (from: string, n: number, step: number) => Array.from({ length: n }, (_, i) => plusDays(from, i * step));

describe('an event of the phone as a plan', () => {
  it('keeps its name, time and place', () => {
    expect(only([event({ place: ' Raffles  Place\n#02-01 ' })])).toMatchObject({ state: 'new', plans: [{ title: 'Dentist', day: '2026-12-29', from: '09:00', to: '09:45', zone: SG, place: 'Raffles Place #02-01', every: null, who: [], remind: null }] });
  });
  it('leaves links behind, and fits long or strange names', () => {
    expect(only([event({ place: 'https://zoom.example/j/1?pwd=x' })]).plans[0]!.place).toBeUndefined();
    expect(only([event({ place: 'Room 4, https://zoom.example/j/1' })]).plans[0]!.place).toBe('Room 4');
    expect(only([event({ place: 'Room 4, meet.example.com/abc-def' })]).plans[0]!.place).toBe('Room 4');
    expect(only([event({ place: 'Blk 12/14 St. John/East' })]).plans[0]!.place).toBe('Blk 12/14 St. John/East');
    expect(only([event({ title: '😀'.repeat(60), place: 'x'.repeat(200) })]).plans[0]!.title).toBe('😀'.repeat(40));
    expect(only([event({ title: ' \u202E\n' })]).plans[0]!.title).toBe('Busy');
  });
  it('knows whole days on both kinds of phones', () => {
    const android = event({ whole: true, zone: 'UTC', start: at('2026-12-31', '00:00', 'UTC'), end: at('2027-01-03', '00:00', 'UTC') });
    const iphone = event({ whole: true, zone: SG, start: at('2026-12-31', '00:00'), end: at('2027-01-03', '00:00') - 1_000 });
    for (const e of [android, iphone]) expect(only([e]).plans[0]).toMatchObject({ day: '2026-12-31', from: null, to: null, days: 3, zone: SG });
    expect(only([{ ...android, end: at('2027-01-01', '00:00', 'UTC') }]).plans[0]!.days).toBeUndefined();
  });
  it('keeps when it ends: at once, after midnight, days later', () => {
    const one = (from: [string, string], to: [string, string]) => { const e = event({ start: at(...from), end: at(...to) }), p = only([e]).plans[0]!, [t] = timesOf([['x', p]], e.start - 1, e.start + 1, SG); expect([t!.start, t!.end]).toEqual([e.start, e.end]); return p; };
    expect(one(['2026-12-29', '09:00'], ['2026-12-29', '09:00']).to).toBeNull();
    expect(one(['2026-12-29', '22:00'], ['2026-12-30', '02:00']).days).toBeUndefined();
    expect(one(['2026-12-29', '22:00'], ['2026-12-30', '23:00']).days).toBe(2);
    expect(one(['2026-12-29', '22:00'], ['2027-01-01', '08:00']).days).toBe(4);
    expect(look([event({ end: at('2027-04-01', '08:00') })])).toEqual([]);
  });
  it('keeps the clock of its own place', () => {
    const p = only([event({ zone: 'Asia/Tokyo' })]).plans[0]!;
    expect([p.zone, p.from]).toEqual(['Asia/Tokyo', '10:00']);
    expect(only([event({ zone: 'Nowhere' })]).plans[0]!.zone).toBe(SG);
  });
});

describe('an event that repeats', () => {
  // whatever it becomes: the same days as on the phone
  const same = (events: PhoneEvent[]) => { const f = only(events), days = f.plans.flatMap((p) => (p.every ? daysOf(p, p.day, END) : [p.day])).sort(); expect(days).toEqual([...new Set(events.map((e) => dayAt(e.start, e.zone)))].filter((d) => d <= END).sort()); return f.plans; };
  it('is one plan again', () => {
    expect(same(on(run('2026-12-28', 53, 7), { rule: every('week') }))).toMatchObject([{ day: '2026-12-28', every: 'week', until: null }]);
    expect(same(on(run('2026-12-28', 366, 1), { rule: every('day') }))).toMatchObject([{ every: 'day', until: null }]);
    expect(same(on(run('2026-12-30', 27, 14), { rule: every('week', 2) }))).toMatchObject([{ every: 'week', step: 2, until: null }]);
    expect(same(on(['2027-05-05'], { rule: every('year') }))).toMatchObject([{ every: 'year', until: null }]);
  });
  it('knows several days of a week', () => {
    const work = run('2026-12-28', 366, 1).filter((d) => weekday(d) < 5);
    expect(same(on(work, { rule: every('week') }))).toMatchObject([{ every: 'week', on: [0, 1, 2, 3, 4] }]);
    expect(same(on(work, { rule: every('day') }))).toMatchObject([{ every: 'week', on: [0, 1, 2, 3, 4] }]); // some phones say it so
    const two = run('2026-12-30', 366, 1).filter((d) => [0, 2].includes(weekday(d)) && Math.floor((Date.parse(d) - Date.parse('2026-12-28')) / 604_800_000) % 2 === 0);
    expect(same(on(two, { rule: every('week', 2) }))).toMatchObject([{ day: '2026-12-30', every: 'week', step: 2, on: [0, 2] }]);
  });
  it('leaves out the days when it is called off', () => {
    const days = run('2026-12-28', 53, 7).filter((d) => d !== '2027-01-11');
    expect(same(on(days, { rule: every('week') }))).toMatchObject([{ every: 'week', skip: ['2027-01-11'] }]);
    expect(same(on(['2026-12-31', '2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31', '2027-08-31', '2027-10-31'], { rule: every('month') }))).toMatchObject([{ every: 'month' }]); // the 31st only
  });
  it('ends when it ends', () => {
    expect(same(on(run('2026-12-28', 4, 7), { rule: every('week', 1, { ends: at('2027-01-20', '15:59') }) }))[0]!.until).toBe('2027-01-20');
    expect(same(on(run('2026-12-28', 4, 7), { rule: every('week', 1, { ends: at('2027-01-17', '00:00') }) }))[0]!.until).toBe('2027-01-18'); // told in another time zone
    expect(same(on(run('2026-12-28', 4, 7), { rule: every('week', 1, { counted: true }) }))[0]!.until).toBe('2027-01-18');
    expect(same(on(run('2026-12-28', 53, 7), { rule: every('week', 1, { ends: at('2029-01-01', '00:00') }) }))[0]!.until).toBe('2029-01-01');
  });
  it('comes one by one where plans have no word for it', () => {
    const tuesdays = ['2027-01-12', '2027-02-09', '2027-03-09', '2027-04-13'];
    expect(same(on(tuesdays, { rule: every('month') }))).toHaveLength(4);
    expect(same(on(tuesdays, { rule: null }))).toHaveLength(4);
  });
  it('stays at its hour when the clocks change', () => {
    const [p] = same(on(run('2026-12-28', 53, 7), { rule: every('week'), zone: 'Europe/London' }));
    expect(p).toMatchObject({ every: 'week', from: '16:00', zone: 'Europe/London' });
  });
});

describe('bringing them in', () => {
  let n = 0;
  const id = () => `n${++n}`;
  const write = (chosen: Found[], have: Plans, brought: Brought, as = { who: ['me'], remind: false }, today = TODAY) => {
    const r = bringIn(chosen, have, brought, as, today, id), all = new Map(have.all);
    for (const { id: x, plan } of r.change) if (plan) all.set(x, { p: plan, by: 'me', waiting: false }); else all.delete(x);
    return { have: { ready: true, all }, brought: r.brought };
  };
  const football = (from = '17:00') => on(run('2026-12-28', 60, 7), { id: 'f', title: 'Football', rule: every('week') }, from, '18:30');
  it('is for whom someone says, and reminds only if asked', () => {
    const [p] = [...write(look([event()]), plans(), {}).have.all.values()], [q] = [...write(look([event()]), plans(), {}, { who: [], remind: true }).have.all.values()];
    expect([p!.p.who, p!.p.remind, q!.p.who, q!.p.remind]).toEqual([['me'], null, [], 60]);
  });
  it('does not come twice, also on later days or when someone else brought it', () => {
    const events = [event(), ...football()], a = write(look(events), plans(), {});
    expect(look(events, a.have, a.brought).map((f) => f.state)).toEqual(['here', 'here']);
    expect(look(events, a.have, {}).map((f) => f.state)).toEqual(['here', 'here']); // the note is lost, or it is another phone
    expect(look(football().slice(3), a.have, a.brought, '2027-01-12').map((f) => f.state)).toEqual(['here']);
    expect(look([event({ id: 'b', start: at('2026-12-29', '10:00'), end: at('2026-12-29', '11:00') })], a.have, a.brought)[0]!.state).toBe('new');
  });
  it('comes again after the family deleted it', () => {
    const a = write(look([event()]), plans(), {});
    expect(look([event()], plans(), a.brought)[0]!.state).toBe('new');
  });
  it('changes the plan when it moved on the phone, for the same people', () => {
    const a = write(look(football()), plans(), {}), old = [...a.have.all.keys()][0]!;
    a.have.all.get(old)!.p.note = 'Bring both shirts';
    const later = football('18:00').slice(3), [f] = look(later, a.have, a.brought, '2027-01-12');
    expect(f!.state).toBe('moved');
    const b = write([f!], a.have, a.brought, { who: [], remind: true }, '2027-01-12');
    expect([...b.have.all.values()].map(({ p }) => [p.day, p.from, p.until, p.who, p.remind, p.note])).toEqual([['2026-12-28', '17:00', '2027-01-11', ['me'], null, 'Bring both shirts'], ['2027-01-18', '18:00', null, ['me'], null, 'Bring both shirts']]);
    expect(look(later, b.have, b.brought, '2027-01-12')[0]!.state).toBe('here');
  });
  it('notices a day that was called off, and what the family changed is no change on the phone', () => {
    const a = write(look(football()), plans(), {});
    expect(look(football().filter((_, i) => i !== 2), a.have, a.brought)[0]!.state).toBe('moved');
    const [x] = [...a.have.all.values()]; x!.p = { ...x!.p, title: 'Football, at last', from: '17:30' };
    expect(look(football(), a.have, a.brought)[0]!.state).toBe('here');
  });
});
