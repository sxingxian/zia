// A floor of a station whose plan is public: every wall, way down, gate, lift, shop and platform where it is (made in zia-maps,
// bus/halls_*.py). The parts themselves are those of all other stations (model.ts). Decimetres in the file, metres here.
import * as THREE from 'three/webgpu';
import { inside, pts, type Hall, type P2 } from './halls.ts';
import { canWrite, Kit, plate, wide, type Hole, type Looks } from './kit.ts';
import type { Side } from './levels.ts';
import type { Floor, Train } from './model.ts';

export type Tools = { // of model.ts
  name: string;  all: Looks; skin: Record<'cut' | 'white' | 'steel' | 'glass' | 'yellow' | 'stone' | 'dark' | 'rail' | 'shop' | 'board' | 'path' | 'soil' | 'bed', string>; bed: number; car: number; rnd(): number;
  flight(k: Kit, x0: number, y0: number, x1: number, y1: number, z: number, w: number): void; escalator(f: Floor, k: Kit, x0: number, y0: number, x1: number, y1: number, z: number, up: boolean): void;
  lift(k: Kit, z: number, h: number, c: number): void; railing(k: Kit, x0: number, x1: number, z0: number, z1: number, posts: number): void; gateRow(k: Kit, from: number, z: number, n: number): void;
  train(s: Side, stripe: string, cars: number): Pick<Train, 'root' | 'own'>; people(f: Floor, places: [number, number, number][], keep: Kit['shade'], base: number): void; 
};
const CARS: Record<string, number> = { SIL: 3, DRL: 4, EAL: 9 }; // the others have 8
const SECTORS = 12; // walls that look the same way go together when one looks from behind them
// A line one walks along: where one is after so many metres, and which way it goes there. Beyond its ends it goes straight on
export function along(line: P2[]) {
  const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  return { long: at.at(-1)!, to(d: number) {
    let i = 1; while (i < line.length - 1 && d > at[i]!) i++;
    const [a, b] = [line[i - 1]!, line[i]!], l = at[i]! - at[i - 1]! || 1, [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], u = d - at[i - 1]!;
    return { x: a[0] + dx * u, z: a[1] + dz * u, dx, dz, turn: -Math.atan2(dz, dx) };
  } };
}

