// A station to look into: its levels one above the other, each with what one finds there. Which lines run on which level, their
// platforms, colours and exits come from the map (levels.ts); halls, stairs and shops are typical, not a plan of the real ones.
// Metres; x along the tracks, z across them.
import * as THREE from 'three/webgpu';
import { inkOn } from '../map/labels.ts';
import { canWrite, contact, Kit, looks, slab, wide, type Hole, type Looks } from './kit.ts';
import type { Exit, Level, Side } from './levels.ts';

const L = 60, SLIM = 23.4, STREET = 34; // the length; the width of a platform with its tracks; of a street
const PLAT = 6.15, TRACK = 7.95; // half a platform; from its middle to a track
const CAR = 22.4, BED = -1.15;
const RISE = Math.tan(Math.PI / 6);
const SKIN = { white: '#f1eee8', wall: '#dcd8cf', stone: '#cbc6bc', cut: '#6d6861', dark: '#33363b', black: '#17181b', steel: '#b9bdc2', rubber: '#24262a', step: '#6f7378', glass: '#d3e8ec', yellow: '#efb91c', hall: '#d6d0c5', plat: '#c6c4bf', bed: '#77736d', rail: '#8f8981',
  road: '#4d4f54', path: '#c6b9a6', soil: '#9a7452', bark: '#7a5c44', leaf: '#5f9150', leaf2: '#7aa85a', grass: '#7fa35c', wood: '#b98a5a', lamp: '#fff3df', screen: '#3fb3c4', shop: '#ffd9a0', teal: '#0e8f79', red: '#c8433c', blue: '#3b6fa8', amber: '#e79a3c', night: '#23282d' };
const SHOPS = ['Coffee', 'Books', 'Bakery', 'Flowers'];

export type Train = { side: Side; root: THREE.Group; own: THREE.Material[]; e: number; way: 1 | -1; far: number };
type Steps = { mesh: THREE.InstancedMesh; x0: number; y0: number; x1: number; y1: number; z: number; up: boolean };
export type Floor = { level: Level; root: THREE.Group; y: number; half: number; walls: { root: THREE.Group; x: number; z: number }[]; trains: Train[]; steps: Steps[]; pit: THREE.Group };
export type Model = { root: THREE.Group; floors: Floor[]; top: number; foot: number; half: number; step(t: number, where: (s: Side) => number | null): void; // t in seconds; where a train is on its way through, -1 to 1
   seen(camera: THREE.Vector3, on: number): void; dispose(): void };

const breath = () => new Promise<void>((go) => setTimeout(go, 0));

