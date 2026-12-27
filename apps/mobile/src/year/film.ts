// The film of a family's year: which photos are in it, where the camera is, and what lies over the map, at every moment of it.
// Pure, tested in Node. Zia keeps no history of where people were, so a year is made of the photos they put on the map themselves.
import type { LonLat } from '@zia/shared';
import { km } from '../maps/pack.ts';

export const FILM = { wide: 1_080, high: 1_920, fps: 30 } as const; // as TikTok, Instagram and WhatsApp show it
export const LEAST = 4, MOST = 6; // photos
const HOME = 0.6; // km: a photo from this close to home is shown without its place
const GRID = 0.3; // km: whoever sees the film learns no more exactly than this where a photo was taken
const FAR = 60; // km: further than this from the others is a journey, which the map of one city can't show

export type Taken = { id: string; by: string; taken: number; text?: string; at: LonLat | null; hearts: string[] };
export type Stop = { id: string; taken: number; text?: string; at: LonLat | null };

// Children are never asked to be in public, so what they took is left out (`children`: their ids)
export const yearOf = (all: Taken[], year: number, children: Set<string>) =>
  all.filter((s) => new Date(s.taken).getFullYear() === year && !children.has(s.by)).sort((a, b) => a.taken - b.taken);

// What is chosen at first: the most loved of each part of the year, and rather another place than the same one again
export function pick(all: Taken[], most = MOST): string[] {
  if (all.length <= most) return all.map((s) => s.id);
  const out: Taken[] = [], from = all[0]!.taken, span = all.at(-1)!.taken - from || 1;
  const part = (s: Taken) => Math.min(most - 1, Math.floor(((s.taken - from) / span) * most));
  const worth = (s: Taken) => s.hearts.length + (s.text ? 1 : 0) + (s.at ? 1 : 0) - (s.at && out.some((o) => o.at && km(o.at, s.at!) < 0.5) ? 2 : 0);
  const best = (some: Taken[]) => some.reduce<Taken | undefined>((a, b) => (!a || worth(b) > worth(a) ? b : a), undefined);
  for (let i = 0; i < most; i++) { const b = best(all.filter((s) => part(s) === i)); if (b) out.push(b); }
  while (out.length < most) out.push(best(all.filter((s) => !out.includes(s)))!);
  return out.sort((a, b) => a.taken - b.taken).map((s) => s.id);
}

// A place no more exact than the grid, and none at all near home
export function blur(at: LonLat | null, home: LonLat | null): LonLat | null {
  if (!at || (home && km(at, home) < HOME)) return null;
  const y = GRID / 111.2, lat = (Math.floor(at.lat / y) + 0.5) * y, x = y / Math.cos((lat * Math.PI) / 180);
  return { lon: (Math.floor(at.lon / x) + 0.5) * x, lat };
}
export const reachable = (at: LonLat, middle: LonLat) => km(at, middle) < FAR;

// --- the camera ---

export type Shot = { x: number; y: number; distance: number; turn: number; tip: number }; // the pack's metres
export type Mark = { stop: number; x: number; y: number }; // stop -1: the opening, or how many there are: the end
export type Script = { ends: number; marks: (Mark & { from: number; to: number; distance: number })[] }; // seconds the camera is there

const OPEN = 3, END = 4, WAY = 2, RISE = 1.15, WHOLE = 30;
const NEAR = 480, HIGH = 5_200; // metres

