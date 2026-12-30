// A station level by level. In Singapore we know every floor as it was built (real.ts). Elsewhere from OpenStreetMap: which line
// runs above which, its platforms, and the exits; a hall is added, as a station off the ground has one. Pure, tested in Node.
import { road } from '../bus/timetable.ts';
import { waysAt, type Mark, type Rails, type Way } from './rails.ts';
import { lookOf, type Look } from './looks.ts';
import { realFrom, type Hall, type Halls } from './halls.ts';
import { realOf, type Plan, type Plat, type Real } from './real.ts';

export type Side = { no: string; marks: Mark[]; kind: Way['kind']; to: string[]; ways: string[]; idle?: true }; // no: the platform, where it is known; to: empty where trains end; idle: built, but no train uses it
export type Level = {
  kind: 'street' | 'hall' | 'plats' | 'link'; high: number; no: string; // high: 0 is the street, only the order counts; no: what the station itself calls the floor (B1), where we know it
  rows: [Side, Side | null][]; sides: boolean[]; joined: boolean[]; // for each row: the platforms are outside, with both tracks between them; its near track is also that of the row before
  title: string; exits: Exit[]; also: string[]; ground: boolean; hall: boolean; shops: boolean; // also: what else is on this floor; ground: the street lies around it; hall: beside the platforms
  left: boolean; // trains keep to the left here
  looks: Look[]; // of each row, or of the hall
  drawn?: Hall; // the whole station as it is, where its plan is public; its floors are the levels
  plan?: Plan; // the ticket hall in its real shape, where we know it
  long?: number; // the length of the station in metres, where there is no plan
};
export type Exit = { id: string; at: string }; // at: what is there

const and = (all: string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? ''));
const LEFT = new Set(['SG', 'HK', 'MY', 'TH', 'JP', 'IN', 'GB', 'AU', 'NZ']);
const MOST = 3; // platforms beside each other that are drawn
const [OVER, BESIDE] = [3.5, 7.2]; // metres between the two tracks of a line: less, underground, and one lies over the other; up to this they lie between their platforms
const level = (l: Partial<Level> & Pick<Level, 'kind' | 'high' | 'title'>): Level => ({ no: '', rows: [], sides: [], joined: [], exits: [], also: [], ground: false, hall: false, shops: false, looks: [], left: false, ...l });

// From the top. Null where all trains stop on the ground: nothing to take apart
export function levelsOf(r: Rails, i: number, cc?: string | null, halls?: Halls | null): Level[] | null {
  const drawn = halls?.stations[r.stations[i]![0]], out = floorsOf(r, i, drawn ? realFrom(drawn) : realOf(cc, r.stations[i]![0], waysAt(r, i).map((w) => w.no)), drawn);
  if (!out) return null;
  const name = r.stations[i]![0], street = out.find((l) => l.kind === 'street' || l.ground)?.high ?? 0, first = (all: Level[]) => all.flatMap((l) => l.rows).find(Boolean)?.[0].marks[0];
  const look = (m: Mark | undefined, up: boolean) => lookOf(cc, name, m?.no ?? '', up, m?.colour ?? '#7c8791');
  out.forEach((l, n) => {
    l.left = LEFT.has(cc ?? '');
    // a hall looks like the platforms it leads to
    l.looks = l.rows.length ? l.rows.map(([s]) => look(s.marks[0], l.high > street || l.ground)) : [look(first(l.high > street ? out.slice(0, n).reverse() : l.high < street ? out.slice(n) : [...out.slice(0, n).reverse(), ...out.slice(n)]) ?? first(out), l.high >= street && !!first(out.slice(0, n)))];
  });
  return out;
}
function floorsOf(r: Rails, i: number, real?: Real, drawn?: Hall): Level[] | null {
  const exits = r.stations[i]![3].map(([id, , , at]) => ({ id, at: at ?? '' })).filter((e) => e.id);
  if (real) return asBuilt(r, i, real, exits, drawn);
  // The map says what is drawn over what, not on which floor it is: the two ways of a line are on one unless they lie over each other
  const all = waysAt(r, i).filter((w) => w.kind !== 'tram'), at = (w: Way) => w.deep?.[w.stops.indexOf(i)] ?? 0, far = new Map<number, number>(), floor = new Map<Way, number>();
  for (const line of new Set(all.map((w) => w.line))) {
    const its = all.filter((w) => w.line === line), a = its[0]!, by1 = (w: Way, n: number) => w.stops[w.stops.indexOf(i) + n] ?? NaN;
    const back = its.find((w) => by1(w, 1) === by1(a, -1) || by1(w, -1) === by1(a, 1)); // the way back
    const through = back && [a, back].every((w) => w.stops.indexOf(i) > 0 && w.stops.indexOf(i) < w.stops.length - 1), d = back ? apart(r, i, a, back.id) : null;
    if (d !== null) far.set(line, d);
    const high = its.map(at).reduce((x, y) => (Math.abs(y) < Math.abs(x) ? y : x)), highs = (o: number) => [...new Set(all.filter((w) => w.line === o).map(at))].sort().join();
    // over each other: no track to measure, or two lines that change places on two floors, or the tracks say so
    const over = high < 0 && (d === null || (highs(line).includes(',') && all.some((w) => w.line !== line && highs(w.line) === highs(line))) || (!!through && d > 0.3 && d < OVER));
    for (const w of its) floor.set(w, !over ? high : d === null || its.some((o) => at(o) !== at(w)) ? at(w) : high - (by1(w, 1) === by1(a, 1) ? 0 : 1));
  }
  const by = new Map<number, Side[]>();
  for (const w of all) {
    const high = floor.get(w)!, its = by.get(high) ?? [];
    if (!by.has(high)) by.set(high, its);
    put(r, i, w, its);
  }
  if (![...by.keys()].some(Boolean)) return null;
  const out = [...by].map(([high, sides]): Level => {
    const rows = inRows(sides), known = rows.flat().flatMap((s) => (s?.no ? [s.no] : [])), named = [...new Set(sides.flatMap((s) => s.marks.map((m) => m.name)))];
    const full = known.length === rows.flat().filter(Boolean).length;
    return level({ kind: 'plats', high, rows, ground: !high, exits: high ? [] : exits, joined: rows.map(() => false), title: full ? platforms(known) : and(named),
      sides: rows.map(([a, b]) => !!b && a.marks[0]!.line === b.marks[0]!.line && (far.get(a.marks[0]!.line) ?? 0) > 2.5 && far.get(a.marks[0]!.line)! < BESIDE) });
  });
  if (!by.has(0)) out.push(level({ kind: 'street', high: 0, title: 'Street', exits }));
  for (const s of [1, -1]) if (out.some((l) => l.high * s > 0)) out.push(level({ kind: 'hall', high: s / 2, title: 'Ticket hall' }));
  return out.sort((a, b) => b.high - a.high);
}
const platforms = (all: string[]) => `Platform${all.length > 1 ? 's' : ''} ${and([...new Set(all)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))}`;

