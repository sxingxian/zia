// Finding a place by its name on this phone. The names come with the roads (zia-maps roads/names.py), so nothing that is
// typed leaves the phone. They are in memory only while someone looks for a place.
import type { LonLat } from '@zia/shared';

export type Row = [name: string, kind: 'a' | 's' | 'b' | 't' | 'p', where: string, lon: number, lat: number, other?: string]; // 1/100000 degree
export type Found = LonLat & { name: string; note: string; metres: number | null };
export type Names = { rows: Row[]; keys: string[]; own: number[] }; // own: how much of the key is the name itself

const fold = (s: string) => {
  const low = s.toLowerCase();
  return (/[^\x20-\x7e]/.test(low) ? low.normalize('NFD').replace(/\p{M}/gu, '') : low).replace(/['’.]/g, '').replace(/臺/g, '台').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
};
// What people write short, or say of a block of flats. Anything else that is cut short is found by its beginning
const SHORT: Record<string, string> = { rd: 'road', blvd: 'boulevard', jln: 'jalan', bt: 'bukit', upp: 'upper', nth: 'north', sth: 'south', amk: 'ang mo kio', mrt: 'station', lrt: 'station', blk: '', block: '' };

// A part at a time, so that the screen stays alive meanwhile: it works as long as the last rest took, so on a phone that is
// busy drawing the map it still gets half of the time. `part` gets what there is each time that has doubled, as a large
// country takes a while; it says whether to go on
export async function index(files: string[], rest: () => Promise<void>, part: (n: Names) => boolean = () => true): Promise<Names> {
  let told = 4_000;
  let since = Date.now();
  let work = 50; // ms
  const pause = async () => {
    const now = Date.now();
    if (now - since < work) return;
    await rest();
    since = Date.now();
    work = Math.min(2_000, Math.max(50, since - now));
  };
  const out: Names = { rows: [], keys: [], own: [] };
  for (const f of files) {
    for (const r of JSON.parse(f) as Row[]) {
      const name = ` ${fold(`${r[0]} ${r[5] ?? ''}`)}${r[1] === 't' ? ' station' : ''}`;
      out.rows.push(r); out.keys.push(`${name} ${fold(r[2])}`); out.own.push(name.length);
      if (out.rows.length % 500 === 0) await pause();
    }
    if (out.rows.length >= told) { told = out.rows.length * 2; if (!part({ ...out })) break; }
    await pause();
  }
  return out;
}

const metres = (r: Row, p: LonLat) => Math.hypot((r[3] / 1e5 - p.lon) * Math.cos((p.lat * Math.PI) / 180), r[4] / 1e5 - p.lat) * 111_195;
const SIGN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/; // Chinese and the like: no spaces between the words, so a word may begin anywhere
// With the English name too where the first one is only in Chinese: 台北101 Taipei 101
const called = (r: Row) => (r[5] && SIGN.test(r[0]) && !/[A-Za-z]{2}/.test(r[0]) ? `${r[0]} ${r[5]}` : r[0]);
const found = (r: Row, near: LonLat | null): Found => ({ name: called(r), note: r[1] === 't' ? 'Station' : r[2] || { a: 'Area', s: 'Street', b: 'Building', p: '' }[r[1]], lon: r[3] / 1e5, lat: r[4] / 1e5, metres: near && metres(r, near) });

const KEEP = 500;
// Every word has to begin a word of the place, and a number has to be that number unless it is still being typed. Those with
// all of it in the name come first, then those that have it in the address; the nearest first. What is called exactly
// that counts as nearer, most of all an area or a station: "Changi Airport" is not the noodle shop around the corner.
export function find({ rows, keys, own }: Names, typed: string, near: LonLat | null, most = 20): Found[] {
  const all = fold(typed).split(' ');
  const words = all.map((w) => SHORT[w] ?? w).join(' ').split(' ').filter(Boolean);
  if (!words.length || (words.join('').length < 2 && !SIGN.test(words[0]!))) return [];
  const whole = ` ${words.join(' ')}`;
  const parts = words.map((w, i) => (SIGN.test(w) ? w : /^\d+$/.test(w) && i < words.length - 1 ? ` ${w} ` : ` ${w}`));
  type Hit = { r: Row; exact: boolean; address: boolean; d: number };
  const order = (a: Hit, b: Hit) => +a.address - +b.address || a.d - b.d || +b.exact - +a.exact;
  let hits: Hit[] = [];
  let worst: Hit | undefined;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    let last = 0;
    for (const w of parts) {
      const at = key.indexOf(w);
      if (at < 0) { last = -1; break; }
      if (at > last) last = at;
    }
    if (last < 0) continue;
    const r = rows[i]!;
    const exact = key.startsWith(whole) && (own[i] === whole.length || (r[1] === 't' && own[i] === whole.length + ' station'.length));
    const d = near ? metres(r, near) : 0;
    const hit = { r, exact, address: last >= own[i]!, d: exact ? d * (r[1] === 'a' || r[1] === 't' ? 0.05 : 0.3) : d };
    if (worst && order(hit, worst) >= 0) continue;
    hits.push(hit);
    if (hits.length === KEEP * 4) { hits = hits.sort(order).slice(0, KEEP); worst = hits.at(-1); } // "jalan" is on every other street
  }
  hits.sort(order);
  // one place is often on the map several times: as a building, as what is in it, and as an area
  const out: Row[] = [];
  for (const { r } of hits) {
    if (out.some((o) => metres(o, { lon: r[3] / 1e5, lat: r[4] / 1e5 }) < 400 && fold(o[0]) === fold(r[0]))) continue;
    if (out.push(r) === most) break;
  }
  return out.map((r) => found(r, near));
}

// What to call a spot on the map under a finger
export function nameAt({ rows }: Names, p: LonLat): string | null {
  let best: { r: Row; d: number } | undefined;
  for (const r of rows) {
    if (r[1] === 'a' || r[1] === 's') continue; // a point in the middle of something large says little
    const d = metres(r, p);
    if (d < 80 && (!best || d < best.d)) best = { r, d };
  }
  return best ? called(best.r) : null;
}
