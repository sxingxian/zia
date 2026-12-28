// The family's calendar, from everything a family keeps. Pure, tested in Node.
import { dayAt, daysBetween, daysOf, length, mayEdit, momentOf, ownsPlan, PLAN, plusDays, remindersOf, remindsAt, timesOf, weekday, type Plan, type Time } from '@zia/shared';
import type { Shelf } from '../things/things.ts';

export type Entry = Time & { p: Plan; by: string; waiting: boolean };
export type Plans = { ready: boolean; all: Map<string, { p: Plan; by: string; waiting: boolean }> };

const lasts = (p: Pick<Plan, 'from' | 'to' | 'days'>) => ((p.days ?? 1) > 1 ? length(p) + 1 : 1); // days that it stands on

export function plansOf(shelf: Shelf): Plans {
  const waits = new Set(shelf.waiting.map((w) => w.id)), all: Plans['all'] = new Map();
  for (const t of shelf.things.values()) if (t.kind === 'plan' && t.data) all.set(t.id, { p: t.data, by: t.by, waiting: waits.has(t.id) });
  return { ready: shelf.ready, all };
}
const entries = (plans: Plans, from: number, to: number, zone: string): Entry[] =>
  timesOf([...plans.all].map(([id, x]) => [id, x.p] as const), from, to, zone).map((t) => ({ ...t, ...plans.all.get(t.plan)! }));

// What happens on each day, from one day to another. A plan for several days stands on each of them, whole days first.
// A party until 2:00 stands only on its evening.
export function byDay(plans: Plans, from: string, to: string, zone: string): Map<string, Entry[]> {
  const out = new Map<string, Entry[]>();
  for (const e of entries(plans, momentOf(from, '00:00', zone), momentOf(plusDays(to, 1), '00:00', zone), zone)) {
    const first = dayAt(e.start, zone), last = lasts(e.p) > 1 ? dayAt(Math.max(e.start, e.end - 1), zone) : first;
    for (let d = first < from ? from : first; d <= last && d <= to; d = plusDays(d, 1)) if (d >= first) out.set(d, [...(out.get(d) ?? []), e]);
  }
  for (const [d, list] of out) { const whole = (e: Entry) => Number(!!e.p.from && dayAt(e.start, zone) === d); list.sort((a, b) => whole(a) - whole(b) || a.start - b.start); }
  return new Map([...out].sort(([a], [b]) => (a < b ? -1 : 1)));
}
// What comes next, or goes on now, within a time
export const nextOf = (plans: Plans, now: number, within: number, zone: string) =>
  entries(plans, now, now + within, zone).find((e) => (e.p.from ? e.start > now - 15 * 60_000 : dayAt(now, zone) === dayAt(e.start, zone))) ?? null;
export const after = (p: Plan, day: string) => (p.every ? daysOf(p, plusDays(day, 1), plusDays(day, 36_600), 1)[0] ?? null : null);

// A day that someone pointed at: it may have moved since, or be left out by now
export const dayNow = (p: Plan, day: string) => (p.every ? daysOf(p, day, day, 1)[0] ?? after(p, day) : p.day);

// The days that a month's page or a week shows, from Monday
export const weekOf = (d: string) => { const m = plusDays(d, -weekday(d)); return [0, 1, 2, 3, 4, 5, 6].map((n) => plusDays(m, n)); };
export function monthOf(d: string) {
  const first = `${d.slice(0, 8)}01`, start = plusDays(first, -weekday(first)), next = monthsOn(first, 1);
  return Array.from({ length: Math.ceil(daysBetween(start, next) / 7) * 7 }, (_, n) => plusDays(start, n));
}
export function monthsOn(d: string, n: number) { // to the same day of another month, or its last one
  const [y, m, day] = d.split('-').map(Number) as [number, number, number], end = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, end))).toISOString().slice(0, 10);
}

// --- in words ---

