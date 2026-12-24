import list from './countries.json';
import { km } from './pack';

export type Town = { name: string; lon: number; lat: number; mb: number }; // mb: first download around it
export type Listed = { code: string; name: string; mb: number; towns: Town[] }; // mb: the whole country

export const countries: Listed[] = list.map((c) => ({
  ...c, towns: c.towns.map(([name, lon, lat, mb]) => ({ name, lon, lat, mb }) as Town), // the capital first
}));
export const byCode = new Map(countries.map((c) => [c.code, c]));

export const nearest = (towns: Town[], to: { lon: number; lat: number }) =>
  towns.reduce((a, b) => (km(b, to) < km(a, to) ? b : a));

// The country under a point on the globe, by its nearest town. Nothing far out at sea.
export function countryAt(at: { lon: number; lat: number }) {
  const best = countries.map((c) => ({ c, d: km(nearest(c.towns, at), at) })).reduce((a, b) => (b.d < a.d ? b : a));
  return best.d < 700 ? best.c : null;
}

// The part of another country to fetch first: just over the border if that is close, otherwise its capital
export function firstTown(c: Listed, home?: Town) {
  const near = home && nearest(c.towns, home);
  return near && km(near, home) < 60 ? near : c.towns[0]!;
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function search(q: string, from = countries) {
  const p = plain(q.trim());
  return from.filter((c) => plain(c.name).includes(p) || c.towns.some((t) => plain(t.name).startsWith(p)));
}

// "en-SG" -> Singapore: a first guess, always changeable
export function guess() {
  const region = Intl.DateTimeFormat().resolvedOptions().locale.match(/-([A-Z]{2})\b/)?.[1];
  return region ? byCode.get(region) : undefined;
}
