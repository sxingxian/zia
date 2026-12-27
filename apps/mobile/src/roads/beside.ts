// Where a way is drawn. The roads on this phone are lines along their middle: drawn as they are, someone on foot would walk
// among the cars, and a car would drive on the white line. So the phone is asked what each stretch is, and the line is moved
// to the pavement, or into the lane. Only the drawing moves: finding the way back to it goes by the road itself. Pure.
import { decode, measured, type Line, type Way } from './way.ts';

type Edge = {
  begin_shape_index: number; end_shape_index: number; use: string; road_class: string; lane_count?: number; names?: string[];
  traversability: string; forward: boolean; sidewalk?: string; drive_on_right: boolean; internal_intersection?: boolean;
};
const ASKED = ['use', 'road_class', 'lane_count', 'names', 'traversability', 'forward', 'sidewalk', 'drive_on_right', 'internal_intersection', 'begin_shape_index', 'end_shape_index'];
const MOST = 16_000; // points it takes
// As a car that may go anywhere: asked as someone on foot, it does not tell which way the traffic goes
export const lanesOf = (w: Way) => (w.points.length > MOST ? null : JSON.stringify({
  shape: w.points, costing: 'auto', costing_options: { auto: { ignore_oneways: true, ignore_access: true } }, shape_match: 'walk_or_snap',
  filters: { action: 'include', attributes: ['shape', ...ASKED.map((a) => `edge.${a}`)] },
}));

const WIDTH: Record<string, number> = { motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 5, residential: 5 }; // metres, as zia-maps draws them (pipeline/geo.py: ROADS)
const LANE = 3.2;
const PAVEMENT = 2; // metres from the kerb to its middle
const ROADS = ['road', 'ramp', 'turn_channel'];
const SHORT = 15; // metres: a stretch between two alike is drawn like them
const REACH = 20; // metres around a corner in which two lines meet
const EASE = 6; // metres before and after a small step to the side
const SAME = 0.002; // how much its length may differ
const STUB = 5;
const LOOP = 60; // metres: a smaller one comes from moving the line

type P = [x: number, y: number, at: number];
type Run = { from: number; to: number; by: number | null }; // by: metres to the right; null: as before and after

// How far to the right of the middle each stretch is drawn
function shifts(mode: Way['mode'], at: number[], edges: Edge[]): Run[] {
  const long = (e: { from: number; to: number }) => at[e.to]! - at[e.from]!;
  const runs: (Run & { road: string; half: number; votes: number })[] = [];
  let before = 0; // the side of the road they are on: 1 right, -1 left
  for (const e of edges) {
    const wide = WIDTH[e.road_class];
    const both = e.traversability === 'both';
    const all = Math.max((e.lane_count ?? 1) * LANE * (both ? 2 : 1), wide ?? 0);
    const drives = e.drive_on_right ? 1 : -1;
    const span = { from: e.begin_shape_index, to: e.end_shape_index };
    let r: (typeof runs)[number];
    if (mode !== 'walk') r = { ...span, by: both && wide ? (drives * all) / 4 : 0, road: '', half: 0, votes: 0 };
    else if (!wide || !ROADS.includes(e.use)) r = { ...span, by: 0, road: '', half: 0, votes: 0 }; // a path, or a lane people walk on
    else {
      // which side has the pavement: what the map says of it, else the outer side of one half of a big road
      const said = e.sidewalk === 'left' ? -1 : e.sidewalk === 'right' ? 1 : 0;
      const along = e.forward ? 1 : -1;
      r = { ...span, by: e.internal_intersection ? null : 1, half: all / 2 + PAVEMENT, road: `${e.names?.[0]} ${both} ${e.forward}`, votes: 0 };
      r.votes = (said ? said * along * 2 : both ? 0 : drives * along) * long(r) + (both ? drives * 0.01 : 0);
    }
    runs.push(r);
  }
  // one side for the whole of a road, not to and fro
  for (let i = 0; i < runs.length;) {
    let j = i + 1;
    while (j < runs.length && runs[j]!.road === runs[i]!.road) j++;
    if (runs[i]!.road) {
      const votes = runs.slice(i, j).reduce((n, r) => n + r.votes, 0);
      const unsaid = Math.abs(votes) < 1;
      const side = unsaid && before ? before : Math.sign(votes) || 1;
      for (const r of runs.slice(i, j)) if (r.by !== null) r.by = side * r.half;
      before = side;
    } else if (runs.slice(i, j).reduce((n, r) => n + long(r), 0) > REACH) before = 0;
    i = j;
  }
  const same = (a?: Run, b?: Run) => !!a && !!b && a.by !== null && b.by !== null && Math.abs(a.by - b.by) < 0.5;
  const merge = (all: Run[]) => all.reduce<Run[]>((out, r) => { const l = out.at(-1); if (same(l, r)) l!.to = r.to; else out.push({ from: r.from, to: r.to, by: r.by }); return out; }, []);
  const open = merge(runs);
  open.forEach((r, i) => {
    const [a, b] = [open[i - 1], open.slice(i + 1).find((x) => x.by !== null)];
    if (r.by === null) r.by = a?.by ?? b?.by ?? 0;
    else if (r.by && same(a, b) && a!.by && long(r) < SHORT) r.by = a!.by;
  });
  return merge(open);
}

