// A plan that a shortcut, an automation or another app fills in: zia://plan?title=Swim&day=monday&from=17:00. Any website can
// open such a link, so it only fills in the screen; someone has to look at it and save it. Pure, tested in Node.
import { clockTime, dayAt, day as isDay, daysBetween, plusDays, timeAt, weekday, type Plan } from '@zia/shared';
import { allDay, ends, later } from './plans.ts';

export const EXAMPLE = 'zia://plan?title=Football&day=monday&from=17:00&to=18:30&place=Sports%20hall';
// begin, finish, whole: from another Android app (modules/zia-send), in milliseconds
const KEYS = ['title', 'day', 'end', 'from', 'to', 'place', 'note', 'begin', 'finish', 'whole'] as const;
export type Said = Partial<Record<(typeof KEYS)[number], string>>;
export const saidIn = (q: Record<string, unknown>): Said => Object.fromEntries(KEYS.flatMap((k) => (typeof q[k] === 'string' && q[k] ? [[k, q[k].slice(0, 1_000)]] : [])));

// The next full hour, and one hour long
export function blank(day: string, now: number, zone: string): Plan {
  const h = day === dayAt(now, zone) ? Math.min(23, Number(timeAt(now, zone).slice(0, 2)) + 1) : 9, from = `${String(h).padStart(2, '0')}:00`;
  return { title: '', day, from, to: later(from), zone, who: [], every: null, until: null, remind: 60 };
}

const NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
function dayOf(v: string | undefined, today: string) {
  const s = v?.trim().toLowerCase() ?? '', n = NAMES.indexOf(s.slice(0, 3));
  if (s === 'today') return today;
  if (s === 'tomorrow') return plusDays(today, 1);
  if (n >= 0 && /^[a-z]+$/.test(s)) return plusDays(today, (n - weekday(today) + 7) % 7);
  return isDay.safeParse(s).success ? s : null;
}
const timeOf = (v: string | undefined) => { const s = v?.trim().padStart(5, '0'); return clockTime.safeParse(s).success ? s! : null; };
const moment = (v: string | undefined) => { const n = v ? Number(v) : NaN; return n > 0 && n < 4e12 ? n : null; };

export function filled(q: Said, now: number, zone: string): Plan {
  const today = dayAt(now, zone), begin = moment(q.begin), finish = moment(q.finish), whole = q.whole === '1', at = whole ? 'UTC' : zone; // Android writes whole days in UTC
  const over = finish !== null && begin !== null && finish > begin ? (whole ? finish - 1 : finish) : null;
  const from = begin !== null ? (whole ? null : timeAt(begin, zone)) : timeOf(q.from);
  const said = begin !== null ? dayAt(begin, at) : dayOf(q.day, today);
  const day = said ?? (from && from <= timeAt(now, zone) ? plusDays(today, 1) : today);
  const last = begin !== null ? over && dayAt(over, at) : dayOf(q.end, day), to = begin !== null ? over && !whole ? timeAt(over, zone) : null : timeOf(q.to);
  let p: Plan = { ...blank(day, now, zone), title: (q.title ?? '').trim().slice(0, 80), place: q.place?.trim().slice(0, 80) || undefined, note: q.note?.trim().slice(0, 500) || undefined };
  if (from) p = { ...p, from, to: later(from) };
  else if (said) p = allDay(p, true, p.from!);
  const days = last ? Math.max(0, daysBetween(day, last)) : 0;
  return p.from ? (from && (to || days) ? ends({ ...p, days: undefined }, days, to ?? p.to) : p) : ends(p, days, null);
}
