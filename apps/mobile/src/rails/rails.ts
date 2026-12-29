// The metro and tram lines of a country: what is near, what goes where, and what to say about it. Pure, tested in Node.
import type { LonLat } from '@zia/shared';
import { road } from '../bus/timetable.ts';
import { km } from '../maps/pack.ts';
import { usual } from '../roads/rides.ts';

// zia-maps, bus/rails.py. Places in hundred-thousandths of a degree; secs: from the first stop to each. A line has a way for
// each direction and branch, all with the same `line`; as: the way whose track this one takes back; pieces: a track with holes
export type Way = {
  id: string; no: string; name: string; kind: 'metro' | 'light' | 'mono' | 'tram'; colour: string; stops: number[]; secs: number[]; line: number;
  every?: [peak: number, other: number]; from?: number; road?: string; pieces?: string[]; as?: number;
  deep?: number[]; plats?: string[]; // at each stop: how high the track lies, 0 is the ground, and the platform
};
export type Rails = { format: 1; stations: [name: string, lon: number, lat: number, exits: [id: string, lon: number, lat: number, at?: string][], codes?: string[]][]; lines: Way[] };
export type Mark = { line: number; no: string; name: string; colour: string }; // a line as its badge shows it
export type Station = LonLat & { i: number; name: string; marks: Mark[] };
export type Going = { way: Way; at: number; to: string; next: string; loop: boolean }; // at: which of its stops this is

const TIDY = new Intl.Collator('en', { numeric: true });
const KINDS = ['metro', 'light', 'mono', 'tram'];
const TRAMS = 4; // times: a tram stop counts as this much further away than a metro station
export const place = (r: Rails, i: number): LonLat => ({ lon: r.stations[i]![1] / 1e5, lat: r.stations[i]![2] / 1e5 });
const isLoop = (w: Way) => { const n = w.stops.length / 2; return n >= 3 && w.stops[0] === w.stops[n]; };
const markOf = (w: Way): Mark => ({ line: w.line, no: w.no, name: w.name, colour: w.colour });

// The ways through each station; worked out once for a file
const through = new WeakMap<Rails, Map<number, Way[]>>();
export function waysAt(r: Rails, i: number): Way[] {
  let all = through.get(r);
  if (!all) {
    through.set(r, (all = new Map()));
    for (const w of r.lines) for (const s of new Set(w.stops)) { const its = all.get(s); if (its) its.push(w); else all.set(s, [w]); }
  }
  return all.get(i) ?? [];
}
const once = (all: Way[]) => [...new Map(all.map((w) => [w.line, markOf(w)])).values()].sort((a, b) => TIDY.compare(a.no || a.name, b.no || b.name));
export const station = (r: Rails, i: number): Station => ({ i, name: r.stations[i]![0], ...place(r, i), marks: once(waysAt(r, i)) });

export function near(r: Rails, at: LonLat, count: number, within = 1.5): (Station & { km: number })[] {
  const [y, x] = [within / 100, within / 100 / Math.cos((at.lat * Math.PI) / 180)]; // a quick look in degrees first, there are thousands
  const found = r.stations.flatMap(([, lon, lat], i) => (Math.abs(lat / 1e5 - at.lat) < y && Math.abs(lon / 1e5 - at.lon) < x ? [{ i, km: km(place(r, i), at) }] : []))
    .filter((s) => s.km <= within).map((s) => ({ ...station(r, s.i), km: s.km }));
  const only = (s: Station) => waysAt(r, s.i).every((w) => w.kind === 'tram');
  const names = new Set<string>(); // the platforms of one tram stop can be two stations
  return found.sort((a, b) => a.km * (only(a) ? TRAMS : 1) - b.km * (only(b) ? TRAMS : 1)).filter((s) => !names.has(s.name) && !!names.add(s.name)).slice(0, count).sort((a, b) => a.km - b.km);
}
// The station of this name around a place: a sign of the map was tapped, or one was saved with an older file
export function same(r: Rails, at: LonLat, name?: string, within = 0.35): number | null {
  const all = near(r, at, 12, within);
  return (all.find((s) => s.name === name) ?? all[0])?.i ?? null;
}

