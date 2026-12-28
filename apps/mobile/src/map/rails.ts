// The metro and tram lines on the 3D map: bands in the colours of their lines, as wide on the screen from near as from far.
// The graphics chip works out the width, so a whole city's lines cost nothing while the map moves. Where a house stands
// before one it shows through faintly, as most of them run under the ground anyway.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, modelWorldMatrix, positionGeometry, uniform, vec4 } from 'three/tsl';
import { asDrawn } from './drawn.ts';

export type Band = { key: string; colour: string; points: { x: number; y: number }[] }; // the pack's metres
const WIDE = [7, 4.5]; // points: the white edge, and the colour on it
const EDGE = new THREE.Color(0xffffff);
const HIDDEN = 0.35;
const LOW = [500, 1_800] as const; // metres: from near they step back behind the streets
const FAINT = 0.3;
const SHARPEST = 0.4;

export function makeRails() {
  const root = new THREE.Group();
  const [onePoint, seen] = [uniform(0.001), uniform(1)]; // how large a point is at distance 1
  const make = (wide: number, behind: boolean, edge: boolean) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, depthFunc: behind ? THREE.GreaterDepth : THREE.LessEqualDepth });
    const at = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz;
    m.positionNode = positionGeometry.add(attribute<'vec3'>('side', 'vec3').mul(cameraPosition.distance(at).mul(onePoint).mul(wide / 2)));
    m.colorNode = asDrawn(attribute<'vec3'>('tint', 'vec3'));
    m.opacityNode = (edge ? seen.mul(seen).mul(seen) : seen).mul(behind ? HIDDEN : 1); // from near the edge goes first, or the faint colour turns milky
    return m;
  };
  const materials = WIDE.map((w, n) => [make(w, true, !n), make(w, false, !n)]);
  let shapes: THREE.BufferGeometry[] = [];
  let base = { x: 0, y: 0 }; // the points are measured from here: a chip counts in steps of a centimetre only near zero

  function clear() { root.clear(); for (const g of shapes) g.dispose(); shapes = []; }
  function build(bands: Band[], ink: ((b: Band) => THREE.Color)) {
    const n = bands.reduce((s, b) => s + b.points.length, 0);
    const [at, side, tint, index] = [new Float32Array(n * 6), new Float32Array(n * 6), new Float32Array(n * 6), [] as number[]];
    let v = 0;
    for (const b of bands) {
      const c = ink(b);
      b.points.forEach((p, i) => {
        const [a, z] = [b.points[i - 1] ?? p, b.points[i + 1] ?? p];
        const [la, lz] = [Math.hypot(p.x - a.x, p.y - a.y) || 1, Math.hypot(z.x - p.x, z.y - p.y) || 1];
        let [dx, dy] = [(p.x - a.x) / la + (z.x - p.x) / lz, (p.y - a.y) / la + (z.y - p.y) / lz];
        const long = Math.hypot(dx, dy) || 1;
        [dx, dy] = [dx / long, dy / long];
        const far = i && i < b.points.length - 1 ? 1 / Math.max(SHARPEST, long / 2) : 1; // at a bend the edge lies further out
        for (const s of [1, -1]) {
          const k = (2 * (v + i) + (s < 0 ? 1 : 0)) * 3;
          at.set([p.x - base.x, 1, base.y - p.y], k);
          side.set([-dy * far * s, 0, -dx * far * s], k);
          tint.set([c.r, c.g, c.b], k);
        }
        if (i) { const o = 2 * (v + i - 1); index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      });
      v += b.points.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    g.setAttribute('side', new THREE.BufferAttribute(side, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    g.setIndex(index);
    shapes.push(g);
    return g;
  }

  return {
    root,
    set(bands: Band[]) {
      clear();
      const first = bands[0]?.points[0];
      if (!first) return;
      base = { x: first.x, y: first.y };
      const inks = new Map(bands.map((b) => [b.colour, new THREE.Color(b.colour)]));
      [build(bands, () => EDGE), build(bands, (b) => inks.get(b.colour)!)].forEach((g, n) => {
        for (const m of materials[n]!) {
          const mesh = new THREE.Mesh(g, m);
          mesh.frustumCulled = false;
          mesh.renderOrder = 880 + n; // under a way someone goes (890)
          root.add(mesh);
        }
      });
    },
    place(camera: THREE.PerspectiveCamera, origin: { x: number; y: number }, height: number) {
      if (!shapes.length) return;
      root.position.set(base.x - origin.x, 0, origin.y - base.y);
      root.updateMatrixWorld();
      onePoint.value = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height;
      seen.value = FAINT + (1 - FAINT) * THREE.MathUtils.smoothstep(camera.position.y, ...LOW);
    },
    dispose() { clear(); for (const m of materials.flat()) m.dispose(); },
  };
}
