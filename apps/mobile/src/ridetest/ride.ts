// The ride test: can a locked phone go from rough to exact places by itself, do they come on time, and what does
// that cost the battery? The rules and the sums are here, without a phone (test/ridetest.test.ts).
// No position is kept: only how far apart, how exact and how late they were.
import type { LonLat } from '@zia/shared';

export type Phone = { mah: number | null; level: number; charging: boolean; screen: boolean; saver: boolean; doze: boolean };
export type Mode = 'rough' | 'exact';
export type Note =
  | { k: 'begin' | 'end' | 'on' | 'off'; at: number }
  | { k: 'fail'; at: number; text: string }
  | ({ k: 'fix'; at: number; from: Mode; on: boolean; late: number; acc: number; went: number } & Phone); // at: when it reached us; on: exact places were on

export const ROUGH = 120_000;
export const EXACT = 5_000;
const SET_OFF = 150; // metres between two rough places
const GOING = 100; // metres
const STILL = 3 * 60_000;
export const LONGEST = 3 * 3_600_000; // the whole test ends by itself

export const metres = (a: LonLat, b: LonLat) => {
  const k = 111_320;
  return Math.hypot((((a.lon - b.lon + 540) % 360) - 180) * k * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * k);
};

// Says when to turn exact places on and off
export class Mover {
  private base?: LonLat & { at: number };
  step(here: LonLat & { acc: number }, on: boolean, now: number): 'on' | 'off' | null {
    const base = (this.base ??= { lon: here.lon, lat: here.lat, at: now });
    const went = metres(base, here);
    if (went > Math.max(on ? GOING : SET_OFF, here.acc)) {
      this.base = { lon: here.lon, lat: here.lat, at: now };
      return on ? null : 'on';
    }
    return on && now - base.at > STILL ? 'off' : null;
  }
}

const mid = (a: number[], q = 0.5) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))]! : null);
const r = (n: number, d = 0) => Number(n.toFixed(d));

export function sum(notes: Note[], now: number) {
  const begin = notes.find((n) => n.k === 'begin')?.at ?? now;
  const done = notes.find((n) => n.k === 'end')?.at;
  const end = done ?? now;
  const fixes = notes.filter((n) => n.k === 'fix');
  // the times exact places were on
  const times: { from: number; to: number }[] = [];
  for (const n of notes) {
    if (n.k === 'on') times.push({ from: n.at, to: end });
    if (n.k === 'off' && times.length) times.at(-1)!.to = n.at;
  }
  const rides = times.map(({ from, to }) => {
    const mine = fixes.filter((f) => f.from === 'exact' && f.at >= from && f.at <= to);
    const steps = [from, ...mine.map((f) => f.at), to];
    return {
      minutes: r((to - from) / 60_000, 1), places: mine.length, due: Math.floor((to - from) / EXACT),
      first: mine.length ? r((mine[0]!.at - from) / 1000) : null,
      gap: r(Math.max(...steps.slice(1).map((s, i) => s - steps[i]!)) / 1000), // the longest silence
      late: mine.length ? r(mid(mine.map((f) => f.late))! / 1000, 1) : null, later: mine.length ? r(mid(mine.map((f) => f.late), 0.95)! / 1000, 1) : null,
      acc: mine.length ? r(mid(mine.map((f) => f.acc))!) : null, locked: mine.filter((f) => !f.screen).length,
      // every five minutes on its own, because Android may slow an app down after a while
      each: Array.from({ length: Math.ceil((to - from) / 300_000) }, (_, i) => mine.filter((f) => Math.floor((f.at - from) / 300_000) === i).length),
    };
  });
  // what the battery lost with the screen off and no cable, with and without exact places
  const use = { rough: { mah: 0, ms: 0 }, exact: { mah: 0, ms: 0 } };
  for (let i = 1; i < fixes.length; i++) {
    const a = fixes[i - 1]!, b = fixes[i]!;
    if (a.on !== b.on || a.screen || b.screen || a.charging || b.charging || a.mah === null || b.mah === null) continue;
    const u = use[a.on ? 'exact' : 'rough'];
    u.mah += a.mah - b.mah; u.ms += b.at - a.at;
  }
  const last = fixes.findLast((f) => f.mah !== null && f.level > 0);
  const full = last ? (last.mah! / last.level) * 100 : null; // mAh when full, about
  const hour = ({ mah, ms }: { mah: number; ms: number }) => (ms < 5 * 60_000 || !full ? null : { minutes: r(ms / 60_000), mah: r(mah / (ms / 3_600_000)), percent: r((mah / (ms / 3_600_000) / full) * 100, 1) });
  const rough = fixes.filter((f) => f.from === 'rough');
  return {
    begin, done: done !== undefined, minutes: r((end - begin) / 60_000), rough: rough.length, roughLate: rough.length ? r(mid(rough.map((f) => f.late))! / 1000, 1) : null,
    rides, battery: { rough: hour(use.rough), exact: hour(use.exact), from: fixes[0]?.level ?? null, to: fixes.at(-1)?.level ?? null },
    doze: fixes.filter((f) => f.doze).length, saver: fixes.filter((f) => f.saver).length,
    fails: notes.flatMap((n) => (n.k === 'fail' ? [n.text] : [])),
  };
}
export type Sum = ReturnType<typeof sum>;

// Good: at least 9 in 10 places came, and none was silent for half a minute after the first
export const good = (x: Sum) => x.rides.some((q) => q.minutes >= 3) && x.rides.filter((q) => q.minutes >= 3).every((q) => q.places >= q.due * 0.9 && q.gap <= 30);

export const text = (x: Sum, phone: string) => [
  `Zia ride test, ${phone}`, `${x.minutes} minutes, ${x.rough} rough places, ${x.roughLate ?? '?'} s late`,
  ...x.rides.map((q, i) => `Ride ${i + 1}: ${q.minutes} min, ${q.places} of ${q.due} places (${q.locked} locked), first after ${q.first ?? '?'} s, longest silence ${q.gap} s, late ${q.late ?? '?'} s, 95%: ${q.later ?? '?'} s, exact to ${q.acc ?? '?'} m, each 5 min: ${q.each.join(' ')}`),
  ...(['rough', 'exact'] as const).map((k) => { const b = x.battery[k]; return `Battery with ${k} places: ${b ? `${b.mah} mAh an hour, ${b.percent}% (over ${b.minutes} min)` : 'too short to say'}`; }),
  `Battery ${x.battery.from ?? '?'}% to ${x.battery.to ?? '?'}%, asleep ${x.doze}, saver ${x.saver}`,
  ...(x.fails.length ? [`Failed: ${[...new Set(x.fails)].join(' | ')}`] : []),
].join('\n');