// One more way of the trains here: on the platform it shares, or on one of its own
function put(r: Rails, i: number, w: Way, its: Side[]) {
  const at = w.stops.indexOf(i), end = at === w.stops.length - 1, no = w.plats?.[at] ?? '', next = end ? -1 : w.stops[at + 1]!;
  // the same platform, or where nobody numbers them, the same way out of the station
  let s = its.find((o) => (no && o.no ? o.no === no && o.marks[0]!.line === w.line : nexts.get(o) === next && (o.marks[0]!.line === w.line || (next >= 0 && (apart(r, i, w, o.ways[0]!) ?? 9) < 5))));
  if (!s) { its.push((s = { no, marks: [], kind: w.kind, to: [], ways: [] })); nexts.set(s, next); }
  join(r, w, at, s);
}
function join(r: Rails, w: Way, at: number, s: Side) {
  const end = at === w.stops.length - 1, loop = w.stops.length > 6 && w.stops[0] === w.stops[w.stops.length / 2];
  if (!s.marks.some((m) => m.line === w.line)) s.marks.push({ line: w.line, no: w.no, name: w.name, colour: w.colour });
  const to = end ? '' : loop ? `By ${r.stations[w.stops[at + 1]!]![0]}` : r.stations[w.stops.at(-1)!]![0];
  if (to && !s.to.includes(to)) s.to.push(to);
  s.ways.push(w.id);
}

