// What to say about someone on the map. Pure, tested in Node.
import type { LonLat } from '@zia/shared';
import type { Spot } from '../events/events.ts';
import { km } from '../maps/pack.ts';
import type { Person } from './family.ts';

// Hong Kong's minibus 1 is not its bus 1: in the data it is "GMB-1", and people read "minibus 1"
export const plate = (no: string) => no.replace(/^GMB-/, '');
export const byBus = (no: string) => `${plate(no) === no ? 'bus' : 'minibus'} ${plate(no)}`;
export const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export const OLD = 45 * 60_000; // then the marker turns grey: a phone that lies still says so every half hour
const MOVING = 5 * 60_000; // nobody who said so longer ago is still said to be moving
const HOME = 0.1; // km

export function ago(ms: number) {
  const min = Math.floor(ms / 60_000);
  return min < 1 ? 'Now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
}
export const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export function far(a: LonLat, b: LonLat) {
  const d = km(a, b);
  return d < 1 ? `${Math.round(d * 100) * 10} m` : `${d < 10 ? d.toFixed(1) : Math.round(d)} km`;
}
export const paused = (p: Person, now: number) => ((p.pausedUntil ?? 0) > now ? p.pausedUntil : null);
export const isOld = (p: Person, now: number) => !!p.place && now - p.place.at > OLD;
export const isHome = (p: Person, home: LonLat | null) =>
  !!home && !!p.place && km(p.place, home) < HOME + Math.min(p.place.acc, 100) / 1000;

// A word or two. `abroad`: the country's name when they are not in the one at home.
export function status(p: Person, home: Spot | null, now: number, abroad?: string) {
  const until = paused(p, now);
  if (p.sos && p.sos.ended === null && !p.sos.practice) return 'Needs help';
  if (!p.sharing) return 'Not sharing';
  if (until) return `Paused to ${clock(until)}`;
  if (p.ride && !p.ride.done) return upper(byBus(p.ride.no));
  if (!p.place) return 'No place yet';
  if (abroad) return abroad;
  if (isOld(p, now)) return ago(now - p.place.at);
  if (isHome(p, home)) return home!.event ? 'There' : 'At home';
  return p.place.moving && now - p.place.at < MOVING ? 'Moving' : ago(now - p.place.at);
}

// The same with room for a few words more
export function longStatus(p: Person, home: Spot | null, now: number, abroad?: string) {
  const short = status(p, home, now, abroad);
  if (p.sos && p.sos.ended === null && !p.sos.practice) return short;
  if (paused(p, now)) return short.replace('Paused to', 'Paused until');
  if (!p.sharing || !p.place) return short;
  if (p.ride && !p.ride.done) return `On ${byBus(p.ride.no)}${p.ride.offAt && p.ride.offAt > now ? `, off at about ${clock(p.ride.offAt)}` : ''}`;
  const since = ago(now - p.place.at);
  return short === since ? (since === 'Now' ? 'Seen just now' : `Seen ${since}`) : `${short}, ${since === 'Now' ? 'just now' : since}`;
}
// Whether and how this person is seen by their family
export const shown = (me: Person | undefined, now: number, event = false) =>
  !me ? '' : !me.sharing ? 'You’re not sharing' : paused(me, now) ? `You paused until ${clock(paused(me, now)!)}` : event ? 'Everyone here can see you' : 'Everyone can see you';
export const people = (n: number) => (n === 1 ? 'Only you' : `${n} people`);

export const nameOf = (p: { displayName: string | null }) => p.displayName ?? 'No name yet';
export const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// Which way someone is from the middle of the map, in degrees clockwise from north
export function bearing(from: LonLat, to: LonLat) {
  const r = Math.PI / 180;
  const dx = (((to.lon - from.lon + 540) % 360) - 180) * Math.cos(((from.lat + to.lat) / 2) * r);
  return (Math.atan2(dx, to.lat - from.lat) / r + 360) % 360;
}
