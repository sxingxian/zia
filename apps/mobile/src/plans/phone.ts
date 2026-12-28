// The calendars on this phone. Zia only reads them, and only while someone looks at them here
import { PermissionsAndroid, Platform } from 'react-native';
import * as Calendar from 'expo-calendar';
import type { PhoneEvent, Rule } from './bring';

export type PhoneCalendar = { id: string; name: string; from: string };
export type Read = { calendars: PhoneCalendar[]; events: PhoneEvent[]; lost: string[] }; // lost: could not be read
export type May = 'yes' | 'ask' | 'no';
export const canBring = true;
const android = Platform.OS === 'android', READ = 'android.permission.READ_CALENDAR' as const;

// On Android expo-calendar asks for writing too, which Zia does not want: so we ask for reading by ourselves
export async function mayBring(): Promise<May> {
  if (android) return (await PermissionsAndroid.check(READ)) ? 'yes' : 'ask';
  const p = await Calendar.getCalendarPermissions();
  return p.granted ? 'yes' : p.canAskAgain ? 'ask' : 'no';
}
export async function askToBring(): Promise<May> {
  if (!android) return (await Calendar.requestCalendarPermissions()).granted ? 'yes' : 'no';
  const said = await PermissionsAndroid.request(READ);
  return said === 'granted' ? 'yes' : said === 'denied' ? 'ask' : 'no';
}

const EVERY: Record<string, Rule['every']> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
const at = (d: string | Date) => new Date(d).getTime();
const nameOf = (c: { title?: string | null; name?: string | null }) => c.title || c.name || 'Calendar';
export async function readPhone(from: number, to: number, here: string): Promise<Read> {
  const all = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const got = await Promise.allSettled(all.map((c) => Calendar.listEvents([c.id], new Date(from), new Date(to)))); // one by one, so that a broken one does not hide the others
  const lost = all.filter((_, i) => got[i]!.status === 'rejected');
  if (lost.length && lost.length === all.length) throw (got[0] as PromiseRejectedResult).reason;
  const events = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : [])).flatMap((e): PhoneEvent[] => {
    if (e.status === Calendar.EventStatus.CANCELED) return [];
    const r = e.recurrenceRule, every = r && EVERY[r.frequency], whole = e.allDay, start = at(e.startDate);
    const plain = every && !((every === 'month' || every === 'year') && (r.daysOfTheWeek?.length || r.setPositions?.length)); // the second Tuesday, say. Android does not tell, but then the days do not fit (bring.ts)
    return [{
      id: e.isDetached ? `${e.id} ${at(e.originalStartDate ?? e.startDate)}` : e.id, calendar: e.calendarId, title: e.title ?? '', place: e.location ?? '', start, end: at(e.endDate),
      whole, zone: whole ? (android ? 'UTC' : here) : e.timeZone || here, // Android counts whole days in UTC
      rule: !e.isDetached && plain ? { every, step: r.interval || 1, ends: r.endDate ? at(r.endDate) : null, counted: !!r.occurrence } : null,
      says: r && !e.isDetached ? JSON.stringify(r) : '',
    }];
  });
  const used = new Set(events.map((e) => e.calendar));
  return { lost: lost.map(nameOf), calendars: all.filter((c) => used.has(c.id)).map((c) => ({ id: c.id, name: nameOf(c), from: c.source?.name ?? '' })), events };
}
