// A way over the roads: asking Valhalla for one, and what to say on it. Pure, tested in Node.
import type { BusStop, LonLat } from '@zia/shared';
import { km } from '../maps/pack.ts';

export type Mode = 'walk' | 'drive' | 'bus';
export type Turn = 'ahead' | 'left' | 'right' | 'slightLeft' | 'slightRight' | 'sharpLeft' | 'sharpRight' | 'back' | 'round' | 'stairs' | 'lift' | 'on' | 'train' | 'off' | 'end'; // on: a bus; off: either
export type Step = { turn: Turn; text: string; at: number; seconds: number; leg?: number }; // at: metres from the start; seconds: from here to the next step, without waiting; leg: in which part of a way with rides
export type Way = { mode: Mode; points: LonLat[]; at: number[]; metres: number; seconds: number; steps: Step[]; rides?: Ride[]; line?: Line }; // at: metres at each point; line: where it is drawn (beside.ts)

// Its legs are counted: 0 on foot to the first ride, 1 on it, 2 on foot to the next, and so on.
// dir, end: the direction of a bus line and its last stop; stops: from on to off, at how many metres each is, and seconds since
// getting on; wait: the usual seconds until it leaves; leaves: when it really does, as known at first; change: right where the
// ride before ends; exits: the doors of its two stations, '' where they stay inside
export type Ride = {
  cc: string; no: string; dir: number; end: string; stops: BusStop[]; at: number[]; secs: number[]; wait: number; leaves: number | null; change: boolean;
  train?: { by?: 'live' | 'by timetable'; id: string; name: string; colour: string; exits: [string, string] };
};

// Only the two ends of the way are in it, and it never leaves the phone
export const question = (mode: Mode, from: LonLat, to: LonLat, heading?: number) => JSON.stringify({
  locations: [{ lon: from.lon, lat: from.lat, ...(heading !== undefined && { heading: Math.round(heading) % 360 }) }, { lon: to.lon, lat: to.lat }],
  costing: mode === 'walk' ? 'pedestrian' : 'auto', units: 'kilometers', language: 'en-GB',
});

type Maneuver = { type: number; instruction: string; street_names?: string[]; time: number; begin_shape_index: number; end_shape_index: number };

// Null: there is no way between the two
export function parseWay(answer: string, mode: Mode): Way | null {
  const leg = (JSON.parse(answer) as { trip?: { legs?: { shape: string; maneuvers: Maneuver[] }[] } }).trip?.legs?.[0];
  if (!leg?.maneuvers?.length) return null;
  const points = decode(leg.shape);
  if (points.length < 2) return null;
  const { at } = measured(points);
  const w = { mode, points, at, metres: at.at(-1)!, seconds: leg.maneuvers.reduce((n, m) => n + m.time, 0) };
  return { ...w, steps: mode === 'walk' ? onFoot(w, leg.maneuvers) : leg.maneuvers.flatMap((m) => asIs(w, m)) };
}

// With how far along it each point is, metres
export function measured(points: LonLat[]): Line {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1]! + km(points[i - 1]!, points[i]!) * 1000);
  return { points, at };
}

// Google's encoded polyline, with six decimals
export function decode(s: string) {
  const out: LonLat[] = [];
  let i = 0;
  const next = () => {
    let [r, shift, b] = [0, 0, 0];
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << shift; shift += 5; } while (b >= 32);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  for (let [lat, lon] = [0, 0]; i < s.length;) { lat += next(); lon += next(); out.push({ lon: lon / 1e6, lat: lat / 1e6 }); }
  return out;
}

// Valhalla's maneuver types
const TURNS: Record<number, Turn> = {
  4: 'end', 5: 'end', 6: 'end', 9: 'slightRight', 10: 'right', 11: 'sharpRight', 12: 'back', 13: 'back', 14: 'sharpLeft', 15: 'left', 16: 'slightLeft', 18: 'slightRight', 19: 'slightLeft',
  20: 'slightRight', 21: 'slightLeft', 23: 'slightRight', 24: 'slightLeft', 26: 'round', 27: 'round', 37: 'slightRight', 38: 'slightLeft', 39: 'lift', 40: 'stairs', 41: 'stairs',
};
const plain = (s: string) => s.trim().replace(/\.$/, '').replace('You have arrived at your destination', 'You arrive');
export type Line = Pick<Way, 'points' | 'at'>;
// The road only changes its name: nothing to do
const asIs = (w: Line, m: Maneuver): Step[] => (m.type === 7 ? [] : [{ turn: TURNS[m.type] ?? 'ahead', text: plain(m.instruction), at: w.at[m.begin_shape_index]!, seconds: m.time }]);

// Footpaths wind about in bits of a few metres, each with its own instruction. Corners close together are told as the one
// turn they add up to, and as none when it goes on much the same way after them.
const CLOSE = 25; // metres
const SIDE = 15; // metres looked back and ahead at a corner
const NAMES: Partial<Record<Turn, string>> = { left: 'Turn left', right: 'Turn right', slightLeft: 'Keep left', slightRight: 'Keep right', sharpLeft: 'Turn sharp left', sharpRight: 'Turn sharp right', back: 'Turn back' };