// It takes a phone a second or more, so the screen gets a turn after each level
export async function build(name: string, levels: Level[], sheet: THREE.Texture): Promise<Model> {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = <V,>(a: readonly V[]) => a[Math.floor(rnd() * a.length)]!;
  const all = looks(sheet), root = new THREE.Group(), trash: { dispose(): void }[] = Object.values(all);
  const most = Math.max(1, ...levels.filter((l) => l.kind === 'plats').map((l) => l.rows.length)), W = Math.max(STREET, most * SLIM);
  const width = (l: Level) => (l.kind === 'plats' ? l.rows.length * SLIM : W);
  const middle = (l: Level, row: number) => (row - (l.rows.length - 1) / 2) * SLIM;
  const falls = levels.map((l) => (l.kind === 'street' ? 8.5 : l.kind === 'hall' ? 10 : 9.6)); // from here to the next one below
  const street = levels.findIndex((l) => l.kind === 'street');
  let y = 0;
  const floors = levels.map((level, i): Floor => {
    const f: Floor = { level, root: new THREE.Group(), y, half: width(level) / 2, walls: [], trains: [], steps: [], pit: new THREE.Group() };
    y -= falls[i]!;
    root.add(f.root); f.root.position.y = f.y; f.root.add(f.pit);
    return f;
  });
  const [down, up] = [levels[street + 1], levels[street - 1]].map(Boolean) as [boolean, boolean];

  // ---------- the ways between two levels ----------
  const side = W / 2 - 4; // where the stairs to the street are
  type Stair = { x: number; z: number; s: 1 | -1 };
  const stairs = (sides: number[]): Stair[] => sides.flatMap((z) => [{ x: -24.5, z, s: 1 as const }, { x: 24.5, z, s: -1 as const }]);
  const outside = { down: stairs(down && up ? [side] : [side, -side]), up: stairs(down && up ? [-side] : [side, -side]) }; // where both lead from the street, one pavement each
  type Bank = { x0: number; x1: number; z: number };
  const lane = (i: number) => (i % 2 ? 1.9 : -1.9); // the ways down of two levels lie side by side
  const banks = levels.map((l, i): Bank[] => {
    const next = levels[i + 1];
    if (!next || l.kind === 'street' || next.kind === 'street') return [];
    const long = falls[i]! / RISE, at = i % 2 ? [[-25.4, -25.4 + long], [25.4, 25.4 - long]] : [[-7.4, -7.4 - long], [7.4, 7.4 + long]];
    const rows = l.kind === 'plats' ? l.rows.map((_, r) => middle(l, r)) : next.rows.map((_, r) => middle(next, r));
    const land = next.kind === 'plats' ? next.rows.map((_, r) => middle(next, r)) : null;
    return rows.filter((z) => !land || land.some((q) => Math.abs(q - z) < 0.1)).flatMap((z) => at.map(([x0, x1]) => ({ x0: x0!, x1: x1!, z: z + lane(i) })));
  });
  const holeOf = ({ x0, x1, z }: Bank): Hole => { const s = Math.sign(x1 - x0), a = x0 - s * 0.1, b = x0 + (x1 - x0) * 0.74; return [Math.min(a, b), Math.max(a, b), z - 1.65, z + 1.65]; };
  const wellOf = ({ x, z, s }: Stair): Hole => [Math.min(x, x + s * 13.2), Math.max(x, x + s * 13.2), z - 1.75, z + 1.75];
  const LIFT: Hole = [-1.2, 1.2, -1.2, 1.2];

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
  function escalator(f: Floor, k: Kit, x0: number, y0: number, x1: number, y1: number, z: number, goesUp: boolean) {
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
    f.steps.push({ mesh, x0, y0, x1, y1, z, up: goesUp });
  }
  function lift(k: Kit, z: number, h: number) {
    for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) k.box(0.14, h, 0.14, a * 1.15, h / 2, z + b * 1.15, 'shiny', SKIN.steel);
    for (const e of [-1, 1]) { k.box(2.3, h, 0.05, 0, h / 2, z + e * 1.15, 'glass', SKIN.glass).box(0.05, h, 2.3, e * 1.15, h / 2, z, 'glass', SKIN.glass).box(0.5, 0.22, 0.06, 0, 2.55, z + e * 1.29, 'lamp', SKIN.screen); for (const at of [0.06, h - 0.07]) k.box(2.44, 0.14, 0.14, 0, at, z + e * 1.15, 'shiny', SKIN.steel).box(0.14, 0.14, 2.44, e * 1.15, at, z, 'shiny', SKIN.steel); }
    k.box(2.5, 0.3, 2.5, 0, 2.55, z, 'shiny', SKIN.steel); k.shade.push([0, z, 2.6, 2.6, 0.6]);
  }
  const railing = (k: Kit, x0: number, x1: number, z0: number, z1: number, posts: number) => {
    const [mx, mz, w, d] = [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0];
    k.box(Math.max(w, 0.04), 0.95, Math.max(d, 0.04), mx, 0.5, mz, 'glass', SKIN.glass).box(w + 0.08, 0.07, d + 0.09, mx, 1, mz, 'shiny', SKIN.steel);
    for (let q = 0; q <= posts; q++) k.box(0.06, 1, 0.06, x0 + (w * q) / posts, 0.5, z0 + (d * q) / posts, 'shiny', SKIN.steel);
  };
  const column = (k: Kit, x: number, z: number, h: number, tint: string, r = 0.45) => { k.tube(r, h, x, 0, z, 'shiny', tint).tube(r + 0.05, 0.35, x, 0, z, 'shiny', SKIN.steel).add(new THREE.CylinderGeometry(r + 0.3, r, 0.5, 24), 'shiny', tint, x, h - 0.25, z); };
  // A dark sign across the way, on two posts. Each part: a number in its colour, then words
  function sign(k: Kit, x: number, z: number, w: number, parts: { side?: Side; words?: string }[]) {
    k.box(0.14, 0.95, w, x, 3.45, z, 'matt', SKIN.black);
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
    k.box(wide(name) * size + 1.2, size * 1.5, 0.06, 0, h, z, 'matt', SKIN.night).text(name, size, 0, h, z + e * 0.05, e > 0 ? 0 : Math.PI, '#ffffff');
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

  function train(s: Side): Pick<Train, 'root' | 'own'> { // two whole cars with a cab at both ends; never cut anywhere
    const own = looks(sheet), group = new THREE.Group(), k = new Kit(), tint = s.marks[0]!.colour;
    const hull = new THREE.Shape(); hull.moveTo(-1.5, 0); hull.lineTo(-1.55, 1.2); hull.lineTo(-1.5, 2.6); hull.quadraticCurveTo(-1.42, 3.05, -0.9, 3.2); hull.lineTo(0.9, 3.2); hull.quadraticCurveTo(1.42, 3.05, 1.5, 2.6); hull.lineTo(1.55, 1.2); hull.lineTo(1.5, 0); hull.closePath();
    const along = (deep: number) => new THREE.ExtrudeGeometry(hull, { depth: deep, bevelEnabled: false, curveSegments: 6 }).rotateY(Math.PI / 2);
    for (const c of [-CAR / 2, CAR / 2]) {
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
    k.box(0.7, 2.7, 2.5, 0, 1.45, 0, 'matt', SKIN.black);
    for (const e of [-1, 1]) {
      const nose = along(0.7), p = nose.getAttribute('position');
      for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.3) p.setXYZ(i, p.getX(i) - Math.max(0, p.getY(i) - 1) * 0.16, 0.12 + p.getY(i) * 0.9, p.getZ(i) * 0.9);
      if (e < 0) nose.rotateY(Math.PI);
      const x = e * (CAR - 0.25);
      k.smoothed(nose, 'shiny', tint, x, 0, 0).add(new THREE.PlaneGeometry(2.3, 1.15).rotateX(-0.177), 'shiny', '#14171b', x + e * 0.55, 2.08, 0, (e * Math.PI) / 2);
      for (const z of [-0.95, 0.95]) k.add(new THREE.CircleGeometry(0.13, 18), 'lamp', '#ffffff', x + e * 0.712, 0.72, z, (e * Math.PI) / 2);
    }
    k.done(group, own);
    for (const m of Object.values(own)) { m.transparent = true; trash.push(m); }
    return { root: group, own: Object.values(own) };
  }

  // ---------- levels ----------
  const wall = (f: Floor, x: number, z: number) => { const g = new THREE.Group(); f.root.add(g); f.walls.push({ root: g, x, z }); return g; };

  function hall(f: Floor, i: number, holes: Hole[], above: boolean) {
    const k = new Kit(), h = (above ? falls[i - 1]! : falls[street]!) - 0.7, ways = [...(levels[i + 1]?.kind === 'street' ? outside.up : []), ...(levels[i - 1]?.kind === 'street' ? outside.down : [])];
    slab(k, L, W, 0.7, 0, 0, [...holes, LIFT], ['tiles', SKIN.hall], ['grain', SKIN.cut]);
    for (const x of [-26.5, -9, 9, 26.5]) for (const z of [-6.2, 6.2]) column(k, x, z, h, SKIN.white, 0.5);
    const paid = Math.max(8.4, W / 2 - 8.6);
    for (const z of [-paid, paid]) gates(k, z, [[-17, 5], [0, 7], [17, 5]]);
    for (const x of [-28.5, 28.5]) railing(k, x, x, -paid, paid, 6);
    const back = W / 2 - 0.9;
    for (const e of [-1, 1]) for (let n = 0; n < 6; n++) { const [x, z] = [(n - 2.5) * 1.35 - e * 4.5, e * back]; k.soft(1.1, 2, 0.8, x, 0, z, 'matt', n % 2 ? SKIN.teal : SKIN.white, 0.08, 0.9).box(0.7, 0.55, 0.04, x, 1.45, z - e * 0.41, 'lamp', SKIN.screen); }
    ([[-6.5, -1, 8], [6.8, 1, 8], [-25.8, 1, 6.5], [25.8, -1, 6.5]] as const).forEach(([x, e, w], n) => {
      const z = e * (W / 2 - 1.95), front = z - e * 1.51;
      k.soft(w, 3.1, 3, x, 0, z, 'matt', SKIN.white, 0.1, 0.9).soft(w + 0.2, 0.22, 3.1, x, 3.1, z, 'matt', SKIN.dark, 0.05, 0).box(w - 0.8, 1.9, 0.04, x, 1.35, front, 'lamp', SKIN.shop).box(w - 0.4, 0.62, 0.05, x, 2.72, front, 'matt', SKIN.night).text(SHOPS[n]!, 0.4, x, 2.72, front - e * 0.04, e > 0 ? Math.PI : 0, '#ffe6bd');
      for (let q = 1; q < 4; q++) k.box(0.08, 2, 0.1, x - w / 2 + (q * w) / 4, 1.35, front - e * 0.02, 'matt', SKIN.black);
    });
    k.soft(4.4, 1.1, 1.6, 0, 0, 5, 'matt', SKIN.teal, 0.1, 0.8).soft(4.7, 0.1, 1.9, 0, 1.1, 5, 'matt', SKIN.white, 0.04, 0);
    lift(k, 0, h);
    const sides = levels.filter((l) => l.kind === 'plats' && l.high > 0 === f.level.high > 0).flatMap((l) => l.rows.flat()).filter((s): s is Side => !!s), said = [...new Map(sides.filter(label).map((s) => [label(s), { side: s }])).values()];
    for (const [x, its] of [[-6, said.slice(0, 5)], [6, said.length > 5 ? said.slice(5, 10) : said]] as const) sign(k, x, 0, 7.4, [{ words: name }, ...its]);
    for (const e of [-1, 1]) {
      const n = new Kit(), z = e * (W / 2 - 0.25);
      if (above) n.box(L, h, 0.1, 0, h / 2, z, 'glass', SKIN.glass); else n.box(L, h, 0.5, 0, h / 2, z, 'wall', SKIN.wall);
      for (let q = 0; above && q <= 10; q++) n.box(0.16, h, 0.2, -L / 2 + 0.1 + (q * (L - 0.2)) / 10, h / 2, z, 'shiny', SKIN.steel);
      n.box(L - 0.08, 0.3, 0.56, 0, 0.15, z, 'matt', SKIN.dark);
      board(n, h / 2 + 0.3, z - e * 0.28, -e);
      for (let q = 0; !above && q < 5; q++) if (q !== 2) poster(n, q, -14.5 + q * 7.2, 3.6, z - e * 0.28, -e);
      n.done(wall(f, 0, e), all);
      const w = new Kit();
      if (above) w.box(0.1, h, W, e * (L / 2 - 0.25), h / 2, 0, 'glass', SKIN.glass).box(0.2, 0.3, W, e * (L / 2 - 0.25), h - 0.15, 0, 'shiny', SKIN.steel); else w.box(0.5, h, W, e * (L / 2 - 0.25), h / 2, 0, 'wall', SKIN.wall);
      w.done(wall(f, e, 0), all);
    }
    const busy = [...k.shade, ...clear(holes), ...ways.map((s): Kit['shade'][number] => [s.x + s.s * 9, s.z, 14, 3.6, 0])];
    k.done(f.root, all); contact(f.root, L, W, 0, 0, k.shade);
    people(f, Array.from({ length: 84 }, () => [(rnd() - 0.5) * 54, (rnd() > 0.5 ? 1 : -1) * (rnd() > 0.4 ? paid + 1.4 + rnd() * 3 : 3 + rnd() * (paid - 6)), rnd() * 7]), busy);
  }
  const clear = (holes: Hole[]): Kit['shade'] => holes.map(([a, b, c, d]) => [(a + b) / 2, (c + d) / 2, b - a + 3, d - c, 0]);
  function gates(k: Kit, z: number, at: [number, number][]) {
    let x = -28.5;
    for (const [a, b] of [...at.map(([m, n]) => [m - n / 2, m + n / 2]), [28.5, 28.5]] as [number, number][]) { if (a > x) railing(k, x, a, z, z, Math.max(1, Math.round((a - x) / 2.4))); x = b; }
    for (const [m, n] of at) for (let i = 0; i <= n; i++) {
      const q = m - n / 2 + i;
      k.on(0.26, 1.02, 1.7, q, 0, z, 'shiny', SKIN.steel, 0.8).box(0.28, 0.05, 1.72, q, 1.04, z, 'matt', SKIN.black);
      for (const e of [-0.5, 0.5]) k.box(0.2, 0.03, 0.3, q, 1.08, z + e, 'lamp', SKIN.screen);
      if (i < n) k.box(0.34, 0.62, 0.04, q + 0.3, 0.72, z, 'matt', SKIN.red).box(0.34, 0.62, 0.04, q + 0.7, 0.72, z, 'matt', SKIN.red);
    }
  }

  function platforms(f: Floor, i: number, holes: Hole[], landing: Bank[]) {
    const { level: l } = f, up1 = l.high > 0, k = new Kit(), h = (i && !up1 ? falls[i - 1]! : 9.6) - 1.8, wideAll = l.rows.length * SLIM;
    const shafts = l.rows.map((_, r): Hole => { const z = middle(l, r); return [-1.2, 1.2, z - 1.2, z + 1.2]; });
    slab(k, L, wideAll, 0.55, BED, 0, [...holes, ...shafts], ['grain', SKIN.bed], ['grain', SKIN.cut]);
    l.rows.forEach(([a, b], r) => {
      const z0 = middle(l, r), open = b ? 0 : SLIM / 2 - PLAT; // where no train stops, the platform goes on to the wall
      const mine = (p: Hole) => Math.abs((p[2] + p[3]) / 2 - z0) < PLAT, own = [...holes.filter(mine), shafts[r]!];
      slab(k, L, PLAT * 2 + open, 1.14, 0, z0 - open / 2, own, ['tiles', SKIN.plat], ['grain', SKIN.stone]);
      const free = (x: number) => !holes.some((p) => mine(p) && x > p[0] - 1.2 && x < p[1] + 1.2) && Math.abs(x) > 2.6 && !landing.some((p) => Math.abs(p.z - z0) < PLAT && x > Math.min(p.x0, p.x1) - 1 && x < Math.max(p.x0, p.x1) + 1);
      const tint = b && a.marks[0]!.colour !== b.marks[0]!.colour ? SKIN.white : a.marks[0]!.colour;
      for (const x of [-22, -15, -8.6, -4.6, 4.6, 8.6, 15, 22].filter(free)) column(k, x, z0, up1 ? 4.7 : h, tint);
      for (const x of [-18.5, -12, 12, 18.5].filter(free)) { k.on(2.4, 0.08, 0.5, x, 0.42, z0, 'matt', SKIN.wood, 0.8); for (const s of [-0.9, 0.9]) k.box(0.07, 0.42, 0.4, x + s, 0.21, z0, 'shiny', SKIN.steel); }
      lift(k, z0, up1 ? 4.7 : h);
      for (const x of [-28.2, 28.2]) sign(k, x, z0, 5.6, [a, ...(b ? [b] : [])].map((s) => ({ side: s, words: s.to[0]?.replace(/^By /, '') ?? 'Arrivals' })));
      ([[a, 1], [b, -1]] as const).forEach(([s, e]) => {
        if (!s) return;
        const z = z0 + e * TRACK, edge = z0 + e * (PLAT - 0.28), line = s.marks[0]!.colour;
        k.box(L - 0.02, 0.03, 0.8, 0, 0.012, z0 + e * (PLAT - 1.15), 'tiles', SKIN.yellow).box(L, 0.22, 2.6, 0, BED + 0.11, z, 'grain', SKIN.stone);
        for (const q of [-0.72, 0.72]) k.box(L, 0.17, 0.09, 0, BED + 0.3, z + q, 'shiny', SKIN.rail);
        for (let x = -L / 2 + 0.5; x < L / 2; x += 1.1) k.box(0.28, 0.08, 2.3, x, BED + 0.25, z, 'matt', SKIN.dark);
        for (const c of [-1.5, -0.5, 0.5, 1.5]) for (const d of [-8.4, -2.8, 2.8, 8.4]) {
          const x = c * CAR + d;
          if (Math.abs(x) > L / 2 - 1.5) continue;
          for (const q of [-1, 1]) k.box(0.14, 2.15, 0.2, x + q * 1.06, 1.07, edge, 'shiny', SKIN.steel);
          k.box(2.1, 2.05, 0.05, x, 1.03, edge, 'glass', SKIN.glass).box(0.03, 2.05, 0.07, x, 1.03, edge, 'shiny', SKIN.steel);
          if (x + 4.7 < L / 2) k.box(3.5, 2.05, 0.05, x + 2.8, 1.03, edge, 'glass', SKIN.glass);
        }
        for (const x of [-1, 1]) k.box(0.2, 2.6, 0.34, x * (L / 2 - 0.3), 1.3, edge, 'shiny', SKIN.steel);
        k.box(L - 0.6, 0.5, 0.34, 0, 2.38, edge, 'shiny', SKIN.steel).box(L - 0.62, 0.13, 0.37, 0, 2.2, edge, 'matt', line);
        const to = s.to[0] ?? 'Trains end here';
        for (const x of [-20, 0, 20]) for (const q of [1, -1]) {
          const face = edge + e * q * 0.18, turn = e * q > 0 ? 0 : Math.PI, from = x - 3 * Math.cos(turn);
          k.box(6.4, 0.38, 0.02, x, 2.44, face, 'matt', '#f7f7f5');
          if (label(s)) k.box(0.1 + Math.max(0.34, wide(label(s)) * 0.24 + 0.14), 0.32, 0.02, from + 0.25 * Math.cos(turn), 2.44, face + e * q * 0.008, 'matt', line).text(label(s), 0.22, from + 0.25 * Math.cos(turn), 2.44, face + e * q * 0.024, turn, inkOn(line));
          if (canWrite(to)) k.text(to, Math.min(0.22, 5.2 / wide(to)), from + 0.7 * Math.cos(turn), 2.44, face + e * q * 0.016, turn, SKIN.black, 'left');
        }
        const made = train(s);
        made.root.position.set(0, 0.04, z); f.root.add(made.root);
        f.trains.push({ ...made, side: s, e: z, way: e as 1 | -1, far: L / 2 - CAR - 1.4 });
        const pit = new THREE.Group(); f.root.add(pit); contact(pit, L - 0.5, 5.2, BED, z0 + e * (PLAT + 2.6), [[0, z0 + e * (PLAT + 2.6), L, 3, 0.9]], 0.25);
      });
      const shade = k.shade.filter((s) => Math.abs(s[1] - z0) < PLAT);
      contact(f.root, L, PLAT * 2, 0, z0, shade);
      people(f, Array.from({ length: 72 }, () => [(rnd() - 0.5) * 55, z0 + (rnd() > 0.5 ? 1 : -1) * (2.7 + rnd() * 1.7), rnd() * 7]), [...shade, ...clear(holes), ...landing.map((p): Kit['shade'][number] => [(p.x0 + p.x1) / 2, p.z, Math.abs(p.x1 - p.x0) + 3, 3.4, 0])]);
      if (up1) { // a roof over the platform, on its own columns
        for (const e of [-1, 1]) k.box(L - 1, 0.16, 0.16, 0, 4.85, z0 + e * 5.2, 'shiny', SKIN.steel);
        for (let q = 0; q <= 10; q++) k.box(0.12, 0.14, 10.6, -L / 2 + 0.6 + (q * (L - 1.2)) / 10, 4.8, z0, 'shiny', SKIN.steel);
        k.box(L - 1, 0.06, 10.8, 0, 4.96, z0, 'glass', SKIN.glass);
      }
    });
    // the walls behind the tracks, in the colour of the line; above the ground only a low one
    for (const e of [-1, 1]) {
      const row = l.rows[e > 0 ? l.rows.length - 1 : 0]!, s = (e > 0 ? row[0] : row[1]) ?? row[0], line = s.marks[0]!.colour, z = e * (wideAll / 2 - 0.2), n = new Kit(), high = up1 ? 1.1 : h;
      n.box(L, high - BED, 0.4, 0, (BED + high) / 2, z, up1 ? 'grain' : 'wall', up1 ? SKIN.stone : SKIN.wall).box(L - 0.08, 0.5, 0.5, 0, BED + 0.25, z, 'matt', SKIN.dark);
      const [tall, at, most] = up1 ? [0.66, 0.62, 0.5] : [1.1, 1.75, 0.85];
      n.box(L - 0.08, tall, 0.46, 0, at, z, 'matt', line);
      for (const x of [-19, 0, 19]) n.text(name, Math.min(most, 11 / Math.max(1, wide(name))), x, at, z - e * 0.25, e > 0 ? Math.PI : 0, inkOn(line));
      board(n, 3.95, z - e * 0.23, -e); // above the trains that stand before it
      if (up1) for (const x of [-2.5, 2.5]) n.box(0.16, 3, 0.16, x, 2.4, z, 'shiny', SKIN.steel);
      if (!up1) for (const x of [-9.5, 9.5]) poster(n, (x > 0 ? 2 : 0) + (e > 0 ? 1 : 0), x, 3.7, z - e * 0.23, -e);
      n.done(wall(f, 0, e), all);
      if (up1) continue;
      const shape = new THREE.Shape([[-wideAll / 2, BED], [wideAll / 2, BED], [wideAll / 2, h], [-wideAll / 2, h]].map(([a, b]) => new THREE.Vector2(a, b))), w = new Kit(); // the ends, with the mouths of the tunnels
      l.rows.forEach((sides, r) => sides.forEach((s1, q) => {
        if (!s1) return;
        const m = -(middle(l, r) + (q ? -TRACK : TRACK)), arch = new THREE.Path();
        arch.moveTo(m - 1.95, BED + 0.02); arch.lineTo(m + 1.95, BED + 0.02); arch.lineTo(m + 1.95, 2.3); arch.absarc(m, 2.3, 1.95, 0, Math.PI, false); arch.closePath(); shape.holes.push(arch);
        w.box(0.05, 5.6, 4.2, e * (L / 2 - 0.02), 1.6, -m, 'matt', '#08080a');
      }));
      w.add(new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: false, curveSegments: 12 }).rotateY(Math.PI / 2), 'wall', SKIN.wall, e > 0 ? L / 2 - 0.4 : -L / 2);
      w.done(wall(f, e, 0), all);
    }
    k.done(f.root, all);
  }

  function road(f: Floor, exits: Exit[]) {
    const k = new Kit(), holes = down ? outside.down : [], doors = [...holes, ...(up ? outside.up : [])], G = 0.16;
    slab(k, L, W, 1.3, G, 0, holes.map(wellOf), ['tiles', SKIN.path], ['grain', SKIN.soil]);
    k.box(L, 0.03, 11.6, 0, 0.175, 0, 'grain', SKIN.road);
    for (const e of [-1, 1]) {
      k.box(L, 0.1, 0.25, 0, 0.2, e * 5.9, 'grain', SKIN.stone).box(L, 0.012, 0.12, 0, 0.197, e * 5.4, 'matt', SKIN.yellow).box(L / 2 - 5, 0.012, 0.1, e * (L / 4 + 2.5), 0.197, 0.12, 'matt', SKIN.yellow).box(L / 2 - 5, 0.012, 0.1, e * (L / 4 + 2.5), 0.197, -0.12, 'matt', SKIN.yellow);
      for (let x = -L / 2 + 1.5; x < L / 2; x += 5) if (Math.abs(x) > 5) k.box(2.4, 0.012, 0.13, x, 0.197, e * 2.9, 'matt', SKIN.white);
    }
    for (let z = -5; z <= 5; z++) k.box(4, 0.013, 0.52, 0, 0.198, z, 'matt', SKIN.white);
    const [entry, list] = [name, exits.filter((e) => canWrite(e.id))];
    holes.forEach(({ x, z, s }, n) => {
      const len = 13.4, mx = x + (s * len) / 2, id = list[n]?.id ?? '';
      for (const e of [-1, 1]) { k.on(len, 0.9, 0.2, mx, G, z + e * 1.85, 'matt', SKIN.white, 0.5).box(len, 1.5, 0.05, mx, 1.8, z + e * 1.85, 'glass', SKIN.glass).box(len + 1.6, 0.16, 0.16, mx - s * 0.4, 2.92, z + e * 2.2, 'shiny', SKIN.steel); for (let i = 0; i <= 4; i++) k.box(0.1, 2.7, 0.1, x + (s * i * len) / 4, 1.5, z + e * 1.85, 'shiny', SKIN.steel); }
      k.on(0.2, 0.9, 3.9, x + s * len, G, z, 'matt', SKIN.white, 0.5).box(0.05, 1.5, 3.7, x + s * len, 1.8, z, 'glass', SKIN.glass).box(len + 1.6, 0.1, 4.5, mx - s * 0.4, 2.95, z, 'glass', SKIN.glass).box(0.28, 0.8, 3.9, x - s * 0.2, 2.55, z, 'matt', SKIN.night);
      for (let i = 0; i <= 5; i++) k.box(0.1, 0.12, 4.4, x - s * 1.1 + (s * i * (len + 1.4)) / 5, 2.9, z, 'shiny', SKIN.steel);
      const [face, turn] = [x - s * 0.36, (-s * Math.PI) / 2];
      if (id) k.box(0.02, 0.56, Math.max(0.6, wide(id) * 0.42 + 0.3), face, 2.55, z - s * 1.35, 'lamp', '#ffb86b').text(id, 0.4, face - s * 0.03, 2.55, z - s * 1.35, turn, '#231500');
      if (canWrite(entry)) k.text(entry, Math.min(0.34, 2.4 / wide(entry)), face, 2.55, z - s * 0.85, turn, '#ffffff', 'left');
    });
    if (up) for (const x of [-26, -13, 13, 26]) for (const z of [-7.2, 7.2]) k.soft(1.2, falls[street - 1]! - 0.7 - G, 1.2, x, G, z, 'grain', SKIN.stone, 0.12); // what the hall above stands on
    const kerb = W / 2 - 2;
    const tree = (x: number, z: number, r: number) => {
      k.tube(0.16, 2.6, x, G, z, 'matt', SKIN.bark, 0.1, 8).on(1.5, 0.06, 1.5, x, G, z, 'matt', SKIN.grass, 0.3);
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, g = new THREE.IcosahedronGeometry(r * (0.55 + rnd() * 0.3), 2), p = g.getAttribute('position'), v = new THREE.Vector3();
        for (let j = 0; j < p.count; j++) { v.fromBufferAttribute(p, j); const n = 1 + 0.13 * Math.sin(v.x * 7 + i) * Math.sin(v.y * 8) * Math.cos(v.z * 7 + i); p.setXYZ(j, v.x * n, v.y * n * 0.85, v.z * n); }
        k.smooth(g, 'matt', i % 3 ? SKIN.leaf : SKIN.leaf2, x + (i ? Math.cos(a) * r * 0.5 : 0), 3.2 + r * 0.55 + (i % 3) * r * 0.3, z + (i ? Math.sin(a) * r * 0.5 : 0));
      }
    };
    if (!up) for (const [x, e, r] of [[-27.8, 1, 1.5], [-6, 1, 1.9], [0, 1, 1.5], [6.5, 1, 1.8], [-27.8, -1, 1.4], [-6, -1, 1.8], [1, -1, 1.6], [7.5, -1, 1.8], [27.8, -1, 1.6], [27.8, 1, 1.5]] as const) tree(x, e * kerb, r);
    for (const x of [-20, -8, 8, 20]) for (const e of [-1, 1]) k.tube(0.09, 5.4, x, G, e * 6.5, 'matt', SKIN.dark, 0.06, 10).box(0.1, 0.1, 1.9, x, 5.5, e * 5.7, 'matt', SKIN.dark).box(0.28, 0.08, 0.8, x, 5.43, e * 5, 'lamp', SKIN.lamp);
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
    car(-15, 1.5, SKIN.white, 1); car(17, 4.2, SKIN.red, 1); car(24.5, -1.5, SKIN.blue, -1);
    k.soft(11, 2.95, 2.5, -20.5, 0.55, -4.3, 'shiny', SKIN.teal, 0.2, 0).soft(11.03, 1.25, 2.53, -20.5, 1.65, -4.3, 'shiny', SKIN.black, 0.2, 0).soft(10, 0.16, 2, -20.5, 3.48, -4.3, 'matt', SKIN.white, 0.05, 1);
    for (const a of [-3.6, 3.2]) for (const e of [-1.08, 1.08]) wheel(-20.5 + a, -4.3 + e, 0.48);
    k.done(f.root, all, true); contact(f.root, L, W, 0.19, 0, k.shade.map(([a, b, c, d, s]) => [a, b, c, d, s * 0.55]), 0, 0);
    people(f, [...Array.from({ length: 40 }, (): [number, number, number] => [(rnd() - 0.5) * 55, (rnd() > 0.5 ? 1 : -1) * (7.6 + rnd() * 1.4), rnd() * 7]), ...Array.from({ length: 5 }, (): [number, number, number] => [(rnd() - 0.5) * 3, (rnd() - 0.5) * 9, 1.57])], [...k.shade, ...doors.map((d): Kit['shade'][number] => [d.x + d.s * 6.5, d.z, 14.5, 4.4, 0])], 0.19, true);
  }

  for (const [i, f] of floors.entries()) {
    await breath();
    const l = f.level, next = levels[i + 1], holes = [...banks[i]!.map(holeOf), ...(l.kind === 'hall' && next?.kind === 'street' ? outside.up.map(wellOf) : [])];
    if (l.kind === 'street') road(f, l.exits); else if (l.kind === 'hall') hall(f, i, holes, l.high > 0); else platforms(f, i, holes, i ? banks[i - 1]! : []);
    const k = new Kit();
    if (l.kind !== 'street') for (const h of holes) { // glass around each way down, open where one steps on
      const b = [...banks[i]!.map((x) => ({ from: x.x0, to: x.x1 })), ...outside.up.map((x) => ({ from: x.x, to: x.x + x.s }))][holes.indexOf(h)]!, far = b.to > b.from ? h[1] : h[0];
      for (const z of [h[2], h[3]]) railing(k, h[0], h[1], z, z, 6);
      railing(k, far, far, h[2], h[3], 1);
    }
    if (next) { const at = l.kind === 'plats' ? BED - 0.63 : l.kind === 'hall' ? -0.75 : -1.2, half = Math.min(width(l), width(next)) / 2; for (let x = -24; x <= 24; x += 12) for (let z = -half + 7; z < half; z += 9.4) k.box(9, 0.08, 0.24, x, at, z, 'lamp', SKIN.lamp); } // the lamps under this floor light the one below
    // The way up belongs to where it starts, so it stays when what is above is lifted away
    if (i) {
      const rise = falls[i - 1]!, above = levels[i - 1]!;
      for (const s of l.kind === 'street' ? outside.up : above.kind === 'street' ? outside.down : []) flight(k, s.x + s.s * 0.2, rise + (above.kind === 'street' ? 0.16 : 0), s.x + s.s * 14.2, l.kind === 'street' ? 0.16 : 0, s.z, 3.2);
      for (const b of banks[i - 1]!) { escalator(f, k, b.x0, rise, b.x1, 0, b.z - 0.8, true); escalator(f, k, b.x0, rise, b.x1, 0, b.z + 0.8, false); }
    }
    k.done(f.root, all);
    const dark = new Kit();
    for (const h of [...holes, ...(l.kind === 'street' && down ? outside.down.map(wellOf) : [])]) dark.box(h[1] - h[0] + 0.1, 0.05, h[3] - h[2] + 0.1, (h[0] + h[1]) / 2, -1.78, (h[2] + h[3]) / 2, 'matt', SKIN.black);
    dark.done(f.pit, all);
  }

  const at = new THREE.Matrix4();
  return {
    root, floors, top: (floors[0]?.level.kind === 'plats' ? 5 : 6), foot: floors.at(-1)!.y, half: W / 2,
    step(t, where) {
      for (const f of floors) {
        if (!f.root.visible) continue;
        for (const o of f.trains) { // it glides in, waits, glides out and fades: never cut anywhere
          const e = where(o.side), seen = e === null ? 0 : Math.min(1, (1 - Math.abs(e)) * 1.6);
          o.root.visible = seen > 0.01; o.root.position.x = o.way * (e ?? 0) * o.far;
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
        for (const w of f.walls) w.root.visible = w.x * camera.x + w.z * camera.z < (w.x ? L * 0.42 : f.half * 0.6);
        if (on < 0) for (const o of f.trains) if (Math.sign(o.e) === Math.sign(camera.z) && Math.abs(camera.z) > 25 && Math.abs(o.e) > f.half - 6) o.root.visible = false;
        f.pit.visible = i === on;
      });
    },
    dispose() { root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); if (o.material instanceof THREE.MeshBasicMaterial) { o.material.map?.dispose(); o.material.dispose(); } } }); for (const x of trash) x.dispose(); },
  };
}
