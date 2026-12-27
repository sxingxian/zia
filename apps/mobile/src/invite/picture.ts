// Which place the picture of an invitation shows, and that picture as a file. Pure, tested in Node.
import type { LonLat } from '@zia/shared';
import type { Town } from '../maps/countries.ts';
import { km } from '../maps/pack.ts';

export type View = { label: 'Our area' | 'Our city'; at: LonLat; distance: number };
const BESIDE = 0.6; // km: a town whose middle is this close to home would show the home in the middle
const CITY = 45; // km

// Always the middle of a town that is on every map, never a place of the family's own: whoever holds the picture learns no more
// than the town. Towns come with the most important first.
export function views(towns: Town[], home: LonLat | null): View[] {
  if (!towns.length) return [];
  const near = home ? towns.filter((t) => km(t, home) > BESIDE) : towns;
  const city = (home && near.find((t) => km(t, home) < CITY)) || near[0] || towns[0]!;
  const area = home && near.length ? near.reduce((a, b) => (km(b, home) < km(a, home) ? b : a)) : city;
  const at = (t: Town): LonLat => ({ lon: t.lon, lat: t.lat });
  const all: View[] = [{ label: 'Our city', at: at(city), distance: 1_500 }];
  if (area !== city && km(area, home!) < CITY) all.unshift({ label: 'Our area', at: at(area), distance: 850 });
  return all;
}

// Late in the afternoon there, when the light is warm: the picture is as good at midnight as at noon
export const afternoon = (lon: number, now: number) => Math.floor(now / 86_400_000) * 86_400_000 + (16 - lon / 15) * 3_600_000;

// The dots as a file every phone can open. It is made smaller as a JPEG at once
export function bmp(dots: Uint8Array, side: number) {
  const row = Math.ceil((side * 3) / 4) * 4, out = new Uint8Array(54 + row * side), v = new DataView(out.buffer);
  out.set([0x42, 0x4d]);
  v.setUint32(2, out.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, side, true); v.setInt32(22, side, true); // the lowest row comes first
  v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * side, true);
  for (let y = 0; y < side; y++) for (let x = 0, a = (side - 1 - y) * side * 4, b = 54 + y * row; x < side; x++, a += 4, b += 3) {
    out[b] = dots[a + 2]!; out[b + 1] = dots[a + 1]!; out[b + 2] = dots[a]!;
  }
  return out;
}

export const said = (name: string, link: string, now: number) =>
  `Join ${name} on Zia. The link works once, until ${new Date(now + 7 * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}: ${link}`;