// One row for each line: its ways to the same `says` (how often they come) stand together
export function byLine(all: Going[], says: (g: Going) => string): { way: Way; says: string; to: string }[] {
  const rows = new Map<string, { way: Way; says: string; to: string[] }>();
  for (const g of all) {
    const key = `${g.way.line} ${says(g)}`, row = rows.get(key) ?? { way: g.way, says: says(g), to: [] };
    if (!g.loop && !row.to.includes(g.to)) row.to.push(g.to);
    rows.set(key, row);
  }
  return [...rows.values()].map((r) => ({ ...r, to: !r.to.length ? 'Goes in a circle' : `To ${r.to.length > 1 ? `${r.to.slice(0, -1).join(', ')} or ` : ''}${r.to.at(-1)}` }));
}
// Where trains go from here, each way once
export function going(r: Rails, i: number): Going[] {
  const out = new Map<string, Going>();
  for (const way of waysAt(r, i)) {
    const [at, loop] = [way.stops.indexOf(i), isLoop(way)];
    if (at === way.stops.length - 1) continue; // it ends here
    const name = (s: number) => r.stations[s]![0];
    const g = { way, at, to: name(way.stops.at(-1)!), next: name(way.stops[at + 1]!), loop };
    const key = `${way.line} ${loop ? g.next : g.to}`;
    if (!out.has(key)) out.set(key, g);
  }
  return [...out.values()].sort((a, b) => TIDY.compare(a.way.no || a.way.name, b.way.no || b.way.name) || a.way.line - b.way.line);
}
// The usual minutes between two trains now; null: none run now; undefined: nobody says
export function gap(w: Way, now: Date): number | null | undefined {
  if (!w.every) return undefined;
  const wait = usual({ train: { every: w.every, from: w.from } }, now);
  return wait === null ? null : Math.round((wait * 2) / 60);
}
export const often = (minutes: number | null | undefined) => (minutes === undefined ? '' : minutes === null ? 'Not now' : `Every ${minutes} min`);
export function rhythm(w: Way) {
  if (!w.every) return '';
  const [peak, other] = w.every;
  return peak === other ? `Every ${peak} min` : `Every ${peak} min at rush hour, ${other} min otherwise`;
}

