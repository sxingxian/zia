// A station to look into: its levels one above the other, each with what one finds there. Which platforms are on which level, if
// they are in the middle or at the sides, and what they look like comes from levels.ts and looks.ts; where stairs, gates and lifts stand is typical.
// Metres; x along the tracks, z across them.
import * as THREE from 'three/webgpu';
import { inkOn } from '../map/labels.ts';
import { drawFloor } from './drawn.ts';
import { pts, reach } from './halls.ts';
import { canWrite, contact, Kit, looks, plate, slab, wide, type Hole, type Looks } from './kit.ts';
import type { Exit, Level, Side } from './levels.ts';
import type { Look } from './looks.ts';

const SLIM = 23.4, STREET = 34; // the width of a platform with its tracks; of a street
const PLAT = 6.15, TRACK = 7.95; // half a platform; from its middle to a track
const PAIR = 1.95, BESIDE = 15, YARD = 7; // where the platforms are outside: from the middle to a track; a hall beside platforms; the street around a hall on the ground
const CARS: Record<string, number> = { NS: 6, EW: 6, NE: 6, CC: 3, DT: 3, TE: 4 }; // how many a train has
const CAR = 22.4, BED = -1.15;
const RISE = Math.tan(Math.PI / 6);
const SKIN = { white: '#f1eee8', wall: '#dcd8cf', stone: '#cbc6bc', cut: '#6d6861', dark: '#33363b', black: '#17181b', steel: '#b9bdc2', rubber: '#24262a', step: '#6f7378', glass: '#d3e8ec', yellow: '#efb91c', sheet: '#c3c7c8', shell: '#e2dfd6', hall: '#d6d0c5', plat: '#c6c4bf', bed: '#77736d', rail: '#8f8981',
  road: '#4d4f54', path: '#c6b9a6', soil: '#9a7452', bark: '#7a5c44', leaf: '#5f9150', leaf2: '#7aa85a', grass: '#7fa35c', wood: '#b98a5a', lamp: '#fff3df', screen: '#3fb3c4', shop: '#ffd9a0', teal: '#0e8f79', red: '#c8433c', blue: '#3b6fa8', night: '#23282d', board: '#17384d' };
const SHOPS = ['Coffee', 'Books', 'Bakery', 'Flowers'];

export type Train = { side: Side; root: THREE.Group; own: THREE.Material[]; e: number; way: 1 | -1; far: number; to?: [x: number, z: number] }; // to: which way it goes, where that is not along x
type Steps = { mesh: THREE.InstancedMesh; x0: number; y0: number; x1: number; y1: number; z: number; up: boolean };
export type Floor = { level: Level; root: THREE.Group; y: number; half: number; walls: { root: THREE.Group; x: number; z: number; far?: number }[]; trains: Train[]; steps: Steps[]; pit: THREE.Group; roof: THREE.Group; view: View }; // the roof, away while one looks at this level alone
type View = { x: number; z: number; w: number; d: number }; // what of it one wants to see: its middle and size
export type Model = { root: THREE.Group; floors: Floor[]; long: number; view: View; top: number; foot: number; half: number; step(t: number, where: (s: Side) => number | null): void; // t in seconds; where a train is on its way through, -1 to 1
   seen(camera: THREE.Vector3, on: number): void; dispose(): void };

const breath = () => new Promise<void>((go) => setTimeout(go, 0));

