// The way of a bus on the 3D map: a band from stop to stop, always as wide on the screen, over the
// buildings and under the signs. Stops are joined by straight lines, as the bus service gives no roads.
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { asDrawn } from './drawn.ts';

export type Point = { x: number; y: number; tint?: string }; // the pack's metres; tint: of the part that ends here, instead of the usual colour
const STEP = 150; // metres: long parts are cut, so that the band narrows evenly into the distance
const WIDE = [9, 5.5]; // points: the white edge, and the colour on it
const FADE = [6, 11]; // times the height of the camera: further off, over a map seen from the side, the band would lie across the skyline
const DRIVEN = new THREE.Color(0x0e8f79);
const AHEAD = new THREE.Color(0x9db3ae);
const EDGE = new THREE.Color(0xffffff);

export function makeLine() {
  const root = new THREE.Group();
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
  material.colorNode = asDrawn(attribute<'vec3'>('tint', 'vec3'));
  material.opacityNode = attribute<'float'>('seen', 'float');
  let path: (Point & { dx: number; dy: number; wide: number; ink: THREE.Color })[] = []; // dx, dy: which way it goes here
  let bands: THREE.Mesh[] = [];

  function clear() { for (const b of bands) { root.remove(b); b.geometry.dispose(); } bands = []; }

  return {
    root,
    // `done`: up to which point it has been driven
    set(points: Point[], done: number) {
      clear();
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
        return long < 0.01 ? { ...p, dx: u[0], dy: u[1], wide: 1 } : { ...p, dx: dx / long, dy: dy / long, wide: 1 / Math.max(0.4, long) };
      });
      const index = path.slice(1).flatMap((_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2]);
      bands = WIDE.map((_, n) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(path.length * 6), 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(path.flatMap((p) => { const c = n ? p.ink : EDGE; return [c.r, c.g, c.b, c.r, c.g, c.b]; })), 3));
        g.setAttribute('seen', new THREE.BufferAttribute(new Float32Array(path.length * 2).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
        g.setIndex(index);
        const mesh = new THREE.Mesh(g, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = 890 + n; // under the signs (900 and up)
        root.add(mesh);
        return mesh;
      });
    },
    place(camera: THREE.PerspectiveCamera, origin: Point, height: number) {
      if (!bands.length) return;
      const onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height; // at distance 1
      camera.updateMatrixWorld();
      const e = camera.matrixWorldInverse.elements;
      const [along, eye] = [new THREE.Vector3(), new THREE.Vector3()];
      bands.forEach((b, n) => {
        const at = b.geometry.getAttribute('position') as THREE.BufferAttribute;
        const seen = b.geometry.getAttribute('seen') as THREE.BufferAttribute;
        path.forEach((p, i) => {
          const [x, z] = [p.x - origin.x, origin.y - p.y];
          const d = Math.max(camera.near, -(e[2]! * x + e[10]! * z + e[14]!));
          // to the side as the camera sees it, so that it is as wide across the view as along it
          eye.copy(camera.position).sub(along.set(x, 1, z));
          const side = along.set(p.dx, 0, -p.dy).cross(eye).setLength((WIDE[n]! / 2) * d * onePoint * p.wide);
          at.setXYZ(2 * i, x + side.x, 1 + side.y, z + side.z);
          at.setXYZ(2 * i + 1, x - side.x, 1 - side.y, z - side.z);
          const s = 1 - THREE.MathUtils.smoothstep(d / camera.position.y, FADE[0]!, FADE[1]!);
          seen.setX(2 * i, s); seen.setX(2 * i + 1, s);
        });
        at.needsUpdate = seen.needsUpdate = true;
      });
    },
    dispose() { clear(); material.dispose(); },
  };
}
