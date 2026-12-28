// What to say about buses and stops. Pure, tested in Node.
import type { BusLine, BusStop, BusTime, LonLat, Ride, Riding } from '@zia/shared';
import { clock, plate, upper } from '../family/say.ts';
import { km } from '../maps/pack.ts';

export const STALE = 90_000; // times older than this are no longer called live
const GONE = 30_000; // a bus this long past its time has left

export function nearest(stops: BusStop[], at: LonLat, count: number, within = 1) { // km
  const box = within / 100; // a quick look in degrees first, there are thousands
  return stops
    .filter((s) => Math.abs(s.lat - at.lat) < box && Math.abs(s.lon - at.lon) < box / Math.cos((at.lat * Math.PI) / 180))
    .map((stop) => ({ stop, km: km(stop, at) }))
    .filter((s) => s.km <= within)
    .sort((a, b) => a.km - b.km)
    .slice(0, count);
}
// at an easy pace, along streets that are never straight
export const walk = (far: number) => `${Math.max(1, Math.round((far * 1.3) / 0.075))} min walk`;

export const coming = (l: BusLine, now: number) => l.times.filter((t) => t.at > now - GONE);
export const minutes = (t: Pick<BusTime, 'at'>, now: number) => Math.max(0, Math.floor((t.at - now) / 60_000));

// "14" before "14A" before "65" before "NR1"
const order = new Intl.Collator('en', { numeric: true });
export const sorted = (lines: BusLine[], now: number) => lines.filter((l) => coming(l, now).length).sort((a, b) => order.compare(plate(a.no), plate(b.no)) || order.compare(a.no, b.no));

// `planned`: from a timetable. A planned bus gets its time by the clock: minutes would promise more than is known.
export function when(l: BusLine, now: number, planned = false) {
  if (planned && !coming(l, now)[0]?.live) {
    const [one, two] = coming(l, now).map((t) => clock(t.at));
    return { first: one ?? '', then: two ? `then ${two}` : '' };
  }
  const [first, ...rest] = coming(l, now).map((t) => minutes(t, now));
  return { first: !first ? 'Now' : `${first} min`, then: rest.length ? `then ${rest.join(', ')}` : '' };
}
const LOAD = { seats: 'Seats free', standing: 'Standing room', full: 'Nearly full' } as const;
export function note(l: BusLine, now: number, planned = false) {
  const next = coming(l, now)[0];
  const says = !next ? '' : !next.live ? (planned ? 'Planned' : 'Timetable only') : planned ? 'Estimated' : next.load ? LOAD[next.load] : '';
  return plate(l.no) === l.no ? says : upper(['minibus', says.toLowerCase()].filter(Boolean).join(', '));
}
// One row at a stop: buses with one number can go to different places
export const rowOf = (l: BusLine) => `${l.no}:${l.to}:${l.says ?? ''}`;

