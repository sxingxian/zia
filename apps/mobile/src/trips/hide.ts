// What a link to a trip leaves out: the last part near a home. Whoever has the link is not in the family, and it can be
// passed on. Worked out on this phone, so our server never gets those places either.
import { encodeLine, type LonLat } from '@zia/shared';

export type Circle = LonLat & { r: number };
export const RADIUS = 300; // metres
const ASIDE = 120; // the middle is not the home itself, or a few trips from different sides would give it away
const LETTERS = 5_900; // of a way (shared/trips.ts)

const LAT = 110_574, kx = (lat: number) => Math.cos((lat * Math.PI) / 180) * 111_320;
export const away = (a: LonLat, b: LonLat) => Math.hypot((a.lon - b.lon) * kx(a.lat), (a.lat - b.lat) * LAT);

// `seed`: something only the family knows, and always the same for this home, so that every trip hides the same circle
export function around(home: LonLat, seed: string): Circle {
  let h = 2_166_136_261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16_777_619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2_246_822_507) >>> 0; h = (h ^ (h >>> 13)) >>> 0;
  const turn = ((h & 0xffff) / 0x10000) * 2 * Math.PI, far = Math.sqrt((h >>> 16) / 0x10000) * ASIDE;
  return { lon: home.lon + (Math.cos(turn) * far) / kx(home.lat), lat: home.lat + (Math.sin(turn) * far) / LAT, r: RADIUS };
}
export const inside = (p: LonLat, hidden: Circle[]) => hidden.some((c) => away(c, p) < c.r);

// What is left of the way, from where it may be shown until it goes into hiding again
export function open(way: LonLat[], hidden: Circle[]): LonLat[] {
  const from = way.findIndex((p) => !inside(p, hidden));
  if (from < 0) return [];
  const to = way.findIndex((p, i) => i > from && inside(p, hidden));
  return way.slice(from, to < 0 ? undefined : to);
}

// As text, with fewer bends when it would be too long
export function drawn(way: LonLat[]): string {
  if (way.length < 2) return '';
  for (let loose = 4; ; loose *= 2) { const text = encodeLine(fewer(way, loose)); if (text.length <= LETTERS) return text; }
}
// Douglas and Peucker: only the bends that lie further than so many metres beside the straight line
function fewer(way: LonLat[], loose: number) {
  const keep = new Set([0, way.length - 1]), todo: [number, number][] = [[0, way.length - 1]];
  for (let job = todo.pop(); job; job = todo.pop()) {
    const [a, b] = [way[job[0]]!, way[job[1]]!], k = kx(a.lat);
    const [dx, dy] = [(b.lon - a.lon) * k, (b.lat - a.lat) * LAT], long = dx * dx + dy * dy || 1;
    let [most, at] = [loose, 0];
    for (let i = job[0] + 1; i < job[1]; i++) {
      const [px, py] = [(way[i]!.lon - a.lon) * k, (way[i]!.lat - a.lat) * LAT], f = Math.min(1, Math.max(0, (px * dx + py * dy) / long));
      const off = Math.hypot(px - dx * f, py - dy * f);
      if (off > most) [most, at] = [off, i];
    }
    if (at) { keep.add(at); todo.push([job[0], at], [at, job[1]]); }
  }
  return way.filter((_, i) => keep.has(i));
}
