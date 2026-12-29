// A way on the 3D map: a band always as wide on the screen, with round bends and ends, under the signs. Where a building
// or a tree stands before it, it shows through faintly. The stops of a bus are joined by straight lines, as the bus service gives no roads.
import * as THREE from 'three/webgpu';
import { attribute, float, uniform } from 'three/tsl';
import { asDrawn } from './drawn.ts';

export type Point = { x: number; y: number; tint?: string }; // the pack's metres; tint: of the part that ends here, instead of the usual colour
const STEP = 150; // metres: long parts are cut, so that the band narrows evenly into the distance
const WIDE = [9, 5.5]; // points: the white edge, and the colour on it
const FADE = [6, 11]; // times the height of the camera: further off, over a map seen from the side, the band would lie across the skyline
const DRIVEN = new THREE.Color(0x0e8f79);
const AHEAD = new THREE.Color(0x9db3ae);
const EDGE = new THREE.Color(0xffffff);
const BEND = 5; // metres before and after a corner where the band starts to turn
const HIDDEN = 0.6;
const PALE = 0.4; // what is still to come while a way is played
const CAP = [[1, 0], [0.92, 0.39], [0.71, 0.71], [0.38, 0.92], [0, 1]] as const; // a quarter of a circle: how far beyond the end, how wide

// Corners rounded, and what lies so close together that it would show as a kink left out
export function rounded(points: Point[]): Point[] {
  const p = points.filter((q, i) => { const a = points[i - 1]; return !a || i === points.length - 1 || Math.hypot(q.x - a.x, q.y - a.y) > 0.5; });
  return p.flatMap((b, i) => {
    const [a, c] = [p[i - 1], p[i + 1]];
    if (!a || !c || c.tint !== b.tint) return [b]; // where the colour changes the point stays
    const [ax, ay, cx, cy] = [a.x - b.x, a.y - b.y, c.x - b.x, c.y - b.y];
    const [la, lc] = [Math.hypot(ax, ay), Math.hypot(cx, cy)];
    const turn = Math.PI - Math.acos(Math.max(-1, Math.min(1, (ax * cx + ay * cy) / (la * lc || 1))));
    if (turn < 0.12) return [b];
    const [ka, kc] = [Math.min(BEND, la * 0.45) / la, Math.min(BEND, lc * 0.45) / lc];
    const n = Math.max(2, Math.ceil(turn / 0.3));
    return Array.from({ length: n + 1 }, (_, k) => {
      const [u, v] = [(1 - k / n) ** 2 * ka, (k / n) ** 2 * kc];
      return { ...b, x: b.x + ax * u + cx * v, y: b.y + ay * u + cy * v };
    });
  });
}

