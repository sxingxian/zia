// How a video goes out: how much of it fits, and how small it is made. Pure, tested in Node.
import { VIDEO } from '@zia/shared';

export type Seen = { ms: number; w: number; h: number; bytes: number };
export type How = { short: number | null; rate: number | null }; // null: as it is
const ROOM = 0.95; // what is made is never exactly as large as asked for
const small = (s: Seen): How => {
  const short = Math.min(s.w, s.h) > VIDEO.short ? VIDEO.short : null;
  return !short && rateOf(s) <= 1.25 * (VIDEO.rate + VIDEO.sound) ? { short, rate: null } : { short, rate: VIDEO.rate };
};
const rateOf = (s: Seen) => (s.bytes * 8_000) / Math.max(1, s.ms);
export const sizeOf = (s: Seen, how: How, ms: number) => Math.round((ms / 8_000) * (how.rate ? how.rate + VIDEO.sound : rateOf(s)));
const fits = (s: Seen, how: How, ms: number) => sizeOf(s, how, ms) <= VIDEO.most * ROOM;
// With Zia Plus as it was taken, as long as that fits
export const howFor = (s: Seen, plus: boolean, ms: number): How => (plus && fits(s, { short: null, rate: null }, ms) ? { short: null, rate: null } : small(s));
// How much of it may be chosen at once
export const longest = (s: Seen) => { const how = small(s); return Math.min(s.ms, Math.floor((VIDEO.most * ROOM) / Math.max(1e-9, sizeOf(s, how, 1_000_000) / 1_000_000))); };

export const SHORTEST = 1_000;
export type Cut = { from: number; until: number };
// One end is moved. The other one comes along when there would be too little or too much between them
export function move(c: Cut, end: 'from' | 'until', to: number, all: number, most: number): Cut {
  const least = Math.min(SHORTEST, all), t = Math.max(0, Math.min(all, to));
  if (end === 'from') { const from = Math.min(t, all - least); return { from, until: Math.min(from + most, Math.max(from + least, c.until)) }; }
  const until = Math.max(t, least);
  return { until, from: Math.max(until - most, Math.min(until - least, c.from)) };
}
export const length = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