export const say = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00Z`).toLocaleDateString([], { ...o, timeZone: 'UTC' });
const year = (d: string, today: string) => (d.slice(0, 4) === today.slice(0, 4) || Math.abs(daysBetween(today, d)) < 180 ? undefined : 'numeric' as const);
export const monthName = (d: string, today: string) => say(d, { month: 'long', year: d.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
export const dayShort = (d: string, today: string) => say(d, { weekday: 'short', day: 'numeric', month: 'short', year: year(d, today) });
export const dayLong = (d: string, today: string) => say(d, { weekday: 'long', day: 'numeric', month: 'long', year: year(d, today) });
export const dayOnly = (d: string, today: string) => say(d, { day: 'numeric', month: 'long', year: year(d, today) });
export function dayNamed(d: string, today: string) {
  const n = daysBetween(today, d), near = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : null;
  return near ? `${near}, ${say(d, { day: 'numeric', month: 'long' })}` : dayLong(d, today);
}
export const clockOf = (t: string) => new Date(`2000-01-01T${t}Z`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
export const hours = (p: Pick<Plan, 'from' | 'to' | 'days'>) => (!p.from ? (lasts(p) > 1 ? `${p.days} days` : 'All day') : p.to ? `${clockOf(p.from)} to ${clockOf(p.to)}${lasts(p) > 1 ? `, ${lasts(p)} days` : ''}` : clockOf(p.from));
// The whole of it: "Saturday 2 January, 15:00 to Monday 4 January, 11:00"
export function whenSays(p: Plan, day: string, today: string) {
  if (lasts(p) < 2) return `${dayLong(day, today)}, ${p.from ? hours(p) : 'all day'}`;
  const end = plusDays(day, length(p));
  return p.from ? `${dayLong(day, today)}, ${clockOf(p.from)} to ${dayLong(end, today)}, ${clockOf(p.to!)}` : `${dayLong(day, today)} to ${dayLong(end, today)}`;
}
export const inWords = (p: Plan, day: string, today: string) => `${p.title}\n${whenSays(p, day, today)}`;
const and = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
export const dayOfWeek = (n: number, weekday: 'narrow' | 'short' | 'long') => say(plusDays('2026-12-28', n), { weekday });
export const EVERY = { day: 'Every day', week: 'Every week', month: 'Every month', year: 'Every year' } as const;
export const onDays = (p: Pick<Plan, 'day' | 'on'>) => p.on ?? [weekday(p.day)];
export const stepSays = (every: NonNullable<Plan['every']>, step = 1) => (step === 1 ? EVERY[every] : `Every ${step} ${every}s`);
// "Every Monday", "Every Mon and Wed", "Every 2 weeks on Monday"
export function everySays(p: Pick<Plan, 'day' | 'every' | 'step' | 'on'>) {
  if (!p.every) return 'Just once';
  if (p.every !== 'week') return stepSays(p.every, p.step);
  const on = onDays(p), one = (p.step ?? 1) === 1;
  if (one && on.length === 7) return EVERY.day;
  const names = and(on.map((n) => dayOfWeek(n, on.length > 1 ? 'short' : 'long')));
  return one ? `Every ${names}` : `${stepSays('week', p.step)} on ${names}`;
}
const REMIND: [number, string][] = [[0, 'When it starts'], [10, '10 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'], [1_440, '1 day before'], [2_880, '2 days before'], [10_080, '1 week before']];
const REMIND_DAY: [number, string][] = [[0, 'On the day, at 9:00'], [1_440, '1 day before'], [2_880, '2 days before'], [10_080, '1 week before']];
export const reminders = (p: Pick<Plan, 'from'>) => (p.from ? REMIND : REMIND_DAY);
const some = (n: number, of: string) => `${n} ${of}${n === 1 ? '' : 's'}`;
const before = (m: number) => (m % 10_080 === 0 ? some(m / 10_080, 'week') : m % 1_440 === 0 ? some(m / 1_440, 'day') : m % 60 === 0 ? some(m / 60, 'hour') : some(m, 'minute'));
export function remindSays(p: Pick<Plan, 'from' | 'remind' | 'also'>) { // "1 day and 2 hours before"
  const all = remindersOf(p).reverse(), early = all.filter((m) => m > 0), last = all.includes(0) ? reminders(p)[0]![1] : null;
  if (!all.length) return 'No';
  if (!early.length) return last!;
  return `${and(early.map(before))} before${last ? `, and ${last[0]!.toLowerCase()}${last.slice(1)}` : ''}`;
}
export function soon(ms: number) {
  const min = Math.round(ms / 60_000);
  return min < 1 ? 'Now' : min < 60 ? `In ${min} min` : `In ${Math.round(min / 60)} h`;
}
// One line below its name: the most useful thing
export function noteOf(e: Entry, day: string, zone: string) {
  const { p } = e, days = lasts(p);
  if (days > 1) return `Day ${daysBetween(dayAt(e.start, zone), day) + 1} of ${days}${p.place ? `, ${p.place}` : ''}`;
  return [p.to && `Until ${new Date(e.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, p.place].filter(Boolean).join(', ') || p.note?.split('\n')[0] || (p.every ? everySays(p) : '');
}

