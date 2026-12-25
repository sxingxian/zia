// What Superior Niko may hear about a family (rules of the link: 0011_superior_niko.sql). Zia works the words out here:
// home or not, a rounded distance from home and how old that is. Coordinates, streets and past places never leave.
import type { Live, LonLat, NikoPerson } from '@zia/shared';

const MIN = 60_000, HOME_M = 150;
const rad = (d: number) => (d * Math.PI) / 180;
export function metres(a: LonLat, b: LonLat) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type Who = { id: string; name: string | null; me: boolean };
export function inWords({ id, name, me }: Who, live: Live | undefined, home: LonLat | null, now = Date.now()): NikoPerson {
  const p = { id, name: name ?? 'Someone', me };
  if (!live?.sharing) return { ...p, state: 'off' };
  if (live.pausedUntil && live.pausedUntil > now) return { ...p, state: 'paused', until: live.pausedUntil };
  const r = live.ride && !live.ride.done ? { ride: { no: live.ride.no, left: live.ride.left, offAt: live.ride.offAt } } : {};
  if (!live.place) return { ...p, state: 'unknown', ...r };
  const { place } = live, seen = { ago: Math.max(0, Math.floor((now - place.at) / MIN)), moving: place.moving };
  if (!home) return { ...p, state: 'no_home', ...seen, ...r };
  const m = metres(place, home);
  if (m <= HOME_M + Math.min(place.acc, HOME_M)) return { ...p, state: 'home', ago: seen.ago };
  // Rounded, so that a few answers can't be put together into a place: 0 is "less than 1 km".
  const km = m < 1000 ? 0 : m < 20_000 ? Math.round(m / 1000) : Math.round(m / 10_000) * 10;
  return { ...p, state: 'out', km, ...seen, ...r };
}

const said = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
/** The people a name could mean: the whole name, or else its first word. */
export function named<T extends { name: string | null }>(people: T[], who: string): T[] {
  const w = said(who), all = people.filter((p) => w && said(p.name ?? '') === w);
  return all.length ? all : people.filter((p) => w && said(p.name ?? '').split(' ')[0] === w);
}