// ---------- the next few buses, on the map ----------
const FEW = 4; // more of them would cover it
const SAME = 4 * 60_000; // how much the time of one bus may change from one answer to the next
export type Nearing = { id: string; row: string; no: string; at: number; place: LonLat; was: LonLat | null; deck: 1 | 2 }; // was: its place in the answer before
// The soonest buses to a stop, or those of one line. Only where the service says where they are: never a guess.
// It gives them no names, so `before` tells which is which: a bus keeps its id, and glides on instead of turning into the next.
export function nearing(lines: BusLine[], now: number, row: string | null, before: Nearing[] = []): Nearing[] {
  const all = lines.filter((l) => !row || rowOf(l) === row)
    .flatMap((l) => coming(l, now).flatMap((t) => (t.live && t.place ? [{ row: rowOf(l), no: l.no, at: t.at, place: t.place, deck: t.deck ?? (1 as const) }] : [])))
    .sort((a, b) => a.at - b.at).slice(0, FEW);
  const pairs = all.flatMap((b) => before.filter((o) => o.row === b.row && Math.abs(o.at - b.at) < SAME).map((o) => ({ b, o }))).sort((x, y) => Math.abs(x.o.at - x.b.at) - Math.abs(y.o.at - y.b.at));
  const ids = new Map<object, Nearing>();
  const taken = new Set<string>();
  for (const { b, o } of pairs) if (!ids.has(b) && !taken.has(o.id)) { ids.set(b, o); taken.add(o.id); }
  let n = 0;
  const fresh = (r: string) => { for (;;) { const id = `bus:${r}:${n++}`; if (!taken.has(id) && !before.some((o) => o.id === id)) return id; } };
  return all.map((b) => {
    const o = ids.get(b);
    return { id: o?.id ?? fresh(b.row), ...b, was: !o ? null : o.place.lon === b.place.lon && o.place.lat === b.place.lat ? o.was : o.place };
  });
}
export const soon = (t: Pick<BusTime, 'at'>, now: number) => (minutes(t, now) ? `${minutes(t, now)} min` : 'Now');
// Beside the stop, where nobody says where its buses are: the next three
export function atStop(lines: BusLine[], now: number, row: string | null, planned: boolean) {
  const next = lines.filter((l) => !row || rowOf(l) === row).flatMap((l) => coming(l, now).map((t) => ({ no: plate(l.no), t }))).sort((a, b) => a.t.at - b.t.at).slice(0, 3)
    .map(({ no, t }) => `${no}: ${planned && !t.live ? clock(t.at) : soon(t, now)}`);
  return next.length ? { title: next[0]!, note: next.slice(1).join(', ') } : undefined;
}
// Where a line goes, without what only helps to find the stop there
export const towards = (name: string) => name.replace(/ (Bus Terminus|Public Transport Interchange)$| \/ .*$|,? (outside|near|opposite)( to)? .*$/i, '');
export function fresh(at: number, now: number) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 10 ? 'Updated now' : s < 60 ? `Updated ${s} sec ago` : `Updated ${Math.floor(s / 60)} min ago`;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Every word typed must begin a word of the name, the road or the code
export function find(stops: BusStop[], text: string, count = 30) {
  const words = plain(text).split(' ').filter(Boolean);
  if (!words.length) return [];
  const out: BusStop[] = [];
  for (const s of stops) {
    const its = plain(`${s.code} ${s.name} ${s.road}`).split(' ');
    if (words.every((w) => its.some((i) => i.startsWith(w))) && out.push(s) === count) break;
  }
  return out;
}

// ---------- rides ----------
const QUIET = 4 * 60_000; // the phone on the bus says something every two minutes
export const heardLately = (r: Riding, now: number) => now - r.at < QUIET;
// The line under "Lena is on bus 14". `at`: the stop's name; `home`: it is near home
export function goingTo(r: Ride, at: string | undefined, home: boolean, end?: string) {
  if (!r.off) return end ? `Towards ${end}` : 'Without a stop to get off at';
  const where = home ? 'Near home' : at ? `At ${at}` : 'There';
  return r.offAt ? `${where} about ${clock(r.offAt)}` : `Going to ${home ? 'a stop near home' : at ?? 'their stop'}`;
}
// What the ride card lists, from top to bottom
export type Row = { kind: 'past' | 'next' | 'more' | 'last'; text: string; when: string };
export function rows(r: Ride, name: (code: string) => string | undefined, now: number, fresh: boolean): Row[] {
  const out: Row[] = [{ kind: 'past', text: `Got on at ${name(r.from) ?? `stop ${r.from}`}`, when: clock(r.on) }];
  const last = r.off && name(r.off);
  if (r.done) return [...out, { kind: 'last', text: `Arrived at ${name(r.next ?? '') ?? 'the stop'}`, when: clock(r.offAt ?? now) }];
  if (fresh && r.next && r.next !== r.off) {
    out.push({ kind: 'next', text: `Next: ${name(r.next) ?? `stop ${r.next}`}`, when: r.nextAt ? (r.nextAt - now < 60_000 ? 'Now' : `${Math.floor((r.nextAt - now) / 60_000)} min`) : '' });
    const between = r.left - (r.off ? 1 : 0);
    if (between > 0) out.push({ kind: 'more', text: `${between} more ${between === 1 ? 'stop' : 'stops'}`, when: '' });
  }
  if (r.off) out.push({ kind: r.next === r.off && fresh ? 'next' : 'last', text: `${r.next === r.off && fresh ? 'Next: ' : ''}${last ?? `Stop ${r.off}`}`, when: r.offAt ? clock(r.offAt) : '' });
  return out;
}