export function drawFloor(t: Tools, f: Floor, n: number, hall: Hall, high: number) { // high: 0 is the street
  const look = f.level.looks[0]!, h = Math.min(4.6, ((hall.floors[n - 1]?.y ?? 1e4) - hall.floors[n]!.y) / 10 - 0.7), { skin, all } = t, its = hall.floors[n]!, k = new Kit(), clear: Hole[] = [];
  const walls = Array.from({ length: SECTORS }, () => new Kit()), open = high >= 0, tall = open ? 1.1 : h;
  const span = (kit: Kit, a: P2, b: P2, y = 0) => { const long = Math.hypot(b[0] - a[0], b[1] - a[1]); kit.at = { x: (a[0] + b[0]) / 2, y, z: (a[1] + b[1]) / 2, turn: -Math.atan2(b[1] - a[1], b[0] - a[0]) }; return long; }; // then x runs from a to b, and z to the right of it
  for (const q of its.street ?? []) plate(k, pts(q[0]!), 0.7, -0.12, q.slice(1).map(pts), ['tiles', skin.path], ['grain', skin.soil]);
  for (const p of its.parts) {
    const y = p.y / 10, floors = p.floor.map((q) => q.map(pts));
    k.at = { x: 0, y, z: 0, turn: 0 };
    for (const q of floors) plate(k, q[0]!, 0.6, 0, q.slice(1), ['tiles', its.plats ? look.floor : look.hall], ['grain', skin.cut]);
    for (const q of p.beds ?? []) plate(k, pts(q[0]!), 0.5, t.bed, q.slice(1).map(pts), ['grain', skin.bed], ['grain', skin.cut]);
    const beds = (p.beds ?? []).map((q) => pts(q[0]!));
    for (let i = 0; i < p.walls.length; i += 4) {
      const [a, b]: [P2, P2] = [[p.walls[i]! / 10, p.walls[i + 1]! / 10], [p.walls[i + 2]! / 10, p.walls[i + 3]! / 10]], kit = walls[Math.round(((Math.atan2(b[1] - a[1], b[0] - a[0]) / Math.PI + 2) * SECTORS) / 2) % SECTORS]!, long = span(kit, a, b, y);
      const { x, z } = kit.at!, low = beds.some((q) => inside(q, x - ((b[1] - a[1]) / long) * 0.4, z + ((b[0] - a[0]) / long) * 0.4)) ? t.bed : 0; // beside a track it reaches down to it
      kit.box(long, tall - low, 0.3, 0, (tall + low) / 2, -0.15, open ? 'grain' : 'wall', open ? skin.stone : its.plats ? look.wall : look.side).box(long, 0.22, 0.34, 0, low + 0.11, -0.14, 'matt', skin.dark);
      if (open) kit.box(long, 1.3, 0.05, 0, 1.75, -0.15, 'glass', skin.glass).box(long, 0.08, 0.12, 0, 2.42, -0.15, 'shiny', skin.steel);
      else if (low && long > 14) for (let q = -Math.floor(long / 40) / 2; q <= long / 80 + 0.01; q++) sayName(kit, q * 40);
    }
    for (const [what, r] of p.rooms ?? []) {
      const c = pts(r), tint = { Food: '#e9c48f', Shop: '#cfe0dc', Bank: '#c9d3e6', Health: '#d5e6d0', Toilets: '#c7d6df', 'Baby care': '#ead3d8', 'Customer service': '#f1eee8' }[what] ?? '#c9c4ba', up = open ? 2.7 : 3;
      k.at = { x: 0, y, z: 0, turn: 0 }; plate(k, c, up, up, [], ['matt', tint], ['matt', tint]);
      if (what) c.forEach((a, i) => {
        let b = c[(i + 1) % c.length]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]), a1 = a;
        if (long < 2.4) return;
        if (!floors.some((q) => inside(q[0]!, (a[0] + b[0]) / 2 - ((b[1] - a[1]) / long) * 0.7, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / long) * 0.7))) { [a1, b] = [b, a]; if (inside(c, (a1[0] + b[0]) / 2 - ((b[1] - a1[1]) / long) * 0.7, (a1[1] + b[1]) / 2 + ((b[0] - a1[0]) / long) * 0.7) || !floors.some((q) => inside(q[0]!, (a1[0] + b[0]) / 2 - ((b[1] - a1[1]) / long) * 0.7, (a1[1] + b[1]) / 2 + ((b[0] - a1[0]) / long) * 0.7))) return; }
        long = span(k, a1, b, y);
        const size = Math.min(0.5, (long - 0.5) / wide(what));
        k.box(long - 0.2, 0.7, 0.06, 0, up - 0.45, 0.03, 'matt', skin.board).text(what, size, 0, up - 0.45, 0.075, 0, '#ffffff');
        if (/^(Food|Shop|Bank|Health|Cust)/.test(what)) { k.box(long - 0.5, 1.7, 0.04, 0, 1.2, 0.03, 'lamp', skin.shop); for (let q = 1; q < Math.round(long / 1.6); q++) k.box(0.07, 1.7, 0.08, -long / 2 + 0.25 + (q * (long - 0.5)) / Math.round(long / 1.6), 1.2, 0.04, 'matt', skin.dark); }
      });
    }
    for (const [x, z, , , turn] of p.lifts ?? []) { k.at = { x: x / 10, y, z: z / 10, turn: (-turn * Math.PI) / 180 }; t.lift(k, 0, h, 0); }
    for (const [gates, ...r] of p.rail ?? []) {
      const [a, b] = pts(r) as [P2, P2], long = span(k, a, b, y), many = Math.max(1, Math.floor(long - 0.3));
      if (gates && many > 1) t.gateRow(k, -many / 2, 0, many); else t.railing(k, -long / 2, long / 2, 0, 0, Math.max(1, Math.round(long / 1.7)));
    }
    for (const [id, x, z] of p.exits ?? []) { // a letter on a pole, to be read from everywhere
      k.at = { x: x / 10, y, z: z / 10, turn: 0 };
      k.on(0.14, 3.2, 0.14, 0, 0, 0, 'shiny', skin.steel).box(1.3, 1.3, 1.3, 0, 3.7, 0, 'lamp', '#f2b705');
      for (let q = 0; q < 4; q++) { const w = (q * Math.PI) / 2; k.text(id, Math.min(0.85, 1.1 / wide(id)), Math.sin(w) * 0.67, 3.7, Math.cos(w) * 0.67, w, '#17181b'); }
    }
    for (const w of p.wells) { // glass around a way down, but where one steps on
      const c = pts(w), tops = hall.runs.filter((r) => r[6] === n).map((r): P2 => [r[2] / 10, r[3] / 10]), xs = c.map((q) => q[0]), zs = c.map((q) => q[1]);
      const near = (q: number) => { const [a, b] = [c[q]!, c[(q + 1) % c.length]!]; return Math.min(...tops.map((o) => Math.hypot((a[0] + b[0]) / 2 - o[0], (a[1] + b[1]) / 2 - o[1]))); }, on = c.map((_, q) => q).reduce((q, o) => (near(o) < near(q) ? o : q), 0);
      clear.push([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]);
      c.forEach((a, q) => { const b = c[(q + 1) % c.length]!; if (q === on || Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.6) return; const long = span(k, a, b, y); t.railing(k, -long / 2, long / 2, 0, 0, Math.max(1, Math.round(long / 1.7))); });
    }
  }
  for (const [, r, y] of hall.cores.filter((c) => c[0] === n)) { k.at = undefined; plate(k, pts(r), 3, y / 10 + 3, [], ['grain', look.side], ['wall', look.side]); }
  // ways up belong to where they start
  hall.runs.forEach((r, i) => {
    if (r[8] !== n) return;
    const [a, b]: [P2, P2] = [[r[2] / 10, r[3] / 10], [r[4] / 10, r[5] / 10]], rise = (hall.floors[r[6]]!.y + r[7] - its.y - r[9]) / 10, long = span(k, a, b, r[9] / 10), e = long / 2, broad = r[1] / 10;
    if (!rise && r[0]) { for (let x = -e; x < e; x += 0.32) k.box(0.05, 0.03, broad, x, 0.015, 0, 'matt', skin.steel); return; } // steps within one floor
    const part = !rise ? 1.6 : r[0] ? 0.4 : Math.max(1.6, Math.min(2.6, (long - rise * 1.732) / 2)), lanes = r[0] ? 1 : Math.max(1, Math.round(broad / 2.1));
    for (let q = 0; q < lanes; q++) { const z = (q - (lanes - 1) / 2) * (broad / lanes); if (r[0]) t.flight(k, -e + part, rise, e - part, 0, 0, Math.max(1.2, broad - 0.3)); else t.escalator(f, k, -e + part, rise, e - part, 0, z, (i + q) % 2 === 0); }
    clear.push([Math.min(a[0], b[0]) - 1.5, Math.max(a[0], b[0]) + 1.5, Math.min(a[1], b[1]) - 1.5, Math.max(a[1], b[1]) + 1.5]);
  });
  // the platforms: their edges, doors, tracks and trains
  its.plats?.forEach(([no, line, , edge, track], q) => {
    const s = f.level.rows.flat().filter((x) => x?.no === no && x.marks[0]!.no === line)[its.plats!.slice(0, q).filter((x) => x[0] === no && x[1] === line).length], rim = along(pts(edge)), way = along(pts(track)), mid = rim.to(rim.long / 2), m = way.to(way.long / 2), side = (m.x - mid.x) * -mid.dz + (m.z - mid.z) * mid.dx > 0 ? 1 : -1, tint = s?.marks[0]!.colour ?? skin.steel; // side: the track lies to the right of the edge
    const step = (d0: number, d1: number) => { const [a, b] = [rim.to(d0), rim.to(d1)]; return span(k, [a.x, a.z], [b.x, b.z]); };
    const cars = Math.max(1, Math.min(CARS[line] ?? 8, Math.floor((rim.long + 4) / t.car))), first = rim.long / 2 - (cars * t.car) / 2, high = open ? 1.4 : 2.05;
    for (let d = 0; d < rim.long; d += 5.6) {
      const long = step(d, Math.min(rim.long, d + 5.6));
      k.box(long, 0.03, 0.34, 0, 0.012, -side * 0.75, 'tiles', skin.yellow);
      if (open) k.box(long, 0.1, 0.24, 0, high + 0.05, -side * 0.2, 'matt', tint); else k.box(long, 0.62, 0.3, 0, 2.38, -side * 0.2, 'shiny', skin.steel).box(long, 0.1, 0.33, 0, 2.13, -side * 0.2, 'matt', tint);
    }
    for (let c = 0; c < cars; c++) for (const x of [-8.4, -2.8, 2.8, 8.4]) {
      const d = first + (c + 0.5) * t.car + x;
      if (d < 1.2 || d > rim.long - 1.2) continue;
      const o = rim.to(d); k.at = { x: o.x, y: 0, z: o.z, turn: o.turn };
      for (const e of [-1.1, 1.1]) k.box(0.16, high, 0.22, e, high / 2, -side * 0.2, 'shiny', skin.steel);
      k.box(2.04, high, 0.05, 0, high / 2, -side * 0.2, 'glass', skin.glass).box(3.4, high, 0.05, 2.8, high / 2, -side * 0.2, 'glass', skin.glass).box(3.4, 0.5, 0.1, 2.8, 0.25, -side * 0.2, 'shiny', skin.steel);
    }
    const beds = its.parts.flatMap((p) => (p.beds ?? []).map((r) => pts(r[0]!))), lies = (d: number) => { const o = way.to(d); return beds.some((r) => inside(r, o.x, o.z)); };
    let [from, to] = [0, way.long]; while (from > -90 && lies(from - 3)) from -= 3; while (to < way.long + 90 && lies(to + 3)) to += 3;
    for (let d = from; d < to; d += 5.5) {
      const [a, b] = [way.to(d), way.to(Math.min(to, d + 5.5))], long = span(k, [a.x, a.z], [b.x, b.z]);
      k.box(long + 0.05, 0.22, 2.6, 0, t.bed + 0.11, 0, 'grain', skin.stone);
      for (const e of [-0.72, 0.72]) k.box(long + 0.05, 0.17, 0.09, 0, t.bed + 0.3, e, 'shiny', skin.rail);
      for (let x = -long / 2 + 0.5; x < long / 2; x += 1.1) k.box(0.28, 0.08, 2.3, x, t.bed + 0.25, 0, 'matt', skin.dark);
    }
    if (!s || s.idle) return;
    const made = t.train(s, look.train, cars), v = new THREE.Vector3();
    made.root.traverse((o) => { // it lies in the bend of its track
      if (!(o instanceof THREE.Mesh)) return;
      const [p, g] = [o.geometry.getAttribute('position'), o.geometry.getAttribute('normal')];
      for (let i = 0; i < p.count; i++) {
        const c = way.to(way.long / 2 + p.getX(i)), z = p.getZ(i);
        p.setXYZ(i, c.x - c.dz * z, p.getY(i), c.z + c.dx * z);
        v.set(g.getX(i), g.getY(i), g.getZ(i)); g.setXYZ(i, v.x * c.dx - v.z * c.dz, v.y, v.x * c.dz + v.z * c.dx);
      }
      o.geometry.computeBoundingSphere();
    });
    made.root.position.y = 0.04; f.root.add(made.root);
    f.trains.push({ ...made, side: s, e: m.z, way: m.z < 0 ? 1 : -1, far: Math.max(6, rim.long / 2 - (cars * t.car) / 2), to: [m.dx, m.dz] });
  });
  k.at = undefined; k.done(f.root, all, high === 0);
  walls.forEach((w, i) => { const root = new THREE.Group(), a = (i / SECTORS) * Math.PI * 2; f.root.add(root); w.done(root, all); f.walls.push({ root, x: Math.sin(a), z: -Math.cos(a), far: 8 }); });
  const busy = [...k.shade, ...clear.map(([a, b, c, d]): Kit['shade'][number] => [(a + b) / 2, (c + d) / 2, b - a, d - c, 0])], free = its.parts.map((p) => p.floor.map((q) => q.map(pts)));
  const size = (r: P2[]) => Math.abs(r.reduce((m, [x, z], i) => { const [bx, bz] = r[(i + 1) % r.length]!; return m + x * bz - bx * z; }, 0)) / 2, all1 = free.flat().reduce((m, q) => m + size(q[0]!), 0);
  its.parts.forEach((p, i) => { // on each part as many as its size asks for, at most 240 on a floor
    const area = free[i]!, xs = area.flatMap((q) => q[0]!.map((c) => c[0])), zs = area.flatMap((q) => q[0]!.map((c) => c[1])), [x0, z0] = [Math.min(...xs), Math.min(...zs)], places: [number, number, number][] = [];
    const many = area.reduce((m, q) => m + size(q[0]!), 0) * Math.min(1 / 16, 240 / all1);
    for (let n = 0; n < many * 12 && places.length < many; n++) { const [x, z] = [x0 + t.rnd() * (Math.max(...xs) - x0), z0 + t.rnd() * (Math.max(...zs) - z0)]; if (area.some(([r, ...no]) => inside(r!, x, z) && !no.some((q) => inside(q, x, z)))) places.push([x, z, t.rnd() * 7]); }
    t.people(f, places, busy, p.y / 10);
  });


  function sayName(kit: Kit, x: number) { const { name } = t; if (canWrite(name)) kit.box(wide(name) * 1.1 + 1, 1.7, 0.05, x, 2.9, 0.03, 'matt', skin.board).text(name, 1.1, x, 2.9, 0.07, 0, '#ffffff'); }
}