export function makeLine() {
  const root = new THREE.Group();
  const upTo = uniform(1); // metres of the drawn line
  let [long, share] = [0, 1];
  const make = (behind: boolean) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, depthFunc: behind ? THREE.GreaterDepth : THREE.LessEqualDepth });
    m.colorNode = asDrawn(attribute<'vec3'>('tint', 'vec3'));
    m.opacityNode = attribute<'float'>('seen', 'float').mul(behind ? HIDDEN : 1).mul(attribute<'float'>('far', 'float').lessThanEqual(upTo).select(float(1), float(PALE)));
    return m;
  };
  const [open, behind] = [make(false), make(true)];
  let path: (Point & { dx: number; dy: number; wide: number; on: number; ink: THREE.Color })[] = []; // dx, dy: which way it goes here; on: how far beyond the point, in half widths
  let bands: THREE.Mesh[] = [];

  function clear() { for (const b of bands) { root.remove(b); b.geometry.dispose(); } bands = []; }

  return {
    root,
    // `done`: up to which point it has been driven
    set(given: Point[], done: number) {
      clear();
      const points = done >= given.length - 1 ? rounded(given) : given; // a way over real roads, not from stop to stop
      if (points !== given) done = points.length;
      const cut: (Point & { ink: THREE.Color })[] = [];
      points.forEach((p, i) => {
        const a = points[i - 1];
        const n = a ? Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / STEP)) : 1;
        if (a && Math.hypot(p.x - a.x, p.y - a.y) < 1) return; // the same spot twice has no direction
        const ink = p.tint ? new THREE.Color(p.tint) : i <= done ? DRIVEN : AHEAD;
        if (cut.length && !cut.at(-1)!.ink.equals(ink)) cut.push({ ...cut.at(-1)!, ink }); // the colour changes here, sharply
        for (let k = a ? 1 : n; k <= n; k++) cut.push({ x: a ? a.x + ((p.x - a.x) * k) / n : p.x, y: a ? a.y + ((p.y - a.y) * k) / n : p.y, ink });
      });
      if (cut.length < 2) { path = []; return; }
      const way = (i: number, by: 1 | -1) => { // direction to the next different point
        for (let j = i + by; j >= 0 && j < cut.length; j += by) {
          const [dx, dy] = [(cut[j]!.x - cut[i]!.x) * by, (cut[j]!.y - cut[i]!.y) * by];
          const d = Math.hypot(dx, dy);
          if (d > 0.5) return [dx / d, dy / d] as const;
        }
        return null;
      };
      path = cut.map((p, i) => {
        const [b, f] = [way(i, -1), way(i, 1)];
        const [u, v] = [b ?? f!, f ?? b!];
        const [dx, dy] = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
        const long = Math.hypot(dx, dy);
        // at a bend the edge lies further out, but never far out
        return long < 0.01 ? { ...p, dx: u[0], dy: u[1], wide: 1, on: 0 } : { ...p, dx: dx / long, dy: dy / long, on: 0, wide: 1 / Math.max(0.4, long) };
      });
      const [a, z] = [path[0]!, path.at(-1)!];
      path = [...CAP.slice(0, -1).map(([on, wide]) => ({ ...a, on: -on, wide })), ...path, ...CAP.slice(0, -1).reverse().map(([on, wide]) => ({ ...z, on, wide }))];
      let far = 0;
      const fars = path.map((p, i) => (far += i ? Math.hypot(p.x - path[i - 1]!.x, p.y - path[i - 1]!.y) : 0));
      long = far;
      upTo.value = share * long + 1;
      const index = path.slice(1).flatMap((_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2]);
      bands = WIDE.flatMap((_, n) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(path.length * 6), 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(path.flatMap((p) => { const c = n ? p.ink : EDGE; return [c.r, c.g, c.b, c.r, c.g, c.b]; })), 3));
        g.setAttribute('seen', new THREE.BufferAttribute(new Float32Array(path.length * 2).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('far', new THREE.BufferAttribute(new Float32Array(fars.flatMap((f) => [f, f])), 1));
        g.setIndex(index);
        return [behind, open].map((material) => {
          const mesh = new THREE.Mesh(g, material);
          mesh.frustumCulled = false;
          mesh.renderOrder = 890 + n; // under the signs (900 and up)
          mesh.userData.wide = WIDE[n];
          root.add(mesh);
          return mesh;
        });
      });
    },
    // how much of it has been played, 0 to 1: the rest is pale
    reach(f: number) { share = f; upTo.value = share * long + 1; },
    place(camera: THREE.PerspectiveCamera, origin: Point, height: number) {
      if (!bands.length) return;
      const onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height; // at distance 1
      camera.updateMatrixWorld();
      const e = camera.matrixWorldInverse.elements;
      const [along, eye] = [new THREE.Vector3(), new THREE.Vector3()];
      bands.forEach((b) => {
        if (b.material === behind) return; // has the same points
        const half = b.userData.wide / 2;
        const at = b.geometry.getAttribute('position') as THREE.BufferAttribute;
        const seen = b.geometry.getAttribute('seen') as THREE.BufferAttribute;
        path.forEach((p, i) => {
          const [x, z] = [p.x - origin.x, origin.y - p.y];
          const d = Math.max(camera.near, -(e[2]! * x + e[10]! * z + e[14]!));
          // to the side as the camera sees it, so that it is as wide across the view as along it
          eye.copy(camera.position).sub(along.set(x, 1, z));
          const side = along.set(p.dx, 0, -p.dy).cross(eye).setLength(half * d * onePoint * p.wide);
          const past = half * d * onePoint * p.on;
          const [ox, oz] = [x + p.dx * past, z - p.dy * past];
          at.setXYZ(2 * i, ox + side.x, 1 + side.y, oz + side.z);
          at.setXYZ(2 * i + 1, ox - side.x, 1 - side.y, oz - side.z);
          const s = 1 - THREE.MathUtils.smoothstep(d / camera.position.y, FADE[0]!, FADE[1]!);
          seen.setX(2 * i, s); seen.setX(2 * i + 1, s);
        });
        at.needsUpdate = seen.needsUpdate = true;
      });
    },
    dispose() { clear(); open.dispose(); behind.dispose(); },
  };
}