// --- while someone writes one ---

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const later = (t: string) => clock((minutes(t) + 60) % 1_440); // an hour
export const lastDay = (p: Pick<Plan, 'day' | 'from' | 'to' | 'days'>) => plusDays(p.day, length(p));
// It ends `after` days later at that time: never before it starts, and never after longer than a plan may last
export function ends(p: Plan, after: number, to: string | null): Plan {
  if (!p.from || !to) return { ...p, to: null, days: !p.from && after > 0 ? Math.min(after, PLAN.days - 1) + 1 : undefined };
  const n = Math.min(PLAN.days - 1, Math.max(after, to <= p.from ? 1 : 0));
  return { ...p, to, days: n === (to <= p.from ? 1 : 0) ? undefined : n + 1 };
}
// Another time to start: it lasts as long as before
export function starts(p: Plan, from: string): Plan {
  if (!p.from || !p.to) return { ...p, from };
  const end = minutes(from) + length(p) * 1_440 + minutes(p.to) - minutes(p.from);
  return ends({ ...p, from }, Math.floor(end / 1_440), clock(end % 1_440));
}
export const remindAll = (all: number[]): Pick<Plan, 'remind' | 'also'> => { const [remind = null, ...also] = [...new Set(all)].sort((a, b) => a - b); return { remind, also: also.length ? also : undefined }; };
// For the whole day or not: what is said about the time starts anew, and a reminder that does not go with it becomes the usual one
export function allDay(p: Plan, whole: boolean, hour: string): Plan {
  if (whole === !p.from) return p;
  const next = whole ? ends({ ...p, from: null }, length(p), null) : ends({ ...p, from: hour }, length(p), later(hour)), had = remindersOf(p), kept = had.filter((m) => reminders(next).some(([n]) => n === m));
  return { ...next, ...remindAll(kept.length || !had.length ? kept : [whole ? 1_440 : 60]) };
}
type Role = { id: string; role: string };
// Who was chosen, or nothing when that is who may anyway: then it goes along with whom the plan is for
export function editors(p: Plan, by: string, people: Role[], chosen: string[]): Plan['edit'] {
  const free = { ...p, edit: undefined }, extra = people.filter((x) => !ownsPlan(by, x.id, x.role));
  return extra.every((x) => chosen.includes(x.id) === mayEdit(free, by, x.id, x.role)) ? undefined : extra.filter((x) => chosen.includes(x.id)).map((x) => x.id);
}
// Part of a plan becomes one of its own, by whoever changes it. Its planner may still change it
export function handed(p: Plan, by: string, me: string, people: Role[]): Plan {
  const planner = people.find((x) => x.id === by);
  if (!planner || by === me || mayEdit(p, me, by, planner.role)) return p;
  return { ...p, edit: [...people.filter((x) => mayEdit(p, by, x.id, x.role)).map((x) => x.id)] };
}
// What does not belong together goes: days of the week only where it repeats by the week, and it begins on one of them
export function fit(p: Plan): Plan {
  const n = { ...p };
  if (n.every !== 'week' || (n.on?.length === 1 && n.on[0] === weekday(n.day))) n.on = undefined;
  if (!n.every || n.step === 1) n.step = undefined;
  if (n.on) while (!n.on.includes(weekday(n.day))) n.day = plusDays(n.day, 1);
  if (!n.every || (n.until && n.until < n.day)) n.until = null;
  return n;
}

// --- changing one that repeats ---

export type Change = { id: string; plan: Plan | null }[];
// `only`: this day alone. Otherwise this day and the later ones; the earlier ones stay as they were.
export function changed(id: string, old: Plan, day: string, only: boolean, next: Plan | null, fresh: string): Change {
  if (!old.every) return [{ id, plan: next }];
  if (only) return [{ id, plan: { ...old, skip: [...new Set([...(old.skip ?? []), day])].slice(-200) } }, ...(next ? [{ id: fresh, plan: { ...next, every: null, until: null, skip: undefined, step: undefined, on: undefined } }] : [])];
  if (!daysOf(old, old.day, plusDays(day, -1), 1).length) return [{ id, plan: next }]; // there are no earlier ones
  return [{ id, plan: { ...old, until: plusDays(day, -1) } }, ...(next ? [{ id: fresh, plan: next }] : [])];
}

// --- reminders of this phone's own, so that they also ring without internet ---

export const RING_MOST = 40, RING_DAYS = 60; // an iPhone keeps 64 for one app
export type Ring = { key: string; at: number; title: string; body: string; space: string; plan: string; day: string };
export function rings(spaces: { id: string; plans: Plans }[], me: string, now: number, zone: string): Ring[] {
  const out: Ring[] = [];
  for (const { id: space, plans } of spaces) {
    const mine = { ...plans, all: new Map([...plans.all].filter(([, x]) => x.p.remind !== null && (!x.p.who.length || x.p.who.includes(me)))) };
    for (const e of entries(mine, now, now + RING_DAYS * 86_400_000, zone)) {
      for (const at of remindsAt(e.p, e, zone)) {
        if (at <= now) continue;
        const when = e.p.from ? new Date(e.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null, away = daysBetween(dayAt(at, zone), dayAt(e.start, zone));
        const near = away === 0 ? (when ? `At ${when}` : 'Today') : away === 1 ? `Tomorrow${when ? ` at ${when}` : ''}` : `${dayLong(dayAt(e.start, zone), dayAt(at, zone))}${when ? ` at ${when}` : ''}`;
        const title = e.p.title, body = [near, e.p.place].filter(Boolean).join(', ');
        out.push({ key: `plan|${space}|${e.plan}|${e.day}|${at}|${title}|${body}`, at, title, body, space, plan: e.plan, day: e.day });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, RING_MOST);
}
