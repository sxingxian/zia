// A station level by level, as OpenStreetMap knows it: which line runs above which, its platforms, and the exits. Halls and
// stairs are nowhere in the files: a station off the ground has one, but how it looks is only typical. Pure, tested in Node.
import { road } from '../bus/timetable.ts';
import { waysAt, type Mark, type Rails, type Way } from './rails.ts';

export type Side = { no: string; marks: Mark[]; kind: Way['kind']; to: string[]; ways: string[] }; // no: the platform, where the map has it; to: empty where trains end
export type Level = { kind: 'street' | 'hall' | 'plats'; high: number; rows: [Side, Side | null][]; title: string; exits: Exit[] }; // high: 0 is the street, only the order counts
export type Exit = { id: string; at: string }; // at: what is there

const and = (all: string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? ''));
const MOST = 3; // platforms beside each other that are drawn

// From the top. Null where all trains stop on the ground: nothing to take apart
export function levelsOf(r: Rails, i: number): Level[] | null {
  const by = new Map<number, Side[]>();
  for (const w of waysAt(r, i)) {
    if (w.kind === 'tram') continue;
    const at = w.stops.indexOf(i), end = at === w.stops.length - 1, high = w.deep?.[at] ?? 0, no = w.plats?.[at] ?? '';
    const loop = w.stops.length > 6 && w.stops[0] === w.stops[w.stops.length / 2], next = end ? -1 : w.stops[at + 1]!;
    const its = by.get(high) ?? [];
    if (!by.has(high)) by.set(high, its);
    // the same platform, or where nobody numbers them, the same way out of the station
    let s = its.find((o) => (no && o.no ? o.no === no && o.marks[0]!.line === w.line : nexts.get(o) === next && (o.marks[0]!.line === w.line || (next >= 0 && sameTrack(r, i, w, o.ways[0]!)))));
    if (!s) { its.push((s = { no, marks: [], kind: w.kind, to: [], ways: [] })); nexts.set(s, next); }
    if (!s.marks.some((m) => m.line === w.line)) s.marks.push({ line: w.line, no: w.no, name: w.name, colour: w.colour });
    const to = end ? '' : loop ? `By ${r.stations[next]![0]}` : r.stations[w.stops.at(-1)!]![0];
    if (to && !s.to.includes(to)) s.to.push(to);
    s.ways.push(w.id);
  }
  if (![...by.keys()].some(Boolean)) return null;
  const all = [...by].map(([high, sides]): Level => {
    const rows = inRows(sides), known = rows.flat().flatMap((s) => (s?.no ? [s.no] : [])), named = [...new Set(sides.flatMap((s) => s.marks.map((m) => m.name)))];
    const full = known.length === rows.flat().filter(Boolean).length;
    return { kind: high ? 'plats' : 'street', high, rows, exits: [], title: full && high ? `Platform${known.length > 1 ? 's' : ''} ${and([...new Set(known)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))}` : and(named) };
  });
  const exits = r.stations[i]![3].map(([id, , , at]) => ({ id, at: at ?? '' })).filter((e) => e.id);
  const street = all.find((l) => l.kind === 'street');
  if (street) Object.assign(street, { exits, title: 'Street' }); else all.push({ kind: 'street', high: 0, rows: [], title: 'Street', exits });
  for (const s of [1, -1]) if (all.some((l) => l.high * s > 0)) all.push({ kind: 'hall', high: s / 2, rows: [], title: 'Ticket hall', exits: [] });
  return all.sort((a, b) => b.high - a.high);
}
const nexts = new WeakMap<Side, number>(); // the stop after this one

// Do two lines run on the same track here? Those that only stop side by side are a platform apart
function sameTrack(r: Rails, i: number, w: Way, id: string) {
  const o = r.lines.find((l) => l.id === id)!, [a, b] = [w, o].map((l) => { const t = l.as === undefined ? l : r.lines[l.as]!; return t.road ? road(t.road) : []; }) as [ReturnType<typeof road>, ReturnType<typeof road>];
  if (a.length < 2 || b.length < 2) return false;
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
  return from(b, at.x, at.y).d < 5;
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