function onFoot(w: Line, all: Maneuver[]): Step[] {
  const steps: Step[] = [];
  for (let i = 0; i < all.length; i++) {
    const m = all[i]!;
    const single = (x: Maneuver) => x.type >= 39 || TURNS[x.type] === 'end';
    if (single(m)) { steps.push(...asIs(w, m)); continue; }
    let last = m;
    let seconds = m.time;
    while (all[i + 1] && !single(all[i + 1]!) && w.at[last.end_shape_index]! - w.at[last.begin_shape_index]! < CLOSE) { last = all[++i]!; seconds += last.time; }
    const name = last.street_names?.[0];
    if (!steps.length) { steps.push({ turn: 'ahead', text: name ? `Walk along ${name}` : 'Start walking', at: 0, seconds }); continue; }
    const [a, b] = [w.at[m.begin_shape_index]!, w.at[last.begin_shape_index]!];
    const turn = turned(heading(point(w, a - SIDE), point(w, a)), heading(point(w, b), point(w, b + SIDE)));
    if (turn === 'ahead') steps.at(-1)!.seconds += seconds;
    else steps.push({ turn, text: `${NAMES[turn]}${name ? ` onto ${name}` : ''}`, at: a, seconds });
  }
  return steps;
}

function turned(from: number, to: number): Turn {
  const by = ((to - from + 540) % 360) - 180;
  const [size, side] = [Math.abs(by), by < 0 ? 'Left' : 'Right'] as const;
  return size < 30 ? 'ahead' : size < 55 ? `slight${side}` : size < 125 ? (side === 'Left' ? 'left' : 'right') : size < 165 ? `sharp${side}` : 'back';
}

const rad = Math.PI / 180;
export const heading = (a: LonLat, b: LonLat) => (Math.atan2((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) / rad + 360) % 360;

// The spot so many metres along the way
export function point(w: Line, metres: number): LonLat {
  const last = w.at.length - 1;
  if (metres <= 0) return w.points[0]!;
  if (metres >= w.at[last]!) return w.points[last]!;
  const i = w.at.findIndex((x) => x > metres);
  const f = (metres - w.at[i - 1]!) / (w.at[i]! - w.at[i - 1]! || 1);
  const [a, b] = [w.points[i - 1]!, w.points[i]!];
  return { lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f };
}
// A part of it, to draw
export const part = (w: Line, from: number, to: number) => [point(w, from), ...w.points.filter((_, i) => w.at[i]! > from && w.at[i]! < to), point(w, to)];

// Where on the way someone is, and how far beside it, metres. A way can pass the same spot twice, so near where they were
// before is looked at first.
// `within`: only this part of it, from and to
export function locate(w: Line, p: LonLat, before: number, good: number, [from, to] = [-1, Infinity]) {
  const near = nearest(w, p, Math.max(from, before - 60), Math.min(to, before + 250));
  return near && near.off <= good ? near : nearest(w, p, from, to)!;
}
function nearest(w: Line, p: LonLat, from: number, to: number) {
  const [kx, ky] = [Math.cos(p.lat * rad) * 111_320, 110_574];
  let best: { along: number; off: number } | null = null;
  for (let i = 1; i < w.points.length; i++) {
    if (w.at[i]! < from || w.at[i - 1]! > to) continue;
    const [a, b] = [w.points[i - 1]!, w.points[i]!];
    const [ax, ay, dx, dy] = [(a.lon - p.lon) * kx, (a.lat - p.lat) * ky, (b.lon - a.lon) * kx, (b.lat - a.lat) * ky];
    const f = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(ax + dx * f, ay + dy * f);
    if (!best || off < best.off) best = { off, along: w.at[i - 1]! + (w.at[i]! - w.at[i - 1]!) * f };
  }
  return best;
}

export const STAYS = { on: 60, off: 15 }; // metres
// The next thing to do, by its number. Getting on stays that while someone waits, and getting off until they walk away
export function nextStep(w: Way, along: number, leg = 0) {
  const i = w.steps.findIndex((s) => {
    const by = (s.leg ?? 0) - leg;
    if (s.turn === 'on' || s.turn === 'train') return by >= 0;
    if (s.turn === 'off') return by >= 0 || (by === -1 && !w.rides![leg >> 1]?.change && s.at + STAYS.off > along);
    return by >= 0 && s.at > along + 3;
  });
  return i < 0 ? w.steps.length - 1 : i;
}
// The time that is left, without waits
export function left(w: Way, along: number) {
  const n = nextStep(w, along);
  const here = w.steps[n - 1];
  const long = here ? w.steps[n]!.at - here.at : 0;
  return w.steps.slice(n).reduce((t, s) => t + s.seconds, 0) + (here && long > 0 ? here.seconds * Math.min(1, Math.max(0, (w.steps[n]!.at - along) / long)) : 0);
}

export const metres = (m: number) => (m < 995 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${m < 9_950 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} km`);
export const minutes = (s: number) => { const n = Math.max(1, Math.round(s / 60)); return n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${n % 60} min`; };
// Chinese, Japanese and Korean signs are left out of what an English voice says: "Turn left onto 忠孝東路 Zhongxiao East Road"
const SIGNS = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]+/g;
export function sayable(s: string) {
  const t = s.replace(SIGNS, ' ');
  return t === s ? s : t.replace(/\s+/g, ' ').replace(/ (onto|along|on|toward|towards|for|at)(?= ?([.,/]|$))/g, '').replace(/ (?=[.,])/g, '').trim();
}
export const spoken = (m: number) => (m < 995 ? `${m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50} metres` : `${(m / 1000).toFixed(1).replace('.0', '')} kilometres`);