export type Entry = Mark & { kind: Way['kind']; ways: Way[] };
const groups = (ways: Way[]): Entry[] => {
  const all = new Map<number, Entry>();
  for (const w of ways) { const e = all.get(w.line); if (e) e.ways.push(w); else all.set(w.line, { ...markOf(w), kind: w.kind, ways: [w] }); }
  return [...all.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || TIDY.compare(a.no || a.name, b.no || b.name));
};
// The lines of the city around a place
export function around(r: Rails, at: LonLat, within = 25): Entry[] {
  const [y, x] = [within / 111, within / 111 / Math.cos((at.lat * Math.PI) / 180)];
  const here = r.stations.map(([, lon, lat]) => Math.abs(lat / 1e5 - at.lat) < y && Math.abs(lon / 1e5 - at.lon) < x);
  const lines = new Set(r.lines.filter((w) => w.stops.some((s) => here[s])).map((w) => w.line));
  return groups(r.lines.filter((w) => lines.has(w.line)));
}
export const entry = (r: Rails, line: number): Entry | undefined => groups(r.lines.filter((w) => w.line === line))[0];
// The stops of one way, a loop once round; minutes from `from`, for those that come after it
export function stopsOf(r: Rails, w: Way, from: number | null) {
  const loop = isLoop(w), n = loop ? w.stops.length / 2 : w.stops.length;
  const start = from === null ? -1 : w.stops.indexOf(from);
  const begin = loop && start > 0 ? start : 0;
  return Array.from({ length: n }, (_, k) => {
    const at = begin + k, here = w.stops[at]!;
    return { i: here, name: r.stations[here]![0], others: once(waysAt(r, here)).filter((m) => m.line !== w.line), here: at === start, before: start >= 0 && at < start, minutes: start < 0 || at <= start ? null : Math.max(1, Math.round((w.secs[at]! - w.secs[start]!) / 60)) };
  });
}
export function toOf(r: Rails, w: Way) {
  if (!isLoop(w)) return `To ${r.stations[w.stops.at(-1)!]![0]}`;
  return `By ${r.stations[w.stops[1]!]![0]}`;
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function search(r: Rails, text: string, at: LonLat | null, count = 12): Station[] {
  const words = plain(text).split(' ').filter(Boolean);
  if (!words.length) return [];
  const hits = r.stations.flatMap(([name], i) => { const its = plain(name).split(' '); return words.every((w) => its.some((x) => x.startsWith(w))) ? [i] : []; });
  if (at) hits.sort((a, b) => km(place(r, a), at) - km(place(r, b), at));
  const names = new Set<string>();
  return hits.filter((i) => { const { lon, lat } = place(r, i), k = `${r.stations[i]![0]} ${lon.toFixed(1)} ${lat.toFixed(1)}`; return !names.has(k) && !!names.add(k); }).slice(0, count).map((i) => station(r, i));
}

// ---------- on the map ----------
export type Track = { key: string; line: number; colour: string; points: LonLat[]; box: [west: number, south: number, east: number, north: number] };
const tracks = new WeakMap<Rails, Track[]>();
export function tracksOf(r: Rails): Track[] {
  let all = tracks.get(r);
  if (!all) {
    const drawn = new Set<string>(); // one band where trains go both ways, though each has its own track
    all = r.lines.flatMap((w, n) => {
      const parts = w.stops.slice(1).map((s, i) => `${w.line} ${Math.min(s, w.stops[i]!)} ${Math.max(s, w.stops[i]!)}`);
      if (w.as !== undefined || parts.every((k) => drawn.has(k))) return [];
      for (const k of parts) drawn.add(k);
      const lines = w.road ? [road(w.road)] : w.pieces ? w.pieces.map(road) : [w.stops.map((s) => place(r, s))];
      return lines.filter((p) => p.length > 1).map((points, k): Track => {
        const box: Track['box'] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const p of points) { box[0] = Math.min(box[0], p.lon); box[1] = Math.min(box[1], p.lat); box[2] = Math.max(box[2], p.lon); box[3] = Math.max(box[3], p.lat); }
        return { key: `${n}.${k}`, line: w.line, colour: w.colour, points, box };
      });
    });
    tracks.set(r, all);
  }
  return all;
}
export const SEEN_FROM = 60_000; // metres: from higher up the lines of a city are a blot
// Those around the middle of the screen, with some to spare, so that the map is not drawn anew with every move
// `only`: no other lines than these
export function inSight(r: Rails, at: LonLat, metres: number, only?: number[]): Track[] {
  const reach = Math.max(12, (metres / 1000) * 1.5), y = reach / 111, x = y / Math.cos((at.lat * Math.PI) / 180);
  return tracksOf(r).filter(({ line, box: [w, s, e, n] }) => (!only || only.includes(line)) && w < at.lon + x && e > at.lon - x && s < at.lat + y && n > at.lat - y);
}
// The stations to mark: those where lines meet first, and only as many as there is room for
export function dots(r: Rails, at: LonLat, metres: number, most = 160): Station[] {
  if (metres > 14_000) return [];
  const reach = (metres / 1000) * 1.2, y = reach / 111, x = y / Math.cos((at.lat * Math.PI) / 180);
  const trams = metres < 3_500;
  return r.stations.flatMap(([, lon, lat], i) => (Math.abs(lat / 1e5 - at.lat) < y && Math.abs(lon / 1e5 - at.lon) < x && (trams || waysAt(r, i).some((w) => w.kind !== 'tram')) ? [station(r, i)] : []))
    .sort((a, b) => b.marks.length - a.marks.length || a.i - b.i).slice(0, most);
}