const gap = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const toward = (a: P, b: P, d: number): P => { const k = d / (gap(a, b) || 1); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2]]; };
function meet(a: P, b: P, c: P, d: P): P | null {
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const by = ux * vy - uy * vx;
  if (Math.abs(by) <= 0.03 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) return null; // side by side
  const [s, t] = [((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / by, ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / by];
  return s < 0 || s > 1 || t < 0 || t > 1 ? null : [a[0] + ux * s, a[1] + uy * s, a[2] + (b[2] - a[2]) * s];
}

// A line so many metres to the right of another
function moved(p: P[], by: number): P[] {
  const q = p.filter((b, i) => !i || i === p.length - 1 || gap(p[i - 1]!, b) > 1);
  if (!by) return q;
  return q.map((b, i) => {
    const [a, c] = [q[i - 1] ?? b, q[i + 1] ?? b];
    const [u, v] = [toward(a, b, 1), toward(b, c, 1)];
    let [x, y] = [u[1] - a[1] + v[1] - b[1], -(u[0] - a[0] + v[0] - b[0])];
    const l = Math.hypot(x, y) || 1;
    [x, y] = [x / l, y / l];
    const out = a === b || b === c ? 1 : 1 / Math.max(0.5, l / 2);
    return [b[0] + x * by * out, b[1] + y * by * out, b[2]];
  });
}
// So many metres off its end
function short(p: P[], d: number): P[] {
  const out = [...p];
  while (out.length > 1) {
    const [a, b] = [out.at(-2)!, out.at(-1)!];
    const l = gap(a, b);
    if (l > d) { out[out.length - 1] = [...toward(b, a, d).slice(0, 2), b[2] - ((b[2] - a[2]) * d) / l] as P; break; }
    if (out.length === 2) break;
    d -= l; out.pop();
  }
  return out;
}
const back = (p: P[]) => [...p].reverse();

// One after the other: at a corner both end where they meet, on a straight road one eases over to the other
function link(a: P[], b: P[]): P[] {
  if (a.length < 2 || b.length < 2) return [...a, ...b];
  const [one, two] = [[...a, toward(a.at(-1)!, a.at(-2)!, -REACH)], [toward(b[0]!, b[1]!, -REACH), ...b]];
  for (let i = one.length - 1, far = -REACH; i > 0 && far < REACH; far += gap(one[i]!, one[i - 1]!), i--) {
    for (let j = 1, on = -REACH; j < two.length && on < REACH; on += gap(two[j]!, two[j - 1]!), j++) {
      const x = meet(one[i - 1]!, one[i]!, two[j - 1]!, two[j]!);
      if (x) return [...one.slice(0, i), x, ...two.slice(j)];
    }
  }
  return [...short(a, EASE), ...back(short(back(b), EASE))];
}

// The line to draw: at each of its points, how far along the way it is. Null: nobody knows the roads, so it stays on them
export function beside(w: Way, answer: string): Line | null {
  const { edges, shape } = JSON.parse(answer) as { edges?: Edge[]; shape?: string };
  const was = measured(shape ? decode(shape) : []); // the same way, at times with a point more or less
  if (!edges?.length || edges[0]!.begin_shape_index !== 0 || edges.at(-1)!.end_shape_index !== was.points.length - 1 || Math.abs(was.at.at(-1)! - w.metres) > SAME * w.metres) return null;
  const o = was.points[0]!;
  const [kx, ky] = [Math.cos((was.points[was.points.length >> 1]!.lat * Math.PI) / 180) * 111_320, 110_574];
  const all = was.points.map((p, i): P => [(p.lon - o.lon) * kx, (p.lat - o.lat) * ky, (was.at[i]! * w.metres) / was.at.at(-1)!]);
  let line = shifts(w.mode, was.at, edges).map((r) => moved(all.slice(r.from, r.to + 1), r.by!)).reduce(link);
  for (let i = 0; i + 3 < line.length; i++) { // a small loop is where the inside of a bend crossed itself
    for (let j = Math.min(line.length - 2, i + 20); j > i + 1; j--) {
      const x = line[j]![2] - line[i]![2] < LOOP ? meet(line[i]!, line[i + 1]!, line[j]!, line[j + 1]!) : null;
      if (x) { line = [...line.slice(0, i + 1), x, ...line.slice(j + 1)]; break; }
    }
  }
  for (let i = 1; i + 1 < line.length;) { // and a tiny stub where it turned back
    const [a, b, c] = [line[i - 1]!, line[i]!, line[i + 1]!];
    const [u, v] = [gap(a, b), gap(b, c)];
    if (Math.min(u, v) < STUB && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < -0.7 * u * v) { line.splice(i, 1); i = Math.max(1, i - 1); } else i++;
  }
  let at = 0;
  return { points: line.map(([x, y]) => ({ lon: o.lon + x / kx, lat: o.lat + y / ky })), at: line.map((p) => (at = Math.max(at, Math.min(p[2], w.metres)))) };
}