// `middle`: of the city, where the film opens and ends, and where photos without a place are shown
export function script(stops: ({ x: number; y: number } | null)[], middle: { x: number; y: number }): Script {
  const n = stops.length, stay = Math.min(2.7, (WHOLE - OPEN - END - WAY * (n + 1)) / n), marks: Script['marks'] = [{ stop: -1, ...middle, from: 0, to: OPEN, distance: HIGH }];
  let t = OPEN;
  stops.forEach((s, i) => { t += WAY; marks.push({ stop: i, ...(s ?? middle), from: t, to: (t += stay), distance: s ? NEAR : 1_700 }); });
  t += WAY;
  marks.push({ stop: n, ...middle, from: t, to: t + END, distance: HIGH });
  return { ends: t + END, marks };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (v: number) => { const t = clamp(v); return t * t * t * (t * (t * 6 - 15) + 10); };
const ease = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function camera(s: Script, t: number): Shot {
  const i = Math.max(0, s.marks.findIndex((m) => t < m.to)), b = t >= s.ends ? s.marks.at(-1)! : s.marks[i]!, a = s.marks[s.marks.indexOf(b) - 1];
  const turn = 0.5 + t * 0.055; // it never stands still
  const close = (m: Script['marks'][number]) => m.distance * (1 - 0.1 * clamp((t - m.from) / (m.to - m.from))); // and comes a little nearer
  if (!a || t >= b.from) return { x: b.x, y: b.y, distance: close(b), turn, tip: tipOf(b.distance) };
  const w = ease((t - a.to) / (b.from - a.to)), way = flight(a.distance * 0.9, b.distance, Math.hypot(b.x - a.x, b.y - a.y)), f = way(w);
  return { x: mix(a.x, b.x, f.along), y: mix(a.y, b.y, f.along), distance: f.distance, turn, tip: mix(tipOf(a.distance), tipOf(b.distance), w) };
}
// The way up, over and down again that looks equally fast all along (van Wijk and Nuij, "Smooth and efficient zooming and panning")
function flight(from: number, to: number, far: number) {
  if (far < 1) return (k: number) => ({ along: k, distance: from * (to / from) ** k });
  const r2 = RISE * RISE, b = (end: 0 | 1) => { const w = end ? to : from, v = (to * to - from * from + (end ? -1 : 1) * r2 * r2 * far * far) / (2 * w * r2 * far); return Math.log(Math.sqrt(v * v + 1) - v); };
  const [r0, r1] = [b(0), b(1)], all = (r1 - r0) / RISE;
  return (k: number) => { const s = r0 + RISE * all * k; return { along: Math.min(1, Math.max(0, (from * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0))) / (r2 * far))), distance: (from * Math.cosh(r0)) / Math.cosh(s) }; };
}
const tipOf = (distance: number) => (distance > 3_000 ? 0.42 : 0.12);

// The year goes by like a day: the film begins in the morning and ends at night. The hour at that place
export const hour = (s: Script, t: number) => mix(7.4, 19.05, smooth(t / (s.ends - 1.5)) * 0.55 + clamp(t / (s.ends - 1.5)) * 0.45);
export const clock = (s: Script, t: number, lon: number, year: number) => Date.UTC(year, 11, 20) + (hour(s, t) - lon / 15) * 3_600_000;

// --- what lies over the map ---

export type Layer = { what: 'title' | 'photo' | 'words' | 'end' | 'shade' | 'top'; stop: number; x: number; y: number; scale: number; turn: number; see: number }; // the middle, in dots of the film

const out = (v: number) => 1 - (1 - clamp(v)) ** 3;
const spring = (v: number) => { const t = clamp(v); return t === 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(7 * t); };

export function layers(s: Script, t: number): Layer[] {
  const all: Layer[] = [], half = FILM.wide / 2, m = s.marks, last = m.at(-1)!;
  const shade = Math.max(1 - clamp((t - OPEN) / 0.7), clamp((t - last.from + 0.4) / 0.9) * 0.6) * 0.38;
  if (shade > 0) all.push({ what: 'shade', stop: -1, x: half, y: FILM.high / 2, scale: 1, turn: 0, see: shade });
  if (t < OPEN + 0.5) all.push({ what: 'title', stop: -1, x: half, y: 800 - 40 * (1 - out(t / 0.9)) - 220 * smooth((t - OPEN + 0.2) / 0.7), scale: 1, turn: 0, see: clamp(t / 0.5) * (1 - clamp((t - OPEN + 0.1) / 0.45)) });
  for (const k of m) if (k.stop >= 0 && k !== last) {
    const come = t - (k.from - 0.35), go = t - (k.to - 0.1);
    if (come < 0 || go > 0.5) continue;
    // a print grows out of its place on the map, and goes back into it
    const size = come < 0.9 ? spring(come / 0.9) : 1 - smooth(go / 0.45), side = k.stop % 2 ? 1 : -1;
    const said = clamp((come - 0.15) / 0.35) * (1 - clamp((go + 0.05) / 0.25));
    all.push({ what: 'top', stop: -1, x: half, y: 400, scale: 1, turn: 0, see: said * 0.62 });
    all.push({ what: 'photo', stop: k.stop, x: half + side * 22 * size, y: 960 + 130 * size, scale: Math.max(0.001, size), turn: side * (0.035 + 0.25 * (1 - size)), see: clamp(size * 6) });
    all.push({ what: 'words', stop: k.stop, x: half, y: 330 + 50 * (1 - out((come - 0.15) / 0.6)), scale: 1, turn: 0, see: said });
  }
  if (t > last.from - 0.3) all.push({ what: 'end', stop: last.stop, x: half, y: 860 + 40 * (1 - out((t - last.from + 0.3) / 0.9)), scale: 1, turn: 0, see: clamp((t - last.from + 0.3) / 0.6) });
  return all;
}
