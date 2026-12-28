// When a plan is. A plan keeps the time on the clock and the place's time zone, so a weekly plan at 17:00 stays at
// 17:00 when the clocks change, and a phone in another country shows the right moment. Days are "2026-12-28".
import { z } from 'zod';
import type { Plan } from './things';

export const day = z.string().regex(/^\d{4}-\d\d-\d\d$/).refine((v) => { const t = Date.parse(`${v}T00:00Z`); return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v); });
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const zoneName = z.string().max(60).refine((v) => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } });

const DAY = 86_400_000;
const utc = (d: string) => Date.parse(`${d}T00:00Z`);
export const plusDays = (d: string, n: number) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);
export const weekday = (d: string) => (new Date(utc(d)).getUTCDay() + 6) % 7; // Monday is 0

const readers = new Map<string, Intl.DateTimeFormat>();
function wall(t: number, zone: string) {
  let f = readers.get(zone);
  if (!f) readers.set(zone, (f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })));
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` }; // some phones say 24:00
}
// The day on the calendar there, and the time on the clock
export const dayAt = (t: number, zone: string) => wall(t, zone).day;
export const timeAt = (t: number, zone: string) => wall(t, zone).time;
const moments = new Map<string, number>(); // asking for a clock elsewhere is slow on a phone, and the same ones are asked again and again
export function momentOf(d: string, time: string, zone: string) {
  const key = `${d}${time}${zone}`, known = moments.get(key);
  if (known !== undefined) return known;
  const want = Date.parse(`${d}T${time}Z`);
  let t = want;
  for (let i = 0; i < 2; i++) { const w = wall(t, zone); t += want - Date.parse(`${w.day}T${w.time}Z`); }
  if (moments.size > 5_000) moments.clear();
  moments.set(key, t);
  return t; // a time that the clocks skip becomes the one an hour later or earlier
}

export type Time = { plan: string; day: string; start: number; end: number }; // one time that a plan happens, `day` as in the plan
// How many days later it ends. One until 1:00 that starts at 22:00 needs no `days`
export const length = (p: Pick<Plan, 'from' | 'to' | 'days'>) => (p.from && !p.to ? 0 : Math.max((p.days ?? 1) - 1, p.from && p.to! <= p.from ? 1 : 0));
export const remindersOf = (p: Pick<Plan, 'remind' | 'also'>) => (p.remind === null ? [] : [...new Set([p.remind, ...(p.also ?? [])])].sort((a, b) => a - b));
// Guardians and whoever planned it always may, and only they say who else. When they did not: every adult, and a child it is for
export const ownsPlan = (by: string, me: string, role: string | undefined) => by === me || role === 'owner' || role === 'guardian';
export const mayEdit = (p: Pick<Plan, 'who' | 'edit'>, by: string, me: string, role: string | undefined) => !!role && (ownsPlan(by, me, role) || (p.edit ? p.edit.includes(me) : role !== 'child' || p.who.includes(me)));

function time(id: string, p: Plan, d: string, zone: string): Time {
  // a day is a day everywhere: the whole day where the phone is
  if (!p.from) return { plan: id, day: d, start: momentOf(d, '00:00', zone), end: momentOf(plusDays(d, length(p) + 1), '00:00', zone) };
  const start = momentOf(d, p.from, p.zone);
  return { plan: id, day: d, start, end: p.to ? momentOf(plusDays(d, length(p)), p.to, p.zone) : start };
}
// The days it starts on, from one day to another, both included
export function daysOf(p: Plan, from: string, to: string, most = 400): string[] {
  const last = p.until && p.until < to ? p.until : to, out: string[] = [];
  const take = (d: string) => { if (d >= from && d >= p.day && d <= last && !p.skip?.includes(d)) out.push(d); };
  if (!p.every) { if (p.day >= from && p.day <= to) out.push(p.day); return out; }
  const steps = p.step ?? 1;
  if (p.every === 'day' || p.every === 'week') {
    const week = p.every === 'week', step = steps * (week ? 7 : 1), on = week ? p.on ?? [weekday(p.day)] : [0];
    const first = week ? plusDays(p.day, -weekday(p.day)) : p.day; // weeks are counted from their Monday
    for (let d = plusDays(first, Math.max(0, Math.floor(daysBetween(first, from) / step)) * step); d <= last && out.length < most; d = plusDays(d, step)) for (const n of on) if (out.length < most) take(plusDays(d, n));
    return out;
  }
  const [y, m, n] = p.day.split('-').map(Number) as [number, number, number], step = steps * (p.every === 'month' ? 1 : 12);
  const [fy, fm] = from.split('-').map(Number) as [number, number];
  for (let i = Math.max(0, Math.floor(((fy - y) * 12 + fm - m) / step) - 1); out.length < most; i++) {
    const months = m - 1 + i * step, year = y + Math.floor(months / 12), month = months % 12;
    const end = new Date(Date.UTC(year, month + 1, 0)).getUTCDate(); // the 31st falls on the last day of a shorter month
    const d = new Date(Date.UTC(year, month, Math.min(n, end))).toISOString().slice(0, 10);
    if (d > last) break;
    take(d);
  }
  return out;
}
// Everything between two moments, in order, as a phone in `zone` shows it
export function timesOf(plans: Iterable<readonly [string, Plan]>, from: number, to: number, zone: string): Time[] {
  const out: Time[] = [];
  for (const [id, p] of plans) {
    const a = plusDays(dayAt(from, 'UTC'), -length(p) - 2), b = plusDays(dayAt(to, 'UTC'), 2); // time zones reach a day each way
    for (const d of daysOf(p, a, b)) { const t = time(id, p, d, zone); if (t.start < to && (t.end > from || t.start >= from)) out.push(t); }
  }
  return out.sort((x, y) => x.start - y.start || x.end - y.end || (x.plan < y.plan ? -1 : 1));
}
// When a phone reminds of it, the earliest first. A whole day counts from 9 in the morning
export function remindsAt(p: Plan, t: Time, zone: string) {
  const from = p.from ? t.start : momentOf(t.day, '09:00', zone);
  return remindersOf(p).map((n) => from - n * 60_000).reverse();
}
// When the next one is due, wherever the plan's clock stands
export function nextReminder(p: Plan, now: number) {
  const far = Math.max(...remindersOf(p)) * 60_000;
  let next = Infinity;
  if (far >= 0) for (const t of timesOf([['', p]], now, now + 400 * DAY, p.zone)) {
    if (t.start - far >= next) break; // a later time may remind before an earlier one does, but not any more
    for (const at of remindsAt(p, t, p.zone)) if (at > now) next = Math.min(next, at);
  }
  return next === Infinity ? null : next;
}
// Nothing of it is left to come after this
export const isOver = (p: Plan, now: number) => (p.every && !p.until ? false : momentOf(plusDays(p.every ? p.until! : p.day, length(p) + 2), '00:00', 'UTC') < now);
