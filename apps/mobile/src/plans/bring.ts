// Events from the phone's own calendar as plans of the family. The phone tells every single time that something happens;
// what repeats becomes one plan again, as far as our plans can say it. Only the name, the time and the place are read:
// notes, links and guests are often private. Pure, tested in Node.
import { dayAt, daysBetween, daysOf, momentOf, PLAN, plusDays, timeAt, weekday, zoneName, type Plan } from '@zia/shared';
import { changed, type Change, type Plans } from './plans.ts';

export type Rule = { every: NonNullable<Plan['every']>; step: number; ends: number | null; counted: boolean };
export type PhoneEvent = {
  id: string; calendar: string; title: string; place: string; start: number; end: number;
  whole: boolean; zone: string; // whole: for whole days, which `zone` counts then
  rule: Rule | null; // null: once, or in a way that plans do not know
  says: string; // how it repeats in the phone's own words, to notice a change
};
export type Brought = Record<string, { ids: string[]; was: string }>; // the plans that this phone made of an event, and what the event was then
export type Found = { key: string; calendar: string; plans: Plan[]; start: number; was: string; state: 'new' | 'here' | 'moved' };

export const AHEAD = 365; // days
export const MOST = 200; // plans at once
const ODD = 60, GAPS = 20;

function short(text: string, most: number) {
  let out = '';
  for (const x of text.replace(/[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim()) { if (out.length + x.length > most) break; out += x; }
  return out.trim();
}
const placeOf = (text: string) => short(text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/\S*/gi, ' '), 80).replace(/^[\s,;|-]+|[\s,;|-]+$/g, '') || undefined; // a link to a meeting is no place, and may let people in

// One time that it happens. Null: longer than a plan can be
function once(e: PhoneEvent, here: string): Plan | null {
  const base = { title: short(e.title, 80) || 'Busy', who: [], every: null, until: null, remind: null, place: placeOf(e.place) };
  const zone = e.whole || zoneName.safeParse(e.zone).success ? e.zone : here;
  const day = dayAt(e.start, zone);
  const last = dayAt(Math.max(e.start, e.end - (e.whole ? 1 : 0)), zone), days = daysBetween(day, last) + 1; // the end of a whole day is the start of the next
  if (days > PLAN.days) return null;
  if (e.whole) return { ...base, zone: here, day, from: null, to: null, ...(days > 1 && { days }) };
  const from = timeAt(e.start, zone), to = e.end > e.start ? timeAt(e.end, zone) : null;
  return { ...base, zone, day, from, to, ...((days > 2 || (days === 2 && to! > from)) && { days }) }; // `to` before `from` says by itself that it ends on the next day
}
// The same plan on many days as one that repeats. Null: it repeats in a way that plans do not know
function fold(all: Plan[], rule: Rule, end: string): Plan | null {
  const first = all[0]!, last = all.at(-1)!.day, days = new Set(all.map((p) => p.day)), on = [...new Set(all.map((p) => weekday(p.day)))].sort();
  if (rule.step > PLAN.step || all.some((p) => p.from !== first.from || p.to !== first.to || p.days !== first.days)) return null;
  const plan: Plan = { ...first, every: rule.every, ...(rule.step > 1 && { step: rule.step }), ...(rule.every === 'week' && on.length > 1 && { on }) };
  let ends = rule.ends === null ? null : dayAt(rule.ends, first.zone);
  if (ends && ends < last) ends = last; // some phones tell the last day in another time zone
  const could = daysOf(plan, first.day, ends && ends < end ? ends : end), skip = could.filter((d) => d < last && !days.has(d));
  if (skip.length > GAPS || days.size + skip.length !== could.filter((d) => d <= last).length) return null;
  return { ...plan, until: could.at(-1)! > last ? last : ends ?? (rule.counted ? last : null), ...(skip.length && { skip }) };
}
// Monday to Friday comes as every day, too
const folded = (all: Plan[], rule: Rule, end: string) => fold(all, rule, end) ?? (rule.every === 'day' && rule.step === 1 ? fold(all, { ...rule, every: 'week' }, end) : null);

const startOf = (p: Plan, here: string) => (p.from ? momentOf(p.day, p.from, p.zone) : momentOf(p.day, '00:00', here));
const nameIn = (p: Plan) => p.title.toLowerCase();

export function find(events: PhoneEvent[], plans: Plans, brought: Brought, today: string, here: string): Found[] {
  const end = plusDays(today, AHEAD - 1), byId = new Map<string, PhoneEvent[]>(), named = new Map<string, Plan[]>(), out: Found[] = [];
  for (const e of events) byId.set(e.id, [...(byId.get(e.id) ?? []), e]);
  for (const { p } of plans.all.values()) named.set(nameIn(p), [...(named.get(nameIn(p)) ?? []), p]);
  for (const [key, all] of byId) {
    const e = all[0]!, days = new Map<string, Plan>();
    for (const x of all) { const p = once(x, here); if (p && p.day <= end) days.set(p.day + (e.rule ? '' : p.from), p); }
    const each = [...days.values()].sort((a, b) => startOf(a, here) - startOf(b, here)), first = each[0];
    if (!first) continue;
    const one = e.rule && folded(each, e.rule, end), made = one ? [one] : each.slice(0, ODD);
    // what stays the same from one day to the next, although the next time is another one by then
    const was = JSON.stringify([first.title, first.from, first.to, first.days, first.zone, first.place, e.says, e.says ? one?.every === 'week' && (one.on ?? weekday(one.day)) : first.day]);
    const known = brought[key], left = known?.ids.flatMap((id) => plans.all.get(id)?.p ?? []) ?? [];
    const gap = made.some((p) => p.skip?.some((d) => left.some((q) => daysOf(q, d, d).length))); // it was called off on a day
    const twin = () => named.get(nameIn(first))?.some((q) => !!q.from === !!first.from && daysOf(q, plusDays(first.day, -1), plusDays(first.day, 1)).some((day) => startOf({ ...q, day }, here) === startOf(first, here)));
    out.push({ key, calendar: e.calendar, plans: made, start: startOf(first, here), was: print(was), state: left.length ? (known!.was === print(was) && !gap ? 'here' : 'moved') : twin() ? 'here' : 'new' });
  }
  return out.sort((a, b) => a.start - b.start || (a.key < b.key ? -1 : 1));
}
// Enough to see that something is not the same any more, without keeping what it was
function print(text: string) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); }

