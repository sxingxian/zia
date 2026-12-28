import { expect, it } from 'vitest';
import { plan as schema } from '@zia/shared';
import { EXAMPLE, filled, saidIn } from '../src/plans/link.ts';

const SG = 'Asia/Singapore', now = Date.parse('2026-12-30T08:20:00Z'); // a Wednesday, 16:20 there
const read = (link: string) => { const p = filled(saidIn(Object.fromEntries(new URL(link).searchParams)), now, SG); expect(schema.safeParse({ ...p, title: p.title || 'x' }).success).toBe(true); return [p.title, p.day, p.from, p.to, p.days]; };

it('fills in a plan from a link', () => {
  expect(read(EXAMPLE)).toEqual(['Football', '2027-01-04', '17:00', '18:30', undefined]);
  expect(read('zia://plan')).toEqual(['', '2026-12-30', '17:00', '18:00', undefined]);
  expect(read('zia://plan?title=Swim&from=9:00')).toEqual(['Swim', '2026-12-31', '09:00', '10:00', undefined]); // 9:00 is over today
  expect(read('zia://plan?title=Swim&day=wednesday&from=20:00')).toEqual(['Swim', '2026-12-30', '20:00', '21:00', undefined]);
  expect(read('zia://plan?title=Bins&day=tomorrow')).toEqual(['Bins', '2026-12-31', null, null, undefined]);
  expect(read('zia://plan?title=Camp&day=2027-01-02&end=2027-01-04')).toEqual(['Camp', '2027-01-02', null, null, 3]);
  expect(read('zia://plan?title=Camp&day=2027-01-02&end=2027-01-04&from=15:00&to=11:00')).toEqual(['Camp', '2027-01-02', '15:00', '11:00', 3]);
  expect(read('zia://plan?title=Trip&day=friday&end=sunday')).toEqual(['Trip', '2027-01-01', null, null, 3]);
});
it('takes what another app says, in its own way', () => {
  const at = (s: string) => Date.parse(s);
  expect(read(`zia://plan?title=Dentist&begin=${at('2027-01-05T01:00Z')}&finish=${at('2027-01-05T01:45Z')}`)).toEqual(['Dentist', '2027-01-05', '09:00', '09:45', undefined]);
  expect(read(`zia://plan?title=Flight&begin=${at('2027-01-05T15:00Z')}&finish=${at('2027-01-05T22:00Z')}`)).toEqual(['Flight', '2027-01-05', '23:00', '06:00', undefined]);
  expect(read(`zia://plan?title=Holiday&whole=1&begin=${at('2027-01-05T00:00Z')}&finish=${at('2027-01-08T00:00Z')}`)).toEqual(['Holiday', '2027-01-05', null, null, 3]);
  expect(read(`zia://plan?title=Call&begin=${at('2027-01-05T01:00Z')}`)).toEqual(['Call', '2027-01-05', '09:00', '10:00', undefined]);
});
it('leaves out what makes no sense', () => {
  expect(read(`zia://plan?title=${'x'.repeat(200)}&day=2027-02-31&from=25:00&to=now&begin=abc&place=${'y'.repeat(200)}`)).toEqual(['x'.repeat(80), '2026-12-30', '17:00', '18:00', undefined]);
  expect(read('zia://plan?day=2027-01-04&end=2027-01-02')).toEqual(['', '2027-01-04', null, null, undefined]);
  expect(saidIn({ title: ['a', 'b'], space: 'x', every: 'day' })).toEqual({});
});
