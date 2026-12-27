// The family's calendar, from everything a family keeps. Pure, tested in Node.
import { dayAt, daysBetween, daysOf, momentOf, plusDays, remindAt, timesOf, weekday, type Plan, type Time } from '@zia/shared';
import type { Shelf } from '../things/things.ts';

export type Entry = Time & { p: Plan; by: string; waiting: boolean };
export type Plans = { ready: boolean; all: Map<string, { p: Plan; by: string; waiting: boolean }> };

export function plansOf(shelf: Shelf): Plans {
  const waits = new Set(shelf.waiting.map((w) => w.id)), all: Plans['all'] = new Map();
  for (const t of shelf.things.values()) if (t.kind === 'plan' && t.data) all.set(t.id, { p: t.data, by: t.by, waiting: waits.has(t.id) });
  return { ready: shelf.ready, all };
}
const entries = (plans: Plans, from: number, to: number, zone: string): Entry[] =>
  timesOf([...plans.all].map(([id, x]) => [id, x.p] as const), from, to, zone).map((t) => ({ ...t, ...plans.all.get(t.plan)! }));

// What happens on each day, from one day to another. A plan for several days stands on each of them, whole days first.
export function byDay(plans: Plans, from: string, to: string, zone: string): Map<string, Entry[]> {
  const out = new Map<string, Entry[]>();
  for (const e of entries(plans, momentOf(from, '00:00', zone), momentOf(plusDays(to, 1), '00:00', zone), zone)) {
    const first = dayAt(e.start, zone), last = e.p.from ? first : dayAt(e.end - 1, zone);
    for (let d = first < from ? from : first; d <= last && d <= to; d = plusDays(d, 1)) if (d >= first) out.set(d, [...(out.get(d) ?? []), e]);
  }
  for (const list of out.values()) list.sort((a, b) => Number(!!a.p.from) - Number(!!b.p.from) || a.start - b.start);
  return new Map([...out].sort(([a], [b]) => (a < b ? -1 : 1)));
}
// What comes next, or goes on now, within a time
export const nextOf = (plans: Plans, now: number, within: number, zone: string) =>
  entries(plans, now, now + within, zone).find((e) => (e.p.from ? e.start > now - 15 * 60_000 : dayAt(now, zone) === dayAt(e.start, zone))) ?? null;
export const after = (p: Plan, day: string) => (p.every ? daysOf(p, plusDays(day, 1), plusDays(day, 800), 1)[0] ?? null : null);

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

const say = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00Z`).toLocaleDateString([], { ...o, timeZone: 'UTC' });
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
export const hours = (p: Pick<Plan, 'from' | 'to' | 'days'>) => (!p.from ? ((p.days ?? 1) > 1 ? `${p.days} days` : 'All day') : p.to ? `${clockOf(p.from)} to ${clockOf(p.to)}` : clockOf(p.from));
export const EVERY = { day: 'Every day', week: 'Every week', month: 'Every month', year: 'Every year' } as const;
const REMIND: [number, string][] = [[0, 'When it starts'], [10, '10 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'], [1_440, '1 day before'], [10_080, '1 week before']];
const REMIND_DAY: [number, string][] = [[0, 'On the day, at 9:00'], [1_440, '1 day before'], [2_880, '2 days before'], [10_080, '1 week before']];
export const reminders = (p: Pick<Plan, 'from'>) => (p.from ? REMIND : REMIND_DAY);
export const remindSays = (p: Pick<Plan, 'from' | 'remind'>) => (p.remind === null ? 'No' : reminders(p).find(([m]) => m === p.remind)?.[1] ?? `${p.remind} minutes before`);
export function soon(ms: number) {
  const min = Math.round(ms / 60_000);
  return min < 1 ? 'Now' : min < 60 ? `In ${min} min` : `In ${Math.round(min / 60)} h`;
}
// One line below its name: the most useful thing
export function noteOf(e: Entry, day: string, zone: string) {
  const { p } = e, days = p.from ? 1 : p.days ?? 1;
  if (days > 1) return `Day ${daysBetween(dayAt(e.start, zone), day) + 1} of ${days}${p.place ? `, ${p.place}` : ''}`;
  return [p.to && `Until ${new Date(e.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, p.place].filter(Boolean).join(', ') || p.note?.split('\n')[0] || (p.every ? EVERY[p.every] : '');
}

// --- changing one that repeats ---

export type Change = { id: string; plan: Plan | null }[];
// `only`: this day alone. Otherwise this day and the later ones; the earlier ones stay as they were.
export function changed(id: string, old: Plan, day: string, only: boolean, next: Plan | null, fresh: string): Change {
  if (!old.every) return [{ id, plan: next }];
  if (only) return [{ id, plan: { ...old, skip: [...new Set([...(old.skip ?? []), day])].slice(-200) } }, ...(next ? [{ id: fresh, plan: { ...next, every: null, until: null, skip: undefined } }] : [])];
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
      const at = remindAt(e.p, e, zone);
      if (at === null || at <= now) continue;
      const when = e.p.from ? new Date(e.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null, away = daysBetween(dayAt(at, zone), dayAt(e.start, zone));
      const near = away === 0 ? (when ? `At ${when}` : 'Today') : away === 1 ? `Tomorrow${when ? ` at ${when}` : ''}` : `${dayLong(dayAt(e.start, zone), dayAt(at, zone))}${when ? ` at ${when}` : ''}`;
      const title = e.p.title, body = [near, e.p.place].filter(Boolean).join(', ');
      out.push({ key: `plan|${space}|${e.plan}|${e.day}|${at}|${title}|${body}`, at, title, body, space, plan: e.plan, day: e.day });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, RING_MOST);
}