// What to write for those that were chosen. One that changed takes the place of what it was, for the same people
export function bringIn(chosen: Found[], plans: Plans, brought: Brought, as: { who: string[]; remind: boolean }, today: string, id: () => string): { change: Change; brought: Brought } {
  const change: Change = [], next: Brought = Object.fromEntries(Object.entries(brought).filter(([, b]) => b.ids.some((x) => plans.all.has(x))));
  for (const f of chosen) {
    const old = f.state === 'moved' ? (brought[f.key]?.ids ?? []).flatMap((x) => { const p = plans.all.get(x)?.p; return p ? [[x, p] as const] : []; }) : [];
    for (const [x, p] of old) change.push(...changed(x, p, today, false, null, ''));
    const kept = old[0]?.[1], ids: string[] = [];
    for (const p of f.plans) {
      const remind = (kept ? kept.remind !== null : as.remind) ? (kept && !!kept.from === !!p.from ? kept.remind : p.from ? 60 : 1_440) : null;
      ids.push(id());
      change.push({ id: ids.at(-1)!, plan: { ...p, who: kept?.who ?? as.who, remind, ...(kept?.also && remind === kept.remind && { also: kept.also }), ...(kept?.edit && { edit: kept.edit }), ...(kept?.note && { note: kept.note }) } });
    }
    next[f.key] = { ids, was: f.was };
  }
  return { change, brought: next };
}