// A station whose floors we know (real.ts): only the trains come from the map
function asBuilt(r: Rails, i: number, real: Real, exits: Exit[], drawn?: Hall): Level[] {
  const street = real.floors.findIndex((f) => f.street), name = (n: number) => r.stations[n]![0];
  const ways = waysAt(r, i).flatMap((w) => w.stops.flatMap((s, at) => (s === i && !(at && w.stops[0] === w.stops[w.stops.length / 2] && at >= w.stops.length / 2) ? [{ w, at }] : []))); // some come by twice
  const plats = real.floors.flatMap((f) => (f.rows ?? []).flatMap((x) => x.at)).filter((p): p is Plat => !!p), made = new Map<Plat, Side>();
  const ahead = (w: Way, at: number, [, , ...to]: Plat) => Math.min(...to.map((t) => { const n = w.stops.findIndex((s, q) => q > at && name(s) === t); return n < 0 ? Infinity : n - at; }));
  for (const p of plats) {
    const w = ways.find((x) => x.w.no === p[1])?.w ?? r.lines.find((x) => x.no === p[1]);
    if (w) made.set(p, { no: p[0], marks: [{ line: w.line, no: w.no, name: w.name, colour: w.colour }], kind: w.kind, to: [], ways: [], ...(p.length < 3 && { idle: true as const }) });
  }
  for (const { w, at } of ways) { // to the platform whose next big stop comes first; a last stop has two that are the same
    const mine = plats.filter((p) => p[1] === w.no && made.has(p)), best = Math.min(...mine.map((p) => ahead(w, at, p)));
    for (const p of mine) if (best < Infinity ? ahead(w, at, p) === best : p[2] === '') join(r, w, at, made.get(p)!); // else trains end there
  }
  for (const { w, at } of ways) if (at < w.stops.length - 1 && ![...made.values()].some((s) => s.ways.includes(w.id))) { // its last stop comes before the one on the sign
    const p = plats.find((x) => x[1] === w.no && x[2] && !made.get(x)?.ways.length);
    if (p) join(r, w, at, made.get(p)!);
  }
  if (drawn) for (const s of made.values()) if (!s.ways.length) s.idle = true; // a platform for special days
  for (const [p, s] of made) if (!s.to.length && p[2]) s.to.push(...p.slice(2)); // the map lacks this way: what the sign says
  return real.floors.map((f, n): Level => {
    const rows = (f.rows ?? []).flatMap((x) => { const [a, b] = x.at.map((p) => (p ? made.get(p) ?? null : null)); return a || b ? [{ ...x, at: [a ?? b!, a ? b ?? null : null] as [Side, Side | null] }] : []; }).slice(0, drawn ? undefined : MOST);
    const hall = f.hall ? (f.hall === '1' ? 'Ticket hall' : f.hall.includes('|') ? 'Ticket halls' : `${f.hall} ticket hall`) : '', used = rows.flatMap((x) => x.at).flatMap((s) => (s && !s.idle ? [s.no] : []));
    const plan = [real.plan, real.under].find((p) => p?.no === f.no), has = [...(rows.length ? [platforms(used)] : []), ...(hall ? [hall] : []), ...(f.street ? [real.plan?.inside ? 'Arrival halls' : 'Street'] : []), ...(f.also ?? [])];
    return level({ kind: rows.length ? 'plats' : hall ? 'hall' : f.street ? 'street' : 'link', high: street - n, no: f.no, rows: rows.map((x) => x.at), sides: rows.map((x) => !!x.side), joined: rows.map((x, q) => !!x.joined && q > 0), title: has[0]!, also: has.slice(1),
      ground: !!f.street, hall: !!hall && !!rows.length, shops: !!f.shops, exits: f.street ? exits : [], ...(plan && { plan }), ...(real.long && { long: real.long }), ...(drawn && { drawn }) });
  });
}
const nexts = new WeakMap<Side, number>(); // the stop after this one

// How far the tracks of two ways are from each other here, in metres; null where the map has no track
function apart(r: Rails, i: number, w: Way, id: string) {
  const o = r.lines.find((l) => l.id === id)!, [a, b] = [w, o].map((l) => { const t = l.as === undefined ? l : r.lines[l.as]!; return t.road ? road(t.road) : []; }) as [ReturnType<typeof road>, ReturnType<typeof road>];
  if (a.length < 2 || b.length < 2) return null;
  const [, lon, lat] = r.stations[i]!, k = Math.cos((lat / 1e5) * (Math.PI / 180)) * 111_320;
  const from = (t: typeof a, x: number, y: number) => { // the nearest place on a track, in metres from (x, y)
    let best = { d: Infinity, x: 0, y: 0 };
    for (let n = 1; n < t.length; n++) {
      const [ax, ay, bx, by] = [(t[n - 1]!.lon - lon / 1e5) * k - x, (t[n - 1]!.lat - lat / 1e5) * 111_320 - y, (t[n]!.lon - lon / 1e5) * k - x, (t[n]!.lat - lat / 1e5) * 111_320 - y];
      const [dx, dy] = [bx - ax, by - ay], u = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + u * dx, ay + u * dy);
      if (d < best.d) best = { d, x: x + ax + u * dx, y: y + ay + u * dy };
    }
    return best;
  };
  const at = from(a, 0, 0);
  return from(b, at.x, at.y).d;
}

// Which platforms share an island: the two ways of a line, or two lines that each go one way here
function inRows(sides: Side[]): Level['rows'] {
  const lines = new Map<number, Side[]>(), out: Level['rows'] = [], alone: Side[] = [];
  for (const s of sides) lines.set(s.marks[0]!.line, [...(lines.get(s.marks[0]!.line) ?? []), s]);
  for (const its of lines.values()) {
    const going = its.filter((s) => s.to.length), ends = its.filter((s) => !s.to.length && s.no && !going.some((g) => g.no === s.no)); // where trains end is worth a side only if it has a platform of its own
    const [a, b, ...more] = [...going, ...ends].length ? [...going, ...ends] : its;
    if (!b) { alone.push(a!); continue; }
    for (const s of more) { a!.to.push(...s.to.filter((t) => !a!.to.includes(t) && !b.to.includes(t))); a!.ways.push(...s.ways); } // a branch
    out.push([a!, b]);
  }
  while (alone.length) out.push([alone.shift()!, alone.shift() ?? null]);
  return out.slice(0, MOST);
}