// It takes a phone a second or more, so the screen gets a turn after each level
export async function build(name: string, levels: Level[], sheet: THREE.Texture): Promise<Model> {
  // Where we know the hall, the station has its real length and the ways down are where they are; elsewhere a piece of 60 m stands for it
  const real = levels.find((l) => l.plan)?.plan, drawn = levels[0]!.drawn, L = drawn ? reach(drawn)[0] * 2 : real?.long ?? levels[0]!.long ?? 60, mid = real?.mid ?? 0, more = L / 60, u = real || drawn ? 1 : more, outs = levels.flatMap((l) => l.plan?.out ?? []);
  const along = (usual: number[], step: number) => (real ? Array.from({ length: Math.floor((L - 8) / step) + 1 }, (_, i) => (i - Math.floor((L - 8) / step) / 2) * step) : usual.map((v) => v * u)); // u: a short station has the same things closer together
  const around = (all: readonly (readonly [number, number])[]): View => { const [xs, zs] = [all.map((p) => p[0]), all.map((p) => p[1])], [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]; return { x: (a + b) / 2, z: (c + d) / 2, w: b - a, d: d - c }; };
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = <V,>(a: readonly V[]) => a[Math.floor(rnd() * a.length)]!;
  const all = looks(sheet), root = new THREE.Group(), trash: { dispose(): void }[] = Object.values(all);
  // Where the rows of platforms lie across a level, and the hall beside them. Two rows can have a track between them that both use
  const plans = new Map(levels.map((l) => {
    let at = 0;
    const z = l.rows.map((_, r) => (r ? (at += l.joined[r] ? TRACK * 2 : SLIM) : 0)), typical = l.hall && !l.plan, long = at + SLIM + (typical ? BESIDE : 0), off = (long - SLIM) / 2;
    return [l, { rows: z.map((v) => v - off), wide: l.rows.length ? long : 0, hall: typical ? (long - BESIDE) / 2 : null }] as const;
  }));
  const plan = (l: Level) => plans.get(l)!;
  const W = drawn ? reach(drawn)[1] * 2 : Math.max(STREET, ...levels.map((l) => plan(l).wide));
  const small = levels.every((l) => l.rows.flat().every((s) => !s || s.kind === 'light')); // nobody sits in the hall of a light railway
  const width = (l: Level) => plan(l).wide || (l.ground && l.kind === 'hall' ? W + YARD * 2 : W);
  const middle = (l: Level, row: number) => plan(l).rows[row]!;
  // The platforms themselves: one between the tracks, or one outside each. e: where its train stands, way: which side of the row
  type Strip = { z: number; half: number; its: { s: Side; e: 1 | -1; drawn: boolean }[]; look: Look };
  const strips = (l: Level): Strip[] => l.rows.flatMap(([a, b], r): Strip[] => {
    const z = middle(l, r), look = l.looks[r]!, half = (SLIM / 2 - PAIR - 1.8) / 2, out = PAIR + 1.8 + half;
    if (l.sides[r] && b) return [{ z: z + out, half, its: [{ s: a, e: -1, drawn: true }], look }, { z: z - out, half, its: [{ s: b, e: 1, drawn: true }], look }];
    return [{ z, half: PLAT, its: [{ s: a, e: 1, drawn: true }, ...(b ? [{ s: b, e: -1 as const, drawn: !l.joined[r] }] : [])], look }];
  });
  const falls = levels.map((l) => (l.kind === 'street' ? 8.5 : l.kind === 'plats' ? 9.6 : 10)); // from here to the next one below
  const street = levels.findIndex((l) => l.kind === 'street');
  let y = 0;
  const floors = levels.map((level, i): Floor => {
    const f: Floor = { level, root: new THREE.Group(), y, half: (real && level.kind !== 'plats' ? Math.max(17, Math.max(...real.walls.map((w) => Math.abs(w[1]))) * 0.7) : width(level) / 2), walls: [], trains: [], steps: [], pit: new THREE.Group(), roof: new THREE.Group(), view: level.plan ? around([...level.plan.walls, ...(level.rows.length ? [[-L / 2, SLIM / 2], [L / 2, SLIM / 2]] as const : [])]) : level.kind === 'street' && real ? around(real.street) : { x: 0, z: 0, w: L, d: width(level) } };
    if (drawn) { f.y = drawn.floors[i]!.y / 10; f.view = around(drawn.floors[i]!.parts.flatMap((p) => p.floor.flatMap((q) => pts(q[0]!)))); f.half = Math.max(f.view.d / 2, 10); }
    y -= falls[i]!;
    root.add(f.root); f.root.position.y = f.y; f.root.add(f.pit, f.roof);
    return f;
  });
  const [down, up] = [levels[street + 1], levels[street - 1]].map((l) => street >= 0 && !!l && (l.kind !== 'plats' || l.hall)) as [boolean, boolean];

  // ---------- the ways between two levels ----------
  const lands = (l: Level | undefined) => { const z = l && plan(l).hall; return z === null || z === undefined ? [W / 2 - 4, 4 - W / 2] : [z + 4.6, z - 4.6]; }; // where the stairs to the street are
  type Stair = { x: number; z: number; s: 1 | -1 };
  const stairs = (sides: number[]): Stair[] => sides.flatMap((z) => [{ x: -24.5 * u, z, s: 1 as const }, { x: 24.5 * u, z, s: -1 as const }]);
  const outside = { down: down && !real ? stairs(up ? lands(levels[street + 1]).slice(0, 1) : lands(levels[street + 1])) : [], up: up && !levels[street - 1]!.plan ? stairs(down ? lands(levels[street - 1]).slice(1) : lands(levels[street - 1])) : [] }; // where both lead from the street, one pavement each
  type Bank = { x0: number; x1: number; z: number };
  const lane = (i: number) => (i % 2 ? 1.9 : -1.9); // the ways down of two levels lie side by side
  const one = !!real && levels.filter((l, i) => l.kind !== 'street' && levels[i + 1] && levels[i + 1]!.kind !== 'street' && !(l.plan && levels[i + 1]!.plan)).length === 1; // only one floor to go down to
  const banks = levels.map((l, i): Bank[] => {
    const next = levels[i + 1];
    if (!next || l.kind === 'street' || next.kind === 'street' || (next.plan && l.kind !== 'plats')) return []; // from a real hall the ways out lead past the floors above it
    const long = falls[i]! / RISE, at = (one ? [[-4, -4 - long], [4, 4 + long]] : i % 2 || u < 0.9 ? [[-25.4 * u, -25.4 * u + long], [25.4 * u, 25.4 * u - long]] : [[-7.4, -7.4 - long], [7.4, 7.4 + long]]).map((x) => x.map((v) => v + mid));
    const own = l.kind === 'plats' ? strips(l).map((p) => p.z) : null, land = next.kind === 'plats' ? strips(next).map((p) => p.z) : null, rows = own ?? land ?? [0];
    const met = rows.filter((z) => !land || land.some((q) => Math.abs(q - z) < 4));
    return (met.length ? met : rows.slice(0, 1)).flatMap((z) => at.map(([x0, x1]) => ({ x0: x0!, x1: x1!, z: z + (one ? 0 : lane(i)) })));
  });
  const holeOf = ({ x0, x1, z }: Bank): Hole => { const s = Math.sign(x1 - x0), a = x0 - s * 0.1, b = x0 + (x1 - x0) * 0.74; return [Math.min(a, b), Math.max(a, b), z - 1.65, z + 1.65]; };
  const wellOf = ({ x, z, s }: Stair): Hole => [Math.min(x, x + s * 13.2), Math.max(x, x + s * 13.2), z - 1.75, z + 1.75];
  const LIFT: Hole = [mid - 1.2, mid + 1.2, -1.2, 1.2];

  // ---------- things ----------
  function flight(k: Kit, x0: number, y0: number, x1: number, y1: number, z: number, w: number) {
    const n = Math.round((y0 - y1) / 0.17), [dx, dy] = [(x1 - x0) / n, (y0 - y1) / n], s = Math.sign(dx);
    const p: [number, number][] = Array.from({ length: n }, (_, i): [number, number][] => [[x0 + dx * i, y0 - dy * (i + 1)], [x0 + dx * (i + 1), y0 - dy * (i + 1)]]).flat();
    k.side([...p.slice(0, -1), [x1, y1], [x1 - dx * 2.4, y1], [x0, y0 - 0.5 - dy]], w - 0.1, 0, 0, z, 'grain', SKIN.stone);
    for (const e of [-1, 1]) {
      const at = z + e * (w / 2 - 0.02), run = (lo: number, hi: number): [number, number][] => [[x0, y0 + hi], [x1, y1 + hi], [x1, y1 + lo], [x0, y0 + lo]];
      k.side([[x0, y0 + 0.12], [x1, y1 + 0.12], [x1, y1], [x1 - s * 0.7, y1], [x0, y0 - 0.72]], 0.14, 0, 0, at, 'matt', SKIN.white).side(run(0.12, 0.95), 0.03, 0, 0, at, 'glass', SKIN.glass).side(run(0.94, 1), 0.08, 0, 0, at, 'shiny', SKIN.steel, 0.02);
    }
  }
  function escalator(f: Pick<Floor, 'root' | 'steps'>, k: Kit, x0: number, y0: number, x1: number, y1: number, z: number, goesUp: boolean) {
    const s = Math.sign(x1 - x0), [a, b] = [x0 - s * 1.5, x1 + s * 1.5];
    const line = (h: number): [number, number][] => [[a, y0 + h], [x0, y0 + h], [x1, y1 + h], [b, y1 + h]], run = (lo: number, hi: number) => [...line(hi), ...line(lo).reverse()];
    k.side(run(-0.6, -0.16), 1.5, 0, 0, z, 'shiny', SKIN.steel);
    for (const e of [-1, 1]) {
      k.side(run(-0.2, 0.14), 0.2, 0, 0, z + e * 0.69, 'shiny', SKIN.steel, 0.02).side(run(0.14, 0.93), 0.04, 0, 0, z + e * 0.69, 'glass', SKIN.glass);
      const turn = (x: number, at: number, d: number, i: number) => { const w = (i / 8) * Math.PI; return new THREE.Vector3(x + d * Math.sin(w) * 0.4, at + 0.55 - Math.cos(w) * 0.4, 0); }, ends = Array.from({ length: 9 }, (_, i) => i);
      const mid: [number, number][] = [[x0 - s * 0.5, y0], [x0 - s * 0.15, y0 - 0.03], ...Array.from({ length: 14 }, (_, i): [number, number] => [x0 + ((x1 - x0) * (i + 0.5)) / 14, y0 + ((y1 - y0) * (i + 0.5)) / 14]), [x1 + s * 0.15, y1 + 0.03], [x1 + s * 0.5, y1]];
      const path = [...ends.map((i) => turn(a, y0, -s, i)), ...mid.map(([x, h]) => new THREE.Vector3(x, h + 0.95, 0)), ...ends.map((i) => turn(b, y1, s, 8 - i))];
      k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, false, 'centripetal'), 90, 0.07, 6), 'matt', SKIN.rubber, 0, 0, z + e * 0.69);
    }
    for (const [x, h] of [[(a + x0) / 2, y0], [(b + x1) / 2, y1]] as const) k.box(1.5, 0.2, 1.2, x, h - 0.08, z, 'shiny', SKIN.step);
    const g = new THREE.BoxGeometry(0.41, 0.3, 1.18), n = Math.round(Math.abs(x1 - x0) / 0.4);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.17), 3));
    const mesh = new THREE.InstancedMesh(g, all.shiny, n);
    mesh.frustumCulled = false; f.root.add(mesh); trash.push(mesh);
    if (k.at) { mesh.position.set(k.at.x, k.at.y, k.at.z); mesh.rotation.y = k.at.turn; }
    f.steps.push({ mesh, x0, y0, x1, y1, z, up: goesUp });
  }
  function lift(k: Kit, z: number, h: number, c = mid) {
    for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) k.box(0.14, h, 0.14, c + a * 1.15, h / 2, z + b * 1.15, 'shiny', SKIN.steel);
    for (const e of [-1, 1]) { k.box(2.3, h, 0.05, c, h / 2, z + e * 1.15, 'glass', SKIN.glass).box(0.05, h, 2.3, c + e * 1.15, h / 2, z, 'glass', SKIN.glass).box(0.5, 0.22, 0.06, c, 2.55, z + e * 1.29, 'lamp', SKIN.screen); for (const at of [0.06, h - 0.07]) k.box(2.44, 0.14, 0.14, c, at, z + e * 1.15, 'shiny', SKIN.steel).box(0.14, 0.14, 2.44, c + e * 1.15, at, z, 'shiny', SKIN.steel); }
    k.box(2.5, 0.3, 2.5, c, 2.55, z, 'shiny', SKIN.steel); k.stand(c, z, 2.6, 2.6, 0.6);
  }
  const railing = (k: Kit, x0: number, x1: number, z0: number, z1: number, posts: number) => {
    const [mx, mz, w, d] = [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0];
    k.box(Math.max(w, 0.04), 0.95, Math.max(d, 0.04), mx, 0.5, mz, 'glass', SKIN.glass).box(w + 0.08, 0.07, d + 0.09, mx, 1, mz, 'shiny', SKIN.steel);
    for (let q = 0; q <= posts; q++) k.box(0.06, 1, 0.06, x0 + (w * q) / posts, 0.5, z0 + (d * q) / posts, 'shiny', SKIN.steel);
  };
  const column = (k: Kit, x: number, z: number, h: number, look: Look, r = 0.42) => {
    const tint = look.post;
    if (!look.round) { k.on(r * 2, h, r * 2, x, 0, z, 'wall', tint).box(r * 2 + 0.08, 0.22, r * 2 + 0.08, x, 0.11, z, 'shiny', SKIN.steel); return; }
    k.tube(r, h, x, 0, z, 'shiny', tint).tube(r + 0.05, 0.35, x, 0, z, 'shiny', SKIN.steel).add(new THREE.CylinderGeometry(r + 0.3, r, 0.5, 24), 'shiny', tint, x, h - 0.25, z);
  };
  // A dark sign across the way, on two posts. Each part: a number in its colour, then words
  function sign(k: Kit, x: number, z: number, w: number, parts: { side?: Side; words?: string }[]) {
    k.box(0.14, 0.95, w, x, 3.45, z, 'matt', SKIN.board);
    for (const e of [-1, 1]) k.on(0.1, 3, 0.1, x, 0, z + e * w * 0.36, 'shiny', SKIN.steel);
    const size = 0.42, items = parts.flatMap(({ side: s, words }) => [...(s && label(s) ? [{ text: label(s), tint: inkOn(s.marks[0]!.colour), on: s.marks[0]!.colour }] : []), ...(words && canWrite(words) ? [{ text: words, tint: '#ffffff', on: '' }] : [])]);
    const long = (t: { text: string; on: string }) => (t.on ? Math.max(wide(t.text) + 0.7, 1.6) + 0.35 : wide(t.text) + 0.9) * size, fit = Math.min(1, (w - 0.4) / items.reduce((n, t) => n + long(t), 0));
    for (const e of [-1, 1]) {
      let at = -w / 2 + 0.2;
      for (const t of items) {
        const l = long(t) * fit, room = l - 0.35 * size * fit, z1 = z - e * (at + room / 2);
        if (t.on) k.box(0.02, size * fit * 1.65, room, x + e * 0.08, 3.45, z1, 'lamp', t.on).text(t.text, size * fit, x + e * 0.1, 3.45, z1, (e * Math.PI) / 2, t.tint);
        else k.text(t.text, size * fit, x + e * 0.085, 3.45, z - e * at, (e * Math.PI) / 2, t.tint, 'left');
        at += l;
      }
    }
  }
  const label = (s: Side) => (canWrite(s.no || s.marks[0]!.no) ? s.no || s.marks[0]!.no : '');
  const poster = (k: Kit, n: number, x: number, h: number, z: number, e: number) => { // on a wall, looking along z
    const [a, b] = [['#f3b562', '#e4572e'], ['#17616b', '#7fd1c0'], ['#efe3cf', '#b5533c'], ['#26365c', '#f2c14e'], ['#d7e8dc', '#2f7f6d']][n % 5] as [string, string], turn = e > 0 ? 0 : Math.PI;
    k.box(3.1, 2, 0.05, x, h, z, 'matt', SKIN.white).box(2.9, 1.8, 0.05, x, h, z + e * 0.02, 'matt', a);
    k.add(n % 2 ? new THREE.CircleGeometry(0.6, 28) : new THREE.ShapeGeometry(new THREE.Shape([[-1.4, -0.85], [-0.4, 0.45], [0.25, -0.35], [0.7, 0.1], [1.4, -0.85]].map(([p, q]) => new THREE.Vector2(p, q)))), 'matt', b, x + (n % 2 ? 0.5 * e : 0), h, z + e * 0.06, turn);
  };
  const board = (k: Kit, h: number, z: number, e: number) => { // the name of the station, large, on a wall
    if (!canWrite(name)) return;
    const size = Math.min(1.5, 11 / wide(name));
    k.box(wide(name) * size + 1.2, size * 1.5, 0.06, 0, h, z, 'matt', SKIN.board).text(name, size, 0, h, z + e * 0.05, e > 0 ? 0 : Math.PI, '#ffffff');
  };
  function people(f: Floor, places: [number, number, number][], keep: Kit['shade'], base = 0, sun = false) {
    const at = places.filter(([x, z]) => !keep.some(([a, b, w, d]) => Math.abs(x - a) < w / 2 + 0.35 && Math.abs(z - b) < d / 2 + 0.35));
    if (!at.length) return;
    const q = new THREE.Quaternion(), upward = new THREE.Vector3(0, 1, 0);
    const tall = at.map(() => 0.92 + rnd() * 0.16), shirts = at.map(() => pick(['#3f5d73', '#d9d2c4', '#b5533c', '#2f7f6d', '#e0a84a', '#7c8791', '#f2efe9', '#5b4a6e', '#92b0a5']));
    const cyl = (r: number, r2: number, h: number, z = 0) => new THREE.CylinderGeometry(r, r2, h, 8).translate(0, 0, z), hue = new THREE.Color();
    const sets: [THREE.BufferGeometry, number, readonly string[] | null][] = [
      [cyl(0.15, 0.2, 0.62), 1.12, null], [cyl(0.05, 0.045, 0.6, 0.23), 1.1, null], [cyl(0.05, 0.045, 0.6, -0.23), 1.1, null],
      [cyl(0.085, 0.07, 0.82, 0.1), 0.41, ['#2b2f38', '#46505e', '#6b5f52', '#22252b']], [cyl(0.085, 0.07, 0.82, -0.1), 0.41, ['#2b2f38', '#46505e', '#6b5f52', '#22252b']],
      [new THREE.SphereGeometry(0.125, 12, 10), 1.6, ['#c99a78', '#e2b894', '#8f6244', '#d9a985']], [new THREE.SphereGeometry(0.137, 12, 7, 0, 7, 0, 1.45), 1.625, ['#211c1a', '#3a2c24', '#1a1a1d', '#6b5140']]];
    const legs = at.map(() => pick(sets[3]![2]!));
    sets.forEach(([g, h, tints], n) => {
      const m = new THREE.InstancedMesh(g, flat, at.length);
      at.forEach(([x, z, turn], i) => { m.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, base + h * tall[i]!, z), q.setFromAxisAngle(upward, turn), new THREE.Vector3(1, tall[i]!, 1))); m.setColorAt(i, hue.set(!tints ? shirts[i]! : n < 5 ? legs[i]! : pick(tints))); });
      m.castShadow = sun; f.root.add(m); trash.push(m);
    });
  }
  const flat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  trash.push(flat);

  const carsOf = (s: Side) => (real ? Math.min(CARS[s.marks[0]!.no] ?? 3, Math.floor((L - 8) / CAR)) : s.kind === 'light' ? 1 : 2);
  function train(s: Side, stripe: string, n1 = carsOf(s)): Pick<Train, 'root' | 'own'> { // whole cars with a cab at both ends; never cut anywhere
    const own = looks(sheet), group = new THREE.Group(), k = new Kit(), tint = stripe || s.marks[0]!.colour, cars = Array.from({ length: n1 }, (_, i) => (i - (n1 - 1) / 2) * CAR);
    const hull = new THREE.Shape(); hull.moveTo(-1.5, 0); hull.lineTo(-1.55, 1.2); hull.lineTo(-1.5, 2.6); hull.quadraticCurveTo(-1.42, 3.05, -0.9, 3.2); hull.lineTo(0.9, 3.2); hull.quadraticCurveTo(1.42, 3.05, 1.5, 2.6); hull.lineTo(1.55, 1.2); hull.lineTo(1.5, 0); hull.closePath();
    const along = (deep: number) => new THREE.ExtrudeGeometry(hull, { depth: deep, bevelEnabled: false, curveSegments: 6 }).rotateY(Math.PI / 2);
    for (const c of cars) {
      k.smoothed(along(CAR - 0.5).translate(-(CAR - 0.5) / 2, 0, 0), 'shiny', '#c3c8cd', c, 0, 0);
      for (const x of [-6, 5]) k.soft(4.2, 0.28, 1.7, c + x, 3.18, 0, 'shiny', '#aab0b6', 0.05, 0);
      for (const x of [-7.4, 7.4]) k.box(3.6, 0.6, 2.2, c + x, -0.55, 0, 'matt', SKIN.black);
      k.box(9, 0.5, 2.5, c, -0.3, 0, 'matt', SKIN.black);
      for (const e of [-1, 1]) {
        const z = (d: number) => e * (1.555 + d), n = CAR - 0.52;
        k.box(n, 0.94, 0.02, c, 1.87, z(0), 'shiny', '#15181c').box(n, 0.17, 0.02, c, 0.88, z(0), 'matt', tint).box(n, 0.06, 0.02, c, 0.68, z(0), 'matt', tint);
        for (const x of [-9.95, -5.6, 0, 5.6, 9.95]) k.box(Math.abs(x) > 9 ? 0.8 : 2.5, 0.76, 0.02, c + x, 1.86, z(0.012), 'lamp', '#8d8776');
        for (const x of [-8.4, -2.8, 2.8, 8.4]) {
          k.box(1.56, 2.36, 0.02, c + x, 1.2, z(0.02), 'matt', tint);
          for (const q of [-0.36, 0.36]) k.box(0.68, 2.26, 0.02, c + x + q, 1.2, z(0.032), 'shiny', '#dfe2e4').box(0.44, 1.05, 0.02, c + x + q, 1.62, z(0.044), 'lamp', '#8d8776');
        }
      }
    }
    for (const c of cars.slice(1)) k.box(0.7, 2.7, 2.5, c - CAR / 2, 1.45, 0, 'matt', SKIN.black);
    for (const e of [-1, 1]) {
      const nose = along(0.7), p = nose.getAttribute('position');
      for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.3) p.setXYZ(i, p.getX(i) - Math.max(0, p.getY(i) - 1) * 0.16, 0.12 + p.getY(i) * 0.9, p.getZ(i) * 0.9);
      if (e < 0) nose.rotateY(Math.PI);
      const x = e * ((cars.length * CAR) / 2 - 0.25);
      k.smoothed(nose, 'shiny', stripe && cars.length > 1 ? '#23262b' : tint, x, 0, 0).add(new THREE.PlaneGeometry(2.3, 1.15).rotateX(-0.177), 'shiny', '#14171b', x + e * 0.55, 2.08, 0, (e * Math.PI) / 2);
      for (const z of [-0.95, 0.95]) k.add(new THREE.CircleGeometry(0.13, 18), 'lamp', '#ffffff', x + e * 0.712, 0.72, z, (e * Math.PI) / 2);
    }
    k.done(group, own);
    for (const m of Object.values(own)) { m.transparent = true; trash.push(m); }
    return { root: group, own: Object.values(own) };
  }

  // ---------- levels ----------
  const wall = (f: Floor, x: number, z: number) => { const g = new THREE.Group(); f.root.add(g); f.walls.push({ root: g, x, z }); return g; };

  // What a ticket hall has: gates, someone to ask, machines, and shops where there are any. z: its middle, paid: from there to its gates
  function fittings(k: Kit, l: Level, look: Look, z: number, half: number, lines: number[], at: [number, number][]) {
    for (const g of lines) {
      const e = Math.sign(g - z) || 1;
      gates(k, g, at);
      if (!small) {
      const x = at.length > 2 ? 8.5 : 0; // the passenger service: a rounded box of glass, in the row of gates
      k.soft(5, 1.05, 3.2, x, 0, g, 'matt', SKIN.white, 0.3, 1).soft(4.8, 1.25, 3, x, 1.05, g, 'shiny', '#8fa9b0', 0.3, 0).soft(5.1, 0.75, 3.3, x, 2.3, g, 'matt', SKIN.white, 0.3, 0);
      for (const q of [-1, 1]) k.box(4, 0.4, 0.04, x, 2.68, g + q * 1.67, 'matt', SKIN.board).text('Passenger service', 0.26, x, 2.68, g + q * 1.7, q > 0 ? 0 : Math.PI, '#ffffff');
      }
      for (let n = 0; n < (small ? 2 : 5); n++) { const mx = (n - 2) * 1.3 - e * 22 * u, mz = z + e * (half - 0.9); k.soft(1.1, 2, 0.8, mx, 0, mz, 'matt', n % 2 ? '#dfe3e6' : '#2d6a9f', 0.08, 0.9).box(0.7, 0.55, 0.04, mx, 1.45, mz - e * 0.41, 'lamp', SKIN.screen); }
      if (l.shops) for (const [n, sx] of [-7, 7].entries()) {
        const w = 8, sz = z + e * (half - 1.95), tint = [look.side, SKIN.white][n]!;
        k.soft(w, 3.1, 3, sx, 0, sz, 'matt', tint, 0.1, 0.9);
        for (const t of [-1, 1]) { // the wall behind it is away when one looks from there
          const at = (d: number) => sz + e * t * (1.51 + d);
          k.box(w - 0.8, 1.9, 0.04, sx, 1.35, at(0), 'lamp', SKIN.shop).box(w - 0.4, 0.62, 0.05, sx, 2.72, at(0), 'matt', SKIN.night).text(SHOPS[(n + (e > 0 ? 0 : 2)) % 4]!, 0.4, sx, 2.72, at(0.04), e * t > 0 ? 0 : Math.PI, '#ffe6bd');
          for (let q = 1; q < 4; q++) k.box(0.08, 2, 0.1, sx - w / 2 + (q * w) / 4, 1.35, at(0.02), 'matt', SKIN.black);
        }
      }
    }
  }
  function hall(f: Floor, i: number, holes: Hole[], above: boolean) {
    const l = f.level, look = l.looks[0]!, plain = l.kind === 'link', open = above || l.ground;
    const k = new Kit(), h = (falls[i - 1] ?? 5.4) - 0.7, ways = [...(levels[i + 1]?.kind === 'street' ? outside.up : []), ...(levels[i - 1]?.kind === 'street' ? outside.down : [])];
    slab(k, L, W, 0.7, 0, 0, [...holes, LIFT], ['tiles', look.hall], ['grain', SKIN.cut]);
    for (const z of [-4.6, 4.6]) k.box(L - 0.1, 0.012, 0.5, 0, 0.007, z, 'tiles', look.band);
    for (const x of [-26.5, -9, 9, 26.5].map((v) => v * u)) for (const z of [-6.2, 6.2]) column(k, x, z, h, look, 0.5);
    const paid = Math.max(8.4, W / 2 - 8.6);
    if (!plain) {
      fittings(k, l, look, 0, W / 2, [-paid, paid], u < 0.9 ? [[-17 * u, 5], [17 * u, 5]] : [[-17, 5], [0, 7], [17, 5]]);
      for (const x of [-28.5 * u, 28.5 * u]) railing(k, x, x, -paid, paid, 6);
    }
    lift(k, 0, h);
    if (open && !i) roof(f, look.roof === 'none' ? { ...look, roof: 'flat' } : look, -W / 2, W / 2); // nothing lies over this hall but its roof
    const sides = levels.filter((o) => o.kind === 'plats' && o.high > l.high === above).flatMap((o) => o.rows.flat()).filter((s): s is Side => !!s && !s.idle), said = [...new Map(sides.filter(label).map((s) => [`${label(s)} ${s.marks[0]!.colour}`, { side: s }])).values()];
    for (const [x, its] of [[-6, said.slice(0, 5)], [6, said.length > 5 ? said.slice(5, 10) : said]] as const) sign(k, x, 0, 7.4, [{ words: name }, ...its]);
    const exits = l.exits.filter((e) => canWrite(e.id));
    for (const e of [-1, 1]) {
      const n = new Kit(), z = e * (W / 2 - 0.25), doors = l.ground ? [-16 * u, 16 * u] : [], parts = (l.ground ? [[-30, -19.5], [-12.5, 12.5], [19.5, 30]] : [[-30, 30]]).map((x) => x.map((v) => v * u));
      for (const [a, b] of parts as [number, number][]) {
        const [m, w] = [(a + b) / 2, b - a];
        if (!open) { n.box(w, h, 0.5, m, h / 2, z, 'wall', look.side); continue; }
        n.box(w, 0.9, 0.3, m, 0.45, z, 'matt', look.side).box(w, 2.3, 0.06, m, 2.05, z, 'glass', SKIN.glass);
        for (let x = a; x <= b + 0.01; x += w / Math.round(w / 5)) n.box(0.16, 3.2, 0.2, Math.min(b - 0.08, Math.max(a + 0.08, x)), 1.6, z, 'shiny', SKIN.steel);
      }
      n.box(L - 0.08, 0.3, 0.56, 0, open ? 3.35 : 0.15, z, 'matt', open ? look.side : SKIN.dark);
      doors.forEach((x, q) => {
        const id = exits[(e > 0 ? 0 : 2) + q]?.id;
        n.box(5.4, 0.7, 0.3, x, 3.4, z + e * 0.2, 'matt', SKIN.board);
        for (const t of [-1, 1]) if (id) n.text(`Exit ${id}`, 0.42, x, 3.4, z + e * 0.2 + t * 0.17, t > 0 ? 0 : Math.PI, '#ffffff');
      });
      if (!open) board(n, h / 2 + 0.3, z - e * 0.28, -e);
      for (let q = 0; !open && q < 5; q++) if (q !== 2 && !(l.shops && Math.abs(q - 2) === 1)) poster(n, q, (-14.5 + q * 7.2) * u, 3.6, z - e * 0.28, -e);
      n.done(wall(f, 0, e), all);
      const w = new Kit(), x = e * (L / 2 - 0.25);
      if (!open) w.box(0.5, h, W, x, h / 2, 0, 'wall', look.side); else w.box(0.3, 0.9, W, x, 0.45, 0, 'matt', look.side).box(0.06, 2.3, W, x, 2.05, 0, 'glass', SKIN.glass).box(0.3, 0.3, W, x, 3.35, 0, 'matt', look.side);
      w.done(wall(f, e, 0), all);
    }
    if (l.ground) for (const e of [-1, 1]) { // the pavement around it
      const z = e * (W / 2 + YARD / 2);
      k.box(L, 0.7, YARD, 0, -0.36, z, 'tiles', SKIN.path);
      for (const [x, r] of [[-26, 1.3], [-6, 1.5], [5, 1.3], [26, 1.4]] as const) tree(k, x * u, 0, z + e * 1.4, r);
      for (const x of [-16 * u, 16 * u]) k.box(3.4, 0.02, YARD, x, 0, z, 'matt', SKIN.white);
    }
    const busy = [...k.shade, ...clear(holes), ...ways.map((s): Kit['shade'][number] => [s.x + s.s * 9, s.z, 14, 3.6, 0])];
    k.done(f.root, all, l.ground); contact(f.root, L, W, 0, 0, k.shade);
    people(f, Array.from({ length: plain ? 44 : 84 }, () => [(rnd() - 0.5) * 54 * u, (rnd() > 0.5 ? 1 : -1) * (rnd() > 0.4 ? paid + 1.4 + rnd() * 3 : 3 + rnd() * (paid - 6)), rnd() * 7]), busy);
  }
  const tree = (k: Kit, x: number, y: number, z: number, r: number) => {
    k.tube(0.16, 2.6, x, y, z, 'matt', SKIN.bark, 0.1, 8).on(1.5, 0.06, 1.5, x, y, z, 'matt', SKIN.grass, 0.3);
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4, g = new THREE.IcosahedronGeometry(r * (0.55 + rnd() * 0.3), 2), p = g.getAttribute('position'), v = new THREE.Vector3();
      for (let j = 0; j < p.count; j++) { v.fromBufferAttribute(p, j); const n = 1 + 0.13 * Math.sin(v.x * 7 + i) * Math.sin(v.y * 8) * Math.cos(v.z * 7 + i); p.setXYZ(j, v.x * n, v.y * n * 0.85, v.z * n); }
      k.smooth(g, 'matt', i % 3 ? SKIN.leaf : SKIN.leaf2, x + (i ? Math.cos(a) * r * 0.5 : 0), y + 3.04 + r * 0.55 + (i % 3) * r * 0.3, z + (i ? Math.sin(a) * r * 0.5 : 0));
    }
  };
  const clear = (holes: Hole[]): Kit['shade'] => holes.map(([a, b, c, d]) => [(a + b) / 2, (c + d) / 2, b - a + 3, d - c, 0]);
  function gates(k: Kit, z: number, at: [number, number][]) {
    let x = -28.5 * u;
    for (const [a, b] of [...at.map(([m, n]) => [m - n / 2, m + n / 2]), [28.5 * u, 28.5 * u]] as [number, number][]) { if (a > x) railing(k, x, a, z, z, Math.max(1, Math.round((a - x) / 2.4))); x = b; }
    for (const [m, n] of at) gateRow(k, m - n / 2, z, n);
  }
  function gateRow(k: Kit, from: number, z: number, n: number) {
    for (let i = 0; i <= n; i++) {
      const q = from + i;
      k.on(0.26, 1.02, 1.7, q, 0, z, 'shiny', SKIN.steel, 0.8).box(0.28, 0.05, 1.72, q, 1.04, z, 'matt', SKIN.black);
      for (const e of [-0.5, 0.5]) k.box(0.2, 0.03, 0.3, q, 1.08, z + e, 'lamp', SKIN.screen);
      if (i < n) k.box(0.34, 0.62, 0.04, q + 0.3, 0.72, z, 'matt', SKIN.red).box(0.34, 0.62, 0.04, q + 0.7, 0.72, z, 'matt', SKIN.red);
    }
  }

  // The roof over platforms in the open, as its frame: a gable with ties, an arch of steel, or flat beams, and its cover
  function roof(f: Floor, look: Look, lo: number, hi: number) {
    const k = new Kit();
    const [m, w] = [(lo + hi) / 2, (hi - lo) / 2 - 0.6], N = 10, xs = Array.from({ length: N + 1 }, (_, q) => -L / 2 + 0.6 + (q * (L - 1.2)) / N);
    const beam = (x0: number, y0: number, z0: number, y1: number, z1: number, d: number, t: number, tint: string) => k.add(new THREE.BoxGeometry(d, t, Math.hypot(z1 - z0, y1 - y0)).rotateX(-Math.atan2(y1 - y0, z1 - z0)), 'shiny', tint, x0, (y0 + y1) / 2, (z0 + z1) / 2);
    if (look.roof === 'gable') {
      const [eave, top] = [5.1, 5.1 + Math.min(3, w * 0.28)];
      for (const x of xs) {
        for (const e of [-1, 1]) beam(x, eave, m + e * w, top, m, 0.2, 0.3, look.frame).add(new THREE.BoxGeometry(0.16, top - eave - 0.6, 0.16), 'shiny', look.frame, x, eave + 0.3 + (top - eave - 0.6) / 2, m + e * w * 0.14);
        k.box(0.2, 0.26, w * 1.1, x, eave + 0.62, m, 'shiny', look.frame);
      }
      for (const e of [-1, 1]) { k.box(L - 1, 0.18, 0.18, 0, eave, m + e * w, 'shiny', look.frame).box(L - 1, 0.16, 0.16, 0, (eave + top) / 2 + 0.1, m + e * w * 0.5, 'shiny', look.frame); beam(0, eave + 0.32, m + e * w, top + 0.32, m, L - 0.6, 0.12, SKIN.sheet); }
      k.box(L - 1, 0.24, 0.24, 0, top + 0.06, m, 'shiny', look.frame);
    } else if (look.roof === 'vault') {
      const S = 12, high = Math.min(5, w * 0.45), at = (q: number) => { const a = (q / S) * Math.PI; return [4.3 + Math.sin(a) * high, m - Math.cos(a) * w] as const; };
      for (let q = 0; q < S; q++) { const [y0, z0] = at(q), [y1, z1] = at(q + 1); for (const x of xs) beam(x, y0, z0, y1, z1, 0.14, 0.2, look.frame); k.box(L - 1, 0.09, 0.09, 0, y1, z1, 'shiny', look.frame); beam(0, y0 + 0.08, z0, y1 + 0.08, z1, L - 1.4, 0.1, SKIN.shell); }
      for (const e of [-1, 1]) for (const x of xs) k.box(0.18, 5.4, 0.24, x, 1.65, m + e * w, 'shiny', look.frame);
    } else {
      for (const x of xs) if (Math.abs(x) > 1) k.box(0.24, 0.3, w * 2, x, 5, m, 'shiny', look.trim);
      for (let z = -w + 0.6; z <= w; z += 2.1) k.box(L - 1, 0.24, 0.12, 0, 5.26, m + z, 'shiny', look.frame);
      k.box(L - 0.4, 0.22, w * 2 + 1, 0, 5.5, m, 'matt', SKIN.shell).box(L - 0.3, 0.5, w * 2 + 1.1, 0, 5.32, m, 'matt', look.trim);
    }
    k.done(f.roof, all);
  }

  function platforms(f: Floor, i: number, holes: Hole[], landing: Bank[]) {
    const { level: l } = f, up1 = l.high > 0 || l.ground, k = new Kit(), h = (i && !up1 ? falls[i - 1]! : 9.6) - 1.8, all1 = strips(l), known = !!l.no;
    const lo = middle(l, 0) - SLIM / 2, hi = middle(l, l.rows.length - 1) + SLIM / 2, tracks: number[] = [];
    const shafts = all1.map(({ z }): Hole => [mid - 1.2, mid + 1.2, z - 1.2, z + 1.2]);
    slab(k, L, hi - lo, 0.55, BED, (lo + hi) / 2, [...holes, ...shafts].filter((p) => p[2] < hi), ['grain', SKIN.bed], ['grain', SKIN.cut]);
    all1.forEach(({ z: z0, half, its, look }, r) => {
      const solo = its.length < 2 ? its[0]!.e : 0, more = solo && half === PLAT ? SLIM / 2 - PLAT : 0; // where no train stops, the platform goes on to the wall
      const mine = (p: Hole) => Math.abs((p[2] + p[3]) / 2 - z0) < half, own = [...holes.filter(mine), shafts[r]!], posts = up1 ? 4.8 : h;
      slab(k, L, half * 2 + more, 1.14, 0, z0 - (solo * more) / 2, own, ['tiles', look.floor], ['grain', SKIN.stone]);
      const busyAt = (x: number, z = z0) => holes.some((p) => mine(p) && x > p[0] - 1.2 && x < p[1] + 1.2 && z > p[2] - 0.6 && z < p[3] + 0.6) || landing.some((p) => Math.abs(p.z - z) < 2.2 && x > Math.min(p.x0, p.x1) - 1 && x < Math.max(p.x0, p.x1) + 1);
      const free = (x: number) => !busyAt(x, z0 - 1.9) && !busyAt(x, z0 + 1.9) && Math.abs(x - mid) > 2.6;
      // under a roof two rows of columns stand beside the stairs, below ground one row in the middle
      const rows1 = up1 ? (solo && !more ? [z0 - solo * (half - 0.7)] : [z0 - 4, z0 + 4]) : [z0];
      for (const z of rows1) for (const x of up1 ? [-25.6, -17.3, -9, 9, 17.3, 25.6].map((v) => v * u) : along([-22, -15, -8.6, -4.6, 4.6, 8.6, 15, 22], 8).filter(free)) if (!busyAt(x, z)) column(k, x, z, posts, look, up1 ? 0.34 : 0.42);
      if (up1) for (const z of rows1) k.box(L - 1, 0.42, 0.34, 0, 4.9, z, 'matt', look.trim);
      for (const x of along([-18.5, -12, 12, 18.5], 13).filter(free)) { k.on(2.4, 0.12, 0.6, x, 0.36, z0, 'matt', '#a7a39b', 0.8); for (const s of [-0.9, 0.9]) k.box(0.16, 0.38, 0.5, x + s, 0.19, z0, 'matt', '#8d8a84'); }
      lift(k, z0, posts);
      for (const x of along([-28.2, 28.2], 39)) sign(k, x, z0, half === PLAT ? 5.6 : 4.4, [...its].filter((t) => !t.s.idle).map(({ s }) => ({ side: s, words: s.to[0]?.replace(/^By /, '') ?? 'Arrivals' })));
      its.forEach(({ s, e, drawn }) => {
        const z = z0 + e * (half + 1.8), edge = z0 + e * (half - 0.28), line = s.marks[0]!.colour, low = up1, doors = !known || s.kind !== 'light'; // the light railways here have none
        k.box(L - 0.02, 0.012, 0.9, 0, 0.007, z0 + e * (half - 1.9), 'tiles', look.band).box(L - 0.02, 0.03, 0.34, 0, 0.012, z0 + e * (half - 0.9), 'tiles', SKIN.yellow);
        const top = low ? 1.4 : 2.05, metal = low ? '#8f969b' : SKIN.steel;
        for (const c of doors ? Array.from({ length: more > 1 ? carsOf(s) : 4 }, (_, i) => i - (more > 1 ? carsOf(s) - 1 : 3) / 2) : []) for (const d of [-8.4, -2.8, 2.8, 8.4]) {
          const x = c * CAR + d;
          if (Math.abs(x) > L / 2 - 1.5) continue;
          for (const q of [-1, 1]) k.box(low ? 0.3 : 0.16, top + 0.1, low ? 0.3 : 0.22, x + q * 1.1, (top + 0.1) / 2, edge, 'shiny', low ? '#3a3f44' : metal);
          k.box(2.1, top, 0.05, x, top / 2, edge, 'glass', SKIN.glass).box(0.05, top, 0.08, x, top / 2, edge, 'shiny', metal);
          if (x + 4.7 < L / 2) k.box(3.4, top, 0.05, x + 2.8, top / 2, edge, 'glass', SKIN.glass).box(3.4, 0.5, 0.1, x + 2.8, 0.25, edge, 'shiny', metal);
        }
        if (low) doors && k.box(L - 0.6, 0.1, 0.26, 0, top + 0.05, edge, 'matt', line);
        else {
          for (const x of [-1, 1]) k.box(0.2, 2.6, 0.34, x * (L / 2 - 0.3), 1.3, edge, 'shiny', SKIN.steel);
          k.box(L - 0.6, 0.62, 0.34, 0, 2.38, edge, 'shiny', SKIN.steel).box(L - 0.62, 0.1, 0.37, 0, 2.13, edge, 'matt', line);
          const to = s.to[0] ?? 'Trains end here', code = s.marks[0]!.no;
          for (const x of along([-20, 0, 20], 20)) for (const q of [1, -1]) {
            const face = edge + e * q * 0.18, turn = e * q > 0 ? 0 : Math.PI, from = x - 3 * Math.cos(turn);
            k.box(6.4, 0.4, 0.02, x, 2.42, face, 'matt', '#f7f7f5');
            if (label(s)) k.box(0.1 + Math.max(0.34, wide(label(s)) * 0.24 + 0.14), 0.32, 0.02, from + 0.25 * Math.cos(turn), 2.42, face + e * q * 0.008, 'matt', line).text(label(s), 0.22, from + 0.25 * Math.cos(turn), 2.42, face + e * q * 0.024, turn, inkOn(line));
            if (canWrite(to)) k.text(to, Math.min(0.22, 5.2 / wide(to)), from + 0.7 * Math.cos(turn), 2.42, face + e * q * 0.016, turn, SKIN.black, 'left');
          }
          if (known && canWrite(name)) for (const x of real ? along([], 20).map((v) => v + 10) : [-10, 10]) for (const q of [1, -1]) { // the name between two doors
            const face = edge + e * q * 0.18, turn = e * q > 0 ? 0 : Math.PI, size = Math.min(0.3, 4 / wide(`${code} ${name}`));
            k.box(5, 0.46, 0.02, x, 2.42, face, 'matt', SKIN.board).text(name, size, x, 2.42, face + e * q * 0.016, turn, '#ffffff');
          }
        }
        if (!drawn) return; // the row before has this track
        tracks.push(z);
        k.box(L, 0.22, 2.6, 0, BED + 0.11, z, 'grain', SKIN.stone);
        for (const q of [-0.72, 0.72]) k.box(L, 0.17, 0.09, 0, BED + 0.3, z + q, 'shiny', SKIN.rail);
        for (let x = -L / 2 + 0.5; x < L / 2; x += 1.1) k.box(0.28, 0.08, 2.3, x, BED + 0.25, z, 'matt', SKIN.dark);
        const pit = new THREE.Group(); f.root.add(pit); contact(pit, L - 0.5, 3.4, BED, z, [[0, z, L, 3, 0.9]], 0.25);
        if (s.idle) return;
        const made = train(s, look.train), way: 1 | -1 = (half === PLAT) === e > 0 === l.left ? -1 : 1; // trains that keep to the right go along x on the side of +z
        made.root.position.set(0, 0.04, z); f.root.add(made.root);
        f.trains.push({ ...made, side: s, e: z, way, far: L / 2 - (carsOf(s) * CAR) / 2 - 1.4 });
      });
      const shade = k.shade.filter((s) => Math.abs(s[1] - z0) < half);
      contact(f.root, L, half * 2, 0, z0, shade, 0, l.plan ? 0 : 0.3);
      people(f, Array.from({ length: (half === PLAT ? 72 : 40) * Math.min(2, more) }, () => [(rnd() - 0.5) * (L - 5), z0 + (rnd() > 0.5 ? 1 : -1) * (half === PLAT ? 2.7 + rnd() * 1.7 : rnd() * 2.4), rnd() * 7]), [...shade, ...clear(holes), ...landing.map((p): Kit['shade'][number] => [(p.x0 + p.x1) / 2, p.z, Math.abs(p.x1 - p.x0) + 3, 3.4, 0])]);
    });
    if (up1 && !i) l.rows.length > 1 && l.looks.every((x) => x === l.looks[0] || x.roof === l.looks[0]!.roof) && l.joined.some(Boolean) ? roof(f, l.looks[0]!, lo, hi) : l.rows.forEach((_, r) => roof(f, l.looks[r]!, middle(l, r) - SLIM / 2, middle(l, r) + SLIM / 2));
    // the walls behind the tracks; above the ground only a low one
    for (const e of [-1, 1]) {
      const at = e > 0 ? l.rows.length - 1 : 0, row = l.rows[at]!, look = l.looks[at]!, s = (e > 0 ? row[0] : row[1]) ?? row[0], line = s.marks[0]!.colour, z = (e > 0 ? hi : lo) - e * 0.2, n = new Kit(), high = up1 ? 1.1 : h;
      n.box(L, high - BED, 0.4, 0, (BED + high) / 2, z, up1 ? 'grain' : 'wall', up1 ? SKIN.stone : look.wall).box(L - 0.08, 0.5, 0.5, 0, BED + 0.25, z, 'matt', SKIN.dark);
      if (!known || up1) n.box(L - 0.08, up1 ? 0.3 : 1.1, 0.46, 0, up1 ? 0.6 : 1.75, z, 'matt', known ? look.trim : line);
      board(n, 3.95, z - e * 0.23, -e); // above the trains that stand before it
      if (up1) for (const x of [-2.5, 2.5]) n.box(0.16, 3, 0.16, x, 2.4, z, 'shiny', SKIN.steel);
      if (!up1) for (const x of along([-9.5, 9.5], 19)) if (Math.abs(x) > 6) poster(n, (real ? Math.round(x / 19) + 9 : x > 0 ? 2 : 0) + (e > 0 ? 1 : 0), x, 3.7, z - e * 0.23, -e);
      if (e > 0 || !l.plan) n.done(wall(f, 0, e), all); // towards a real hall the way is open
      if (up1) continue;
      const shape = new THREE.Shape([[-hi, BED], [-lo, BED], [-lo, h], [-hi, h]].map(([a, b]) => new THREE.Vector2(a, b))), w = new Kit(); // the ends, with the mouths of the tunnels
      for (const t of tracks) {
        const m = -t, R1 = 1.85, arch = new THREE.Path();
        arch.moveTo(m - R1, BED + 0.02); arch.lineTo(m + R1, BED + 0.02); arch.lineTo(m + R1, 2.3); arch.absarc(m, 2.3, R1, 0, Math.PI, false); arch.closePath(); shape.holes.push(arch);
        w.box(0.05, 5.5, 3.85, e * (L / 2 - 0.02), 1.6, t, 'matt', '#08080a');
      }
      if (l.plan?.inside) shape.holes.push(new THREE.Path([[-4, 0], [4, 0], [4, 3.6], [-4, 3.6]].map(([a, b]) => new THREE.Vector2(a, b)))); // between them into the hall
      w.add(new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: false, curveSegments: 12 }).rotateY(Math.PI / 2), 'wall', l.looks[0]!.wall, e > 0 ? L / 2 - 0.4 : -L / 2);
      w.done(wall(f, e, 0), all);
    }
    const zh = plan(l).hall;
    if (zh !== null) { // the ticket hall of a line on this floor, beside the platforms
      const look = l.looks.at(-1)!, half = BESIDE / 2, q = new Kit(), n = new Kit(), z = zh + half - 0.25;
      slab(q, L, BESIDE, 0.7, 0, zh, holes.filter((p) => p[2] > hi - 1), ['tiles', look.hall], ['grain', SKIN.cut]);
      fittings(q, l, look, zh - 4, half + 4, [zh + 0.4], [[-14, 7], [14, 7]]);
      for (const x of [-26.5, -7.5, 7.5, 26.5]) column(q, x, zh - 3.4, h, look, 0.45);
      n.box(L, h, 0.5, 0, h / 2, z, 'wall', look.side).box(L - 0.08, 0.3, 0.56, 0, 0.15, z, 'matt', SKIN.dark); board(n, h / 2 + 0.6, z - 0.28, -1);
      n.done(wall(f, 0, 1), all);
      q.done(f.root, all); contact(f.root, L, BESIDE, 0, zh, q.shade);
      people(f, Array.from({ length: 34 }, () => [(rnd() - 0.5) * 54, zh + (rnd() - 0.5) * 11, rnd() * 7]), [...q.shade, ...clear(holes)]);
    }
    k.done(f.root, all);
  }

  function entrance(k: Kit, x: number, z: number, s: number, id: string, G: number, half = 1.85) {
    const len = 13.4, mx = x + (s * len) / 2;
      for (const e of [-1, 1]) { k.on(len, 0.9, 0.2, mx, G, z + e * half, 'matt', SKIN.white, 0.5).box(len, 1.5, 0.05, mx, 1.8, z + e * half, 'glass', SKIN.glass).box(len + 1.6, 0.16, 0.16, mx - s * 0.4, 2.92, z + e * (half + 0.35), 'shiny', SKIN.steel); for (let i = 0; i <= 4; i++) k.box(0.1, 2.7, 0.1, x + (s * i * len) / 4, 1.5, z + e * half, 'shiny', SKIN.steel); }
      k.on(0.2, 0.9, half * 2 + 0.2, x + s * len, G, z, 'matt', SKIN.white, 0.5).box(0.05, 1.5, half * 2, x + s * len, 1.8, z, 'glass', SKIN.glass).box(len + 1.6, 0.1, half * 2 + 0.8, mx - s * 0.4, 2.95, z, 'glass', SKIN.glass).box(0.28, 0.8, half * 2 + 0.2, x - s * 0.2, 2.55, z, 'matt', SKIN.night);
      for (let i = 0; i <= 5; i++) k.box(0.1, 0.12, half * 2 + 0.7, x - s * 1.1 + (s * i * (len + 1.4)) / 5, 2.9, z, 'shiny', SKIN.steel);
      const [face, turn] = [x - s * 0.36, (-s * Math.PI) / 2];
      if (id) k.box(0.02, 0.56, Math.max(0.6, wide(id) * 0.42 + 0.3), face, 2.55, z - s * 1.35, 'lamp', '#ffb86b').text(id, 0.4, face - s * 0.03, 2.55, z - s * 1.35, turn, '#231500');
      if (canWrite(name)) k.text(name, Math.min(0.34, 2.4 / wide(name)), face, 2.55, z - s * 0.85, turn, '#ffffff', 'left');
  }
  // The exits of a real hall lead anywhere, so what runs along x elsewhere is turned: from its top, x goes down into the hall
  type Real = NonNullable<typeof real>;
  type Out = Real['out'][number];
  const turned = (f: Floor, o: Out) => { const g = new THREE.Group(); g.position.set(o.at[0], 0, o.at[1]); g.rotation.y = Math.PI - (o.to * Math.PI) / 180; f.root.add(g); return g; };
  const wellUp = (o: Out, from = 0, to = 13.2, more = 0) => { const t = (o.to * Math.PI) / 180, w = (o.up === 2 ? 3 : 1.75) + more; return ([[from, -w], [from, w], [to, w], [to, -w]] as const).map(([a, b]): [number, number] => [o.at[0] - a * Math.cos(t) + b * Math.sin(t), o.at[1] - a * Math.sin(t) - b * Math.cos(t)]); };
  function waysOut(f: Floor, G: number) { // where the ways up of a real hall come out
    for (const o of outs) if (o.up) {
      const [g, q] = [turned(f, o), new Kit()];
      if (f.level.kind !== 'street') { // a hall stands on the ground here: a piece of pavement around those beside it
        if (Math.abs(o.at[0]) < L / 2 + 8 && Math.abs(o.at[1]) < width(f.level) / 2 + 8) continue;
        const k = new Kit(); plate(k, wellUp(o, -6, 16, 3), 1.3, G, [wellUp(o)], ['tiles', SKIN.path], ['grain', SKIN.soil]); k.done(f.root, all, true);
      }
      entrance(q, 0, 0, 1, o.id, G, o.up === 2 ? 3.1 : 1.85); q.done(g, all, true);
    }
  }
  const within = (area: Real['walls'], x: number, z: number) => { let hit = false; area.forEach(([ax, az], q) => { const [bx, bz] = area[(q + 1) % area.length]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit; }); return hit; };
  // A ticket hall as it is there: its walls, exits, gates, office, lift and ways down, each at its place
  function realHall(f: Floor, i: number, holes: Hole[], p: Real) {
    const look = f.level.looks[0]!, k = new Kit(), rise = floors[levels.findIndex((l) => l.kind === 'street' || l.ground)]!.y - f.y, above = f.level.ground || f.level.high > 0, h = above ? 3.7 : 4.6, run = rise > 12 ? rise * 1.42 : 14.2; // up to the street, past any floor between
    const side = f.level.kind === 'plats'; // beside the platforms: it has no ways down of its own
    plate(k, p.walls, 0.7, 0, side || f.level.kind === 'link' ? [] : [...holes, LIFT], ['tiles', look.hall], ['grain', SKIN.cut]);
    if (f.level.ground) { // the pavement around it
      plate(k, p.street, 0.7, -0.03, [...(side ? [] : [...holes, LIFT]), ...p.out.filter((o) => o.down).map((o) => wellUp(o, -13, -1.3, 1.05))], ['tiles', SKIN.path], ['grain', SKIN.soil]);
      const free = (x: number, z: number) => within(p.street, x, z) && ![0, 1, 2, 3].some((q) => within(p.walls, x + 2.4 * Math.cos((q * Math.PI) / 2), z + 2.4 * Math.sin((q * Math.PI) / 2))) && !p.out.some((o) => Math.hypot(o.at[0] - x, o.at[1] - z) < 7);
      for (let x = -L / 2 + 4; x < L / 2; x += 13) for (const e of [-1, 1]) for (let z = 40; z > 6; z -= 0.8) if (free(x, e * z)) { tree(k, x, 0, e * z, 1.3 + rnd() * 0.3); break; }
    }
    for (const c of p.closed) plate(k, c, 1.5, 0.8, [], ['grain', '#a8a39a'], ['grain', '#a8a39a']);
    if (f.level.kind === 'hall') lift(k, 0, h);
    for (const [ax, az, bx, bz] of p.rails) railing(k, Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), Math.max(1, Math.round((Math.abs(bx - ax) + Math.abs(bz - az)) / 1.7)));
    for (const [x, z, n, across] of p.gates) {
      if (!across) { gateRow(k, x, z, n); continue; }
      const g = new THREE.Group(), q = new Kit(); g.position.set(x, 0, z); g.rotation.y = -Math.PI / 2; f.root.add(g);
      gateRow(q, 0, 0, n); q.done(g, all); k.shade.push([x, z + n / 2, 1.9, n + 0.3, 0.8]);
    }
    if (!small && p.office) { // the passenger service: eight sides, white above and below, glass between
      const [x, z] = p.office, ring = (r: number, tall: number, y: number, how: 'matt' | 'shiny', tint: string) => k.add(new THREE.CylinderGeometry(r, r, tall, 8).rotateY(Math.PI / 8), how, tint, x, y + tall / 2, z);
      ring(2.5, 0.25, 0, 'shiny', SKIN.steel); ring(2.45, 0.85, 0.25, 'matt', SKIN.white); ring(2.35, 1.2, 1.1, 'shiny', '#8fa9b0'); ring(2.55, 1.05, 2.3, 'matt', SKIN.white); k.shade.push([x, z, 5, 5, 1]);
      for (const e of [-1, 1]) k.box(1.9, 0.42, 0.04, x, 2.8, z + e * 2.37, 'matt', SKIN.board).text('Passenger service', 0.2, x, 2.8, z + e * 2.4, e > 0 ? 0 : Math.PI, '#ffffff');
    }
    for (const [x, z, words] of p.signs) { // hung from the ceiling, read from both sides
      const w = wide(words) * 0.5 + 0.8;
      k.box(w, 0.9, 0.12, x, 3.4, z, 'matt', SKIN.board); for (const e of [-1, 1]) k.text(words, 0.5, x, 3.4, z + e * 0.08, e > 0 ? 0 : Math.PI, '#ffffff').box(0.05, 0.75, 0.05, x + e * w * 0.35, h - 0.35, z, 'shiny', SKIN.steel);
    }
    // The walls, one by one: those between the eye and the hall are away. Each is drawn along its own x, with the hall at +z, and carries what is on it
    const N = p.walls.length, sum = p.walls.reduce((n, [x, z], q) => { const [a, b] = p.walls[(q + 1) % N]!; return n + x * b - a * z; }, 0);
    p.walls.forEach((c0, q) => {
      const c1 = p.walls[(q + 1) % N]!, [a, b] = sum > 0 ? [c0, c1] : [c1, c0], long = Math.hypot(b[0] - a[0], b[1] - a[1]), [dx, dz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long], [m, r] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (side && Math.max(Math.abs(a[1] + SLIM / 2), Math.abs(b[1] + SLIM / 2)) < 0.3 && Math.max(Math.abs(a[0] - mid), Math.abs(b[0] - mid)) < 19.5) return; // the way to the platform
      if (side && Math.abs(a[0] - b[0]) < 0.3 && Math.abs(Math.abs(a[0]) - L / 2) < 1.5 && Math.max(Math.abs(a[1]), Math.abs(b[1])) < SLIM / 2 + 0.3) return; // or a hall at its end
      const n = new Kit(), here = ([x, z]: readonly [number, number, ...unknown[]]) => { const u = (x - m) * dx + (z - r) * dz; return Math.abs(-(x - m) * dz + (z - r) * dx) < 1.2 && Math.abs(u) < long / 2 ? [u] : []; }; // where on this wall
      const doors = p.out.filter((o) => !o.up).flatMap((o) => here(o.at).map((u) => ({ id: o.id, u: Math.min(long / 2 - 2.6, Math.max(2.6 - long / 2, u)) }))).sort((x, y) => x.u - y.u);
      let from = -long / 2;
      for (const [x0, x1] of [...doors.map(({ u }) => [u - 2.6, u + 2.6]), [long / 2, long / 2]] as [number, number][]) { if (x0 > from && above) { // open to the air: a low wall, glass and posts
        const w = x0 - from, c = (from + x0) / 2;
        n.box(w, 0.9, 0.3, c, 0.45, -0.15, 'matt', look.side).box(w, 2.3, 0.06, c, 2.05, -0.15, 'glass', SKIN.glass).box(w, 0.3, 0.36, c, h - 0.35, -0.15, 'matt', look.side);
        for (let v = 0, m = Math.max(1, Math.round(w / 5)); v <= m; v++) n.box(0.16, 3.2, 0.2, Math.min(x0 - 0.08, Math.max(from + 0.08, from + (w * v) / m)), 1.6, -0.15, 'shiny', SKIN.steel);
      } else if (x0 > from) n.box(x0 - from, h, 0.4, (from + x0) / 2, h / 2, -0.2, 'wall', look.side).box(x0 - from, 0.25, 0.46, (from + x0) / 2, 0.125, -0.2, 'matt', SKIN.steel); from = Math.max(from, x1); }
      for (const { id, u } of doors) {
        if (above) { n.box(5.2, 0.75, 0.14, u, h - 0.25, -0.05, 'matt', SKIN.board); for (const e of [1, -1]) n.text(`Exit ${id}`, 0.5, u, h - 0.25, -0.05 + e * 0.09, e > 0 ? 0 : Math.PI, '#ffffff'); continue; }
        n.box(5.2, h - 3, 0.4, u, (h + 3) / 2, -0.2, 'wall', look.side).box(5.2, 0.02, 6, u, 0.01, -3.2, 'tiles', look.hall).box(4.4, 0.75, 0.1, u, 3.5, 0.05, 'matt', SKIN.board).text(`Exit ${id}`, 0.5, u, 3.5, 0.12, 0, '#ffffff');
        for (const e of [-1, 1]) n.box(0.2, 3, 6, u + e * 2.7, 1.5, -3.2, 'wall', look.side);
      }
      for (const t of p.ads) for (const u of here(t)) n.box(t[2], 1.75, 0.08, u, 1.85, 0.05, 'matt', SKIN.black).box(t[2] - 0.24, 1.5, 0.03, u, 1.85, 0.1, 'lamp', ['#a9cfe0', '#e6c9a0', '#c4dcb8'][Math.abs(Math.round(t[0])) % 3]!);
      for (const t of p.maps) for (const u of here(t)) { n.box(5.4, 1.9, 0.14, u, 1.5, 0.07, 'shiny', '#6b6f73').box(5.4, 0.36, 0.1, u, 2.85, 0.05, 'matt', SKIN.yellow); for (const [o, w] of [[-2, 1], [-0.8, 1], [1.2, 2.6]] as const) n.box(w, 1.5, 0.03, u + o, 1.5, 0.15, 'lamp', '#e8ece8'); }
      for (const t of p.machines) for (const u of here(t)) for (let e = 0; e < t[2]; e++) n.soft(1.1, 2, 0.8, u + e * 1.25, 0, 0.5, 'matt', e % 2 ? '#dfe3e6' : '#2d6a9f', 0.08, 0.9).box(0.7, 0.55, 0.04, u + e * 1.25, 1.45, 0.92, 'lamp', SKIN.screen);
      for (const t of p.shops) for (const u of here(t)) n.soft(t[2], 3, 2.9, u, 0, 1.5, 'matt', SKIN.white, 0.06, 0.9).box(t[2] - 0.6, 1.9, 0.04, u, 1.3, 3, 'lamp', SKIN.shop).box(t[2] - 0.2, 0.66, 0.08, u, 2.62, 3, 'matt', '#2456a8').text(t[3], 0.42, u, 2.62, 3.06, 0, '#ffffff');
      const g = wall(f, dz, -dx); f.walls.at(-1)!.far = m * dz - r * dx;
      g.position.set(m, 0, r); g.rotation.y = Math.atan2(-dz, dx);
      n.done(g, all);
    });
    for (const o of p.out) if (o.up) { // up to the street, at the end of its passage
      const [g, q] = [turned(f, o), new Kit()], two = o.up === 2;
      flight(q, 0.2, rise + 0.16, run, 0, two ? -1.4 : 0, 3); if (two) escalator({ root: g, steps: f.steps }, q, 0.4, rise + 0.16, run + 0.6, 0, 1.4, true);
      q.box(0.12, 0.8, two ? 5.4 : 3.4, run + 1.4, 3.5, 0, 'matt', SKIN.board).text(`Exit ${o.id}`, 0.5, run + 1.48, 3.5, 0, Math.PI / 2, '#ffffff');
      q.done(g, all);
    }
    for (const o of p.out) if (o.down) { // from the end of a bridge down to the street, or from the street to an underpass
      const [g, q] = [turned(f, o), new Kit()], drop = f.level.ground ? floors[i + 1]!.y - f.y : rise, long = -drop * 1.6;
      q.box(1.2, 0.7, 5.6, -0.6, -0.35, 0, 'tiles', look.hall); flight(q, -1.2, 0, -1.2 - long, drop + 0.16, -1.4, 2.6); escalator({ root: g, steps: f.steps }, q, -1.4, 0, -1.4 - long, drop + 0.16, 1.4, true);
      q.done(g, all);
    }
    const busy = [...k.shade, ...clear(holes), ...p.out.filter((o) => o.up).map((o): Kit['shade'][number] => { const t = (o.to * Math.PI) / 180; return [o.at[0] - (run / 2) * Math.cos(t), o.at[1] - (run / 2) * Math.sin(t), 6 + run * Math.abs(Math.cos(t)), 6 + run * Math.abs(Math.sin(t)), 0]; })];
    const xs = p.walls.map((w) => Math.abs(w[0])), zs = p.walls.map((w) => Math.abs(w[1])), [w, d] = [Math.max(...xs) * 2, Math.max(...zs) * 2];
    k.done(f.root, all); contact(f.root, w, d, 0, 0, k.shade, 0, 0);
    const places: [number, number, number][] = [];
    for (let n = 0; n < 900 && places.length < 150; n++) { const [x, z] = [(rnd() - 0.5) * w, (rnd() - 0.5) * d]; if ([[-0.7, 0], [0.7, 0], [0, -0.7], [0, 0.7]].every(([a, b]) => within(p.walls, x + a!, z + b!)) && !p.closed.some((c) => within(c, x, z))) places.push([x, z, rnd() * 7]); }
    people(f, places, busy);
  }

  function road(f: Floor, exits: Exit[]) {
    const k = new Kit(), holes = down ? outside.down : [], doors = [...holes, ...(up ? outside.up : [])], G = 0.16;
    if (real) plate(k, real.street, 1.3, G, outs.filter((o) => o.up).map((o) => wellUp(o)), ['tiles', real.inside ? '#d8d2c6' : SKIN.path], ['grain', SKIN.soil]); else slab(k, L, W, 1.3, G, 0, holes.map(wellOf), ['tiles', SKIN.path], ['grain', SKIN.soil]);
    waysOut(f, G);
    if (real?.inside) { k.done(f.root, all, true); people(f, Array.from({ length: 700 }, (): [number, number, number] => [(rnd() - 0.5) * 240, (rnd() - 0.5) * 100, rnd() * 7]).filter(([x, z]) => within(real.street, x, z)), outs.map((o): Kit['shade'][number] => [o.at[0], o.at[1], 30, 30, 0]), G, true); return; }
    k.box(L, 0.03, 11.6, 0, 0.175, 0, 'grain', SKIN.road);
    for (const e of [-1, 1]) {
      k.box(L, 0.1, 0.25, 0, 0.2, e * 5.9, 'grain', SKIN.stone).box(L, 0.012, 0.12, 0, 0.197, e * 5.4, 'matt', SKIN.yellow).box(L / 2 - 5, 0.012, 0.1, e * (L / 4 + 2.5), 0.197, 0.12, 'matt', SKIN.yellow).box(L / 2 - 5, 0.012, 0.1, e * (L / 4 + 2.5), 0.197, -0.12, 'matt', SKIN.yellow);
      for (let x = -L / 2 + 1.5; x < L / 2; x += 5) if (Math.abs(x) > 5) k.box(2.4, 0.012, 0.13, x, 0.197, e * 2.9, 'matt', SKIN.white);
    }
    for (let z = -5; z <= 5; z++) k.box(4, 0.013, 0.52, 0, 0.198, z, 'matt', SKIN.white);
    const list = exits.filter((e) => canWrite(e.id));
    holes.forEach(({ x, z, s }, n) => entrance(k, x, z, s, list[n]?.id ?? '', G));
    const over = levels[street - 1];
    if (over) for (const x of along([-26, -13, 13, 26], 13)) for (const z of [-7.2, 7.2]) k.soft(1.2, falls[street - 1]! - (over.kind === 'plats' ? 1.7 : 0.7) - G, 1.2, x, G, z, 'grain', SKIN.stone, 0.12); // what is above stands on them
    const kerb = W / 2 - 2;
    if (!up) for (const [x, e, r] of [[-27.8, 1, 1.5], [-6, 1, 1.9], [0, 1, 1.5], [6.5, 1, 1.8], [-27.8, -1, 1.4], [-6, -1, 1.8], [1, -1, 1.6], [7.5, -1, 1.8], [27.8, -1, 1.6], [27.8, 1, 1.5]] as const) for (const o of real ? [-58, 0, 58] : [0]) if (!real || (within(real.street, x + o, e * kerb) && !real.out.some((q) => q.up && Math.hypot(q.at[0] - x - o, q.at[1] - e * kerb) < 18))) tree(k, x + o, G, e * kerb, r);
    for (const x of along([-20, -8, 8, 20], 13)) for (const e of [-1, 1]) k.tube(0.09, 5.4, x, G, e * 6.5, 'matt', SKIN.dark, 0.06, 10).box(0.1, 0.1, 1.9, x, 5.5, e * 5.7, 'matt', SKIN.dark).box(0.28, 0.08, 0.8, x, 5.43, e * 5, 'lamp', SKIN.lamp);
    const wheel = (x: number, z: number, r: number) => k.add(new THREE.CylinderGeometry(r, r, 0.24, 24).rotateX(Math.PI / 2), 'matt', SKIN.black, x, 0.19 + r, z);
    const car = (x: number, z: number, tint: string, d: 1 | -1) => {
      const shape = (p: number[][]) => { const q = new THREE.Shape(); q.moveTo(p[0]![0]! * d, p[0]![1]!); for (const a of p.slice(1)) if (a.length > 2) q.quadraticCurveTo(a[0]! * d, a[1]!, a[2]! * d, a[3]!); else q.lineTo(a[0]! * d, a[1]!); q.closePath(); return q; };
      k.side(shape([[-2.15, 0.12], [-2.2, 0.5], [-2.18, 0.82, -1.8, 0.86], [1.15, 0.88], [1.95, 0.8, 2.15, 0.62], [2.24, 0.5, 2.2, 0.12]]), 1.8, x, 0.32, z, 'shiny', tint, 0.09)
        .side(shape([[-1.75, 0.8], [-1.25, 1.3], [-1.15, 1.38, -0.9, 1.38], [0.35, 1.38], [0.55, 1.36, 0.7, 1.24], [1.3, 0.8]]), 1.6, x, 0.32, z, 'shiny', SKIN.black, 0.06)
        .side(shape([[-1.12, 1.34], [-1, 1.44, -0.8, 1.44], [0.25, 1.44], [0.42, 1.43, 0.5, 1.34]]), 1.5, x, 0.32, z, 'shiny', tint, 0.03);
      for (const a of [-1.35, 1.4]) for (const e of [-0.8, 0.8]) wheel(x + a * d, z + e, 0.33);
      for (const e of [-0.6, 0.6]) k.box(0.05, 0.12, 0.34, x + d * 2.18, 0.95, z + e, 'lamp', SKIN.lamp).box(0.05, 0.12, 0.3, x - d * 2.17, 0.98, z + e, 'matt', SKIN.red);
      k.shade.push([x, z, 4.6, 1.9, 1]);
    };
    car(-15, 1.5, SKIN.white, 1); car(17, 4.2, SKIN.red, 1); car(24.5, -1.5, SKIN.blue, -1); if (L > 140) { car(-58, 1.5, SKIN.blue, 1); car(66, 1.5, SKIN.white, 1); car(52, -4.2, SKIN.red, -1); }
    k.soft(11, 2.95, 2.5, -20.5, 0.55, -4.3, 'shiny', SKIN.teal, 0.2, 0).soft(11.03, 1.25, 2.53, -20.5, 1.65, -4.3, 'shiny', SKIN.black, 0.2, 0).soft(10, 0.16, 2, -20.5, 3.48, -4.3, 'matt', SKIN.white, 0.05, 1);
    for (const a of [-3.6, 3.2]) for (const e of [-1.08, 1.08]) wheel(-20.5 + a, -4.3 + e, 0.48);
    k.done(f.root, all, true); contact(f.root, L, W, 0.19, 0, k.shade.map(([a, b, c, d, s]) => [a, b, c, d, s * 0.55]), 0, 0);
    people(f, [...Array.from({ length: 40 * more }, (): [number, number, number] => [(rnd() - 0.5) * (L - 5), (rnd() > 0.5 ? 1 : -1) * (7.6 + rnd() * 1.4), rnd() * 7]), ...Array.from({ length: 5 }, (): [number, number, number] => [(rnd() - 0.5) * 3, (rnd() - 0.5) * 9, 1.57])], [...k.shade, ...doors.map((d): Kit['shade'][number] => [d.x + d.s * 6.5, d.z, 14.5, 4.4, 0])], 0.19, true);
  }

  for (const [i, f] of floors.entries()) {
    await breath();
    if (drawn) { drawFloor({ name, all, skin: SKIN, bed: BED, car: CAR, rnd, flight, escalator, lift, railing, gateRow, train, people }, f, i, drawn, levels[i]!.high); continue; }
    const l = f.level, next = levels[i + 1], holes = [...banks[i]!.map(holeOf), ...(next?.kind === 'street' ? outside.up.map(wellOf) : [])];
    if (real && l.ground && l.kind !== 'street') waysOut(f, 0.16);
    if (l.kind === 'street') road(f, l.exits); else if (l.plan) { if (l.kind === 'plats') platforms(f, i, holes, i ? banks[i - 1]! : []); realHall(f, i, holes, l.plan); } else if (l.kind !== 'plats') hall(f, i, holes, l.high > 0); else platforms(f, i, holes, i ? banks[i - 1]! : []);
    const k = new Kit();
    if (l.kind !== 'street') for (const h of holes) { // glass around each way down, open where one steps on
      const b = [...banks[i]!.map((x) => ({ from: x.x0, to: x.x1 })), ...outside.up.map((x) => ({ from: x.x, to: x.x + x.s }))][holes.indexOf(h)]!, far = b.to > b.from ? h[1] : h[0];
      for (const z of [h[2], h[3]]) railing(k, h[0], h[1], z, z, 6);
      railing(k, far, far, h[2], h[3], 1);
    }
    if (next) { const at = l.kind === 'plats' ? BED - 0.63 : l.kind === 'street' ? -1.2 : -0.75, half = Math.min(width(l), width(next)) / 2; for (let x = 12 * Math.round(-L / 30); x <= L / 2 - 6; x += 12) for (let z = -half + 7; z < half; z += 9.4) k.box(9, 0.08, 0.24, x, at, z, 'lamp', SKIN.lamp); } // the lamps under this floor light the one below
    // The way up belongs to where it starts, so it stays when what is above is lifted away
    if (i) {
      const rise = falls[i - 1]!, above = levels[i - 1]!;
      for (const s of l.kind === 'street' ? outside.up : above.kind === 'street' ? outside.down : []) flight(k, s.x + s.s * 0.2, rise + (above.kind === 'street' ? 0.16 : 0), s.x + s.s * 14.2, l.kind === 'street' ? 0.16 : 0, s.z, 3.2);
      for (const b of banks[i - 1]!) { if (real) flight(k, b.x0, rise, b.x1, 0, b.z - 0.8, 1.5); else escalator(f, k, b.x0, rise, b.x1, 0, b.z - 0.8, true); escalator(f, k, b.x0, rise, b.x1, 0, b.z + 0.8, !!real && b.x1 > b.x0); }
    }
    k.done(f.root, all);
    const dark = new Kit();
    for (const h of [...holes, ...(l.kind === 'street' && down ? outside.down.map(wellOf) : [])]) dark.box(h[1] - h[0] + 0.1, 0.05, h[3] - h[2] + 0.1, (h[0] + h[1]) / 2, -1.78, (h[2] + h[3]) / 2, 'matt', SKIN.black).box(h[1] - h[0] + 0.1, 1.1, 0.05, (h[0] + h[1]) / 2, -1.25, h[2] - 0.05, 'matt', SKIN.black).box(h[1] - h[0] + 0.1, 1.1, 0.05, (h[0] + h[1]) / 2, -1.25, h[3] + 0.05, 'matt', SKIN.black).box(0.05, 1.1, h[3] - h[2] + 0.1, h[0] - 0.05, -1.25, (h[2] + h[3]) / 2, 'matt', SKIN.black).box(0.05, 1.1, h[3] - h[2] + 0.1, h[1] + 0.05, -1.25, (h[2] + h[3]) / 2, 'matt', SKIN.black);
    for (const b of banks[i]!) flight(dark, b.x0, 0, b.x0 + Math.sign(b.x1 - b.x0) * 2.9, -1.7, b.z, 3); // its first steps, for a level seen alone
    dark.done(f.pit, all);
  }

  const at = new THREE.Matrix4();
  return {
    root, floors, view: drawn ? around(floors.flatMap(({ view: v }) => [[v.x - v.w / 2, v.z - v.d / 2], [v.x + v.w / 2, v.z + v.d / 2]] as const)) : real ? around([...real.street, ...levels.flatMap((l) => l.plan?.walls ?? [])]) : { x: 0, z: 0, w: L, d: W }, long: real ? Math.max(L, 2 * Math.max(...real.walls.map((w) => Math.abs(w[0])))) : L, top: (floors[0]?.level.kind === 'plats' ? 5 : 6), foot: floors.at(-1)!.y, half: W / 2,
    step(t, where) {
      for (const f of floors) {
        if (!f.root.visible) continue;
        for (const o of f.trains) { // it glides in, waits, glides out and fades: never cut anywhere
          const e = where(o.side), seen = e === null ? 0 : Math.min(1, (1 - Math.abs(e)) * 1.6);
          o.root.visible = seen > 0.01; const gone = o.way * (e ?? 0) * o.far; o.root.position.x = gone * (o.to?.[0] ?? 1); if (o.to) o.root.position.z = gone * o.to[1];
          for (const m of o.own) if (m.opacity !== seen) m.opacity = seen;
        }
        for (const s of f.steps) {
          const n = s.mesh.count, q = (t * 1.375) % 1;
          for (let i = 0; i < n; i++) { const w = (i + (s.up ? 1 - q : q)) / n; s.mesh.setMatrixAt(i, at.makeTranslation(s.x0 + (s.x1 - s.x0) * w, s.y0 + (s.y1 - s.y0) * w - 0.1, s.z)); }
          s.mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
    seen(camera, on) { // the walls on this side are open, and in the view of all levels the nearer train would hide the platform
      floors.forEach((f, i) => {
        for (const w of f.walls) w.root.visible = w.x * camera.x + w.z * camera.z < (w.far ?? (w.x ? L * 0.42 : f.half * 0.6));
        if (on < 0) for (const o of f.trains) if (Math.sign(o.e) === Math.sign(camera.z) && Math.abs(camera.z) > 25 && Math.abs(o.e) > f.half - 6) o.root.visible = false;
        f.pit.visible = i === on; f.roof.visible = on < 0;
      });
    },
    dispose() { root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); if (o.material instanceof THREE.MeshBasicMaterial) { o.material.map?.dispose(); o.material.dispose(); } } }); for (const x of trash) x.dispose(); },
  };
}
