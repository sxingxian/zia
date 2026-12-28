import list from './countries.json';
import { km, type Look } from './pack';
import { stateAt } from './states';

type Sizes = { mb: number; light: number; flat?: number }; // light: for Light 3D; flat: for the 2D map, not yet everywhere
export type Town = Sizes & { name: string; lon: number; lat: number }; // the first download around it
export type Listed = Sizes & { code: string; name: string; towns: Town[] }; // all of it. A country, or a state of one: "US-NY"
export type Group = { group: string; name: string }; // a country whose map comes in states

export const countries: Listed[] = list.map((c) => ({
  ...c, towns: c.towns.map(([name, lon, lat, mb, light, flat]) => ({ name, lon, lat, mb, light, flat }) as Town), // the capital first
}));
export const sizeOf = (x: Sizes, look?: Look) => (look === 'light' ? x.light : look === 'flat' ? x.flat ?? 0 : x.mb) * 1e6; // bytes
export const hasFlat = (codes: string[]) => codes.every((code) => !!byCode.get(code)?.flat); // the 2D map is there for all of them
export const byCode = new Map(countries.map((c) => [c.code, c]));

// Too big for one map: these come state by state
const GROUPS: Record<string, string> = { US: 'United States' };
const ALSO: Record<string, string[]> = { US: ['us', 'usa', 'america'] }; // what else people type for it
export const groupOf = (code: string): Group | undefined => {
  const g = code.slice(0, 2);
  return code.length > 2 && GROUPS[g] ? { group: g, name: GROUPS[g] } : undefined;
};
export const statesOf = (group: string, from = countries) => from.filter((c) => groupOf(c.code)?.group === group);
// "New York, United States": where the name alone could mean somewhere else, such as Georgia
export const full = (c: { code: string; name: string }) => [c.name, groupOf(c.code)?.name].filter(Boolean).join(', ');

export const nearest = (towns: Town[], to: { lon: number; lat: number }) =>
  towns.reduce((a, b) => (km(b, to) < km(a, to) ? b : a));

// The country or state under a point on the globe: a state by its borders, a country by its nearest town. Nothing far out at sea.
export function countryAt(at: { lon: number; lat: number }) {
  const state = byCode.get(stateAt(at) ?? '');
  if (state) return state;
  // outside every state: off the coast of one, or more likely in the country next door
  const best = countries.map((c) => ({ c, d: km(nearest(c.towns, at), at) + (groupOf(c.code) ? 50 : 0) })).reduce((a, b) => (b.d < a.d ? b : a));
  return best.d < 700 ? best.c : null;
}

// Where to come down from the globe: the country in the middle, or when that one is not on the phone the nearest
// that is, no further than `within` km. Singapore is too small to hit exactly.
export function landing(at: { lon: number; lat: number }, held: Record<string, { version?: string; places: { lon: number; lat: number }[] }>, within: number) {
  const here = countryAt(at)?.code;
  if (here && held[here]?.version) return { code: here, at };
  const near = Object.entries(held).flatMap(([code, c]) => (c.version ? c.places.map((p) => ({ code, at: { lon: p.lon, lat: p.lat }, d: km(p, at) })) : []))
    .sort((a, b) => a.d - b.d)[0];
  return near && near.d < within ? { code: near.code, at: near.at } : null;
}

// The part of another country to fetch first: just over the border if that is close, otherwise its capital
export function firstTown(c: Listed, home?: { lon: number; lat: number }) {
  const near = home && nearest(c.towns, home);
  return near && km(near, home) < 60 ? near : c.towns[0]!;
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function search(q: string, from = countries) {
  const p = plain(q.trim());
  const named = from.filter((c) => plain(c.name).includes(p));
  return [...named, ...from.filter((c) => !named.includes(c) && c.towns.some((t) => plain(t.name).startsWith(p)))];
}

// The same for a list of countries: one row stands for all the states, until a state or a town in it is what they typed
export function listed(q: string, from = countries): (Listed | Group)[] {
  const p = plain(q.trim());
  const groups = Object.entries(GROUPS).map(([group, name]) => ({ group, name }))
    .filter((g) => (plain(g.name).includes(p) || ALSO[g.group]?.includes(p)) && statesOf(g.group, from).length);
  const found = p ? search(q, from) : from.filter((c) => !groupOf(c.code));
  const named = found.filter((c) => plain(c.name).includes(p));
  return [...[...named, ...groups].sort((a, b) => a.name.localeCompare(b.name)), ...found.slice(named.length)];
}

// "en-SG" -> Singapore: a first guess, always changeable
export function guess() {
  const region = Intl.DateTimeFormat().resolvedOptions().locale.match(/-([A-Z]{2})\b/)?.[1];
  return region ? byCode.get(region) : undefined;
}
