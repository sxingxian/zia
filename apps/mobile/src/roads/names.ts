// Finding a place by its name on this phone. The names come with the roads (zia-maps roads/names.py), so nothing that is
// typed leaves the phone. They are in memory only while someone looks for a place.
import type { LonLat } from '@zia/shared';

// 1/100000 degree. Kind n: a street with a Chinese name and its house numbers, "200,12,-5;204,40,-6", each with how far it is from lon and lat
export type Row = [name: string, kind: 'a' | 's' | 'b' | 't' | 'p' | 'n', where: string, lon: number, lat: number, other?: string, houses?: string];
export type Found = LonLat & { name: string; note: string; metres: number | null };
export type Names = { rows: Row[]; keys: string[]; own: number[] }; // own: how much of the key is the name itself

const fold = (s: string) => {
  const low = s.toLowerCase();
  return (/[^\x20-\x7e]/.test(low) ? low.normalize('NFD').replace(/\p{M}/gu, '') : low).replace(/['’.]/g, '').replace(/臺/g, '台').replace(/([市縣區鄉鎮])(?=[^\x00-\x7f])/g, '$1 ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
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
const found = (r: Row, near: LonLat | null): Found => ({ name: called(r), note: r[1] === 't' ? 'Station' : r[2] || { a: 'Area', s: 'Street', n: 'Street', b: 'Building', p: '' }[r[1]], lon: r[3] / 1e5, lat: r[4] / 1e5, metres: near && metres(r, near) });

// The house on that side of the street whose number is the closest: the file has one in about 25 m
export function house(r: Row, no: number): Row | null {
  const side = r[6]!.split(';').map((h) => h.split(',').map(Number) as [number, number, number]).filter(([n]) => n % 2 === no % 2);
  if (!side.length || no < side[0]![0] || no > side.at(-1)![0]) return null;
  const [, x, y] = side.reduce((a, b) => (Math.abs(b[0] - no) < Math.abs(a[0] - no) ? b : a));
  return [`${r[0]}${no}號`, 'b', r[2], r[3] + x, r[4] + y, r[5]];
}
// "忠孝東路四段200號", "Zhongxiao East Road 200" and "200 Zhongxiao East Road": the number, and the words without it
function numbered(words: string[]): { no: number; words: string[] } | null {
  const text = words.join(' ');
  const m = /^(.*?)(\d{1,5})(?: ?之 ?\d+| \d+(?=號))? ?號?$/.exec(text) ?? /^()(\d{1,5}) (.+)$/.exec(text);
  const rest = m && (m[3] ?? m[1]!).split(' ').filter(Boolean);
  return m && rest?.length ? { no: Number(m[2]), words: rest } : null;
}

// Where the last of these words is in the key, -1 when one is not
function has(key: string, words: string[]) {
  let last = 0;
  for (const w of words) {
    const at = key.indexOf(w);
    if (at < 0) return -1;
    if (at > last) last = at;
  }
  return last;
}
// Is this all of its name, or all of it in one of its two languages? " 旺角 mong kok station" is called 旺角, Mong Kok and Mong Kok station
function isCalled(name: string, station: boolean, whole: string) {
  const bare = station ? name.slice(0, -' station'.length) : name;
  const tongue = (signs: boolean) => bare.split(' ').filter((w) => w && SIGN.test(w) === signs).map((w) => ` ${w}`).join('');
  return [bare, tongue(true), tongue(false)].some((n) => [whole, whole + whole].includes(n) || (station && [n, n.slice(0, n.length / 2)].some((x) => `${x} station` === whole))); // "旺角 Mong Kok" has its English name twice
}

const KEEP = 500;
// Every word has to begin a word of the place, and a number has to be that number unless it is still being typed. Those with
// all of it in the name come first, then those that have it in the address; the nearest first. What is called exactly
// that counts as nearer, most of all an area or a station: "Changi Airport" is not the noodle shop around the corner.
export function find({ rows, keys, own }: Names, typed: string, near: LonLat | null, most = 20): Found[] {
  const all = fold(typed).split(' ');
  const words = all.map((w) => SHORT[w] ?? w).join(' ').split(' ').filter(Boolean);
  if (!words.length || (words.join('').length < 2 && !SIGN.test(words[0]!))) return [];
  const whole = ` ${words.join(' ')}`;
  const begins = (list: string[]) => list.map((w, i) => (SIGN.test(w) ? w : /^\d+$/.test(w) && i < list.length - 1 ? ` ${w} ` : ` ${w}`));
  const parts = begins(words);
  const asked = numbered(words);
  const street = asked && begins(asked.words);
  const turned = asked && words.some((w) => w.endsWith('號')) ? begins([String(asked.no), ...asked.words]) : null; // 彌敦道546號 is 546 彌敦道 Nathan Road on the map of Hong Kong
  type Hit = { r: Row; exact: boolean; address: number; d: number }; // address: 0 all in the name, 1 some in the address, 2 the street without the number asked for
  const order = (a: Hit, b: Hit) => a.address - b.address || a.d - b.d || +b.exact - +a.exact;
  let hits: Hit[] = [];
  let worst: Hit | undefined;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    const inStreet = street && rows[i]![1] === 'n';
    let last = has(key, inStreet ? street : parts);
    if (last < 0 && turned && !inStreet) last = has(key, turned);
    if (last < 0) continue;
    const r = (inStreet && house(rows[i]!, asked!.no)) || rows[i]!;
    const exact = key.includes(whole) && isCalled(key.slice(0, own[i]), r[1] === 't', whole);
    const d = near ? metres(r, near) : 0;
    const hit = { r, exact, address: inStreet && r === rows[i] ? 2 : +(last >= own[i]!), d: exact ? d * (r[1] === 'a' || r[1] === 't' ? 0.05 : 0.3) : d };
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
    if (r[1] === 'a' || r[1] === 's' || r[1] === 'n') continue; // a point in the middle of something large says little
    const d = metres(r, p);
    if (d < 80 && (!best || d < best.d)) best = { r, d };
  }
  return best ? called(best.r) : null;
}
