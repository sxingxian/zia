// Events: spaces that end by themselves (0020_events.sql). Pure, tested in Node.
import { EVENT_KEEP_MS, type LonLat, type Space } from '@zia/shared';

export const isEvent = (s: Space | undefined) => !!s?.ends;
export const isOver = (s: Space | undefined, now: number) => !!s?.ends && s.ends <= now;
export const families = (all: Space[]) => all.filter((s) => !s.ends);
// Their people only: an SOS never goes to an event
export const inFamilies = <P>(f: { spaces: Space[]; people: Record<string, P[]> }) => Object.fromEntries(families(f.spaces).map((s) => [s.id, f.people[s.id] ?? []]));
// Families first, then what is on now, then what is over
export const inOrder = (all: Space[], now: number) => {
  const at = (s: Space) => (!s.ends ? 0 : s.ends > now ? s.ends : Number.MAX_SAFE_INTEGER - s.ends);
  return [...all].sort((a, b) => at(a) - at(b));
};

// Where people of a space are looked for: at home, or at the event
export type Spot = LonLat & { event?: boolean };
export const spotOf = (s: Space): Spot | null => s.home && (s.ends ? { ...s.home, event: true } : s.home);

const DAY = 86_400_000;
const night = (now: number, days: number) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(23, 59, 0, 0); return d.getTime(); };
const SOON = 60 * 60_000; // an event of less than an hour is no choice
export const choices = (now: number) => ([['Tonight', 0], ['Tomorrow night', 1], ['In 3 days', 3], ['In a week', 7]] as const)
  .map(([title, days]) => ({ title, ends: night(now, days) })).filter((x) => x.ends - now > SOON);

const daysTo = (t: number, now: number) => Math.round((new Date(t).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / DAY);
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
export const longDate = (t: number) => `${new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(t)}`;
export function when(t: number, now: number) {
  const n = daysTo(t, now);
  return `${n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 && n < 7 ? new Date(t).toLocaleDateString('en-GB', { weekday: 'long' }) : date(t)} at ${time(t)}`;
}
export const endsSays = (s: Space, now: number) => (isOver(s, now) ? 'Over' : `Ends ${when(s.ends!, now)}`);
export const goneOn = (s: Space) => date(s.ends! + EVENT_KEEP_MS);

// The code of a link or of what someone typed: ABCD-23XYZ9 or …/join#ABCD23XYZ9
export const codeIn = (text: string) => { const t = text.slice(text.lastIndexOf('#') + 1).toUpperCase().replace(/[^0-9A-Z]/g, ''); return t.length === 10 ? t : null; };
export const said = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
