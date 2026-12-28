// A bus in 3D, made here of a few hundred corners and drawn at once. It is drawn over the buildings, as the family is, so nothing
// tells which part of it is nearer: the body has no hollows, everything on it lies flat against it, and later parts cover earlier ones.
// It drives towards +x, z is to its right, and it stands on y = 0. All in metres.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, mix, normalize, normalWorld, positionWorld, reflect, vec3 } from 'three/tsl';
import { night } from './materials.ts';
import { skyLow, skyTop } from './surfaces.ts';

export const LONG = 12;
const WIDE = 2.55, BEND = 0.16; // BEND: how round the edges are
const INK = 0x14181d, GLASS = 0x10181f, TYRE = 0x17181b, RIM = 0xb9c0c6, TRIM = 0xe9ecee, GREY = 0x8f979d;
type Kind = { shine?: number; lamp?: number }; // shine: how much of the sky it mirrors; lamp: how bright it is after dark

// A polygon with round corners, seen from its front
function round(points: [number, number][], r: number) {
  const s = new THREE.Shape();
  points.forEach((p, i) => {
    const [a, b] = [points.at(i - 1)!, points[(i + 1) % points.length]!];
    const to = (q: [number, number]) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.min(r, d / 2) / d; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k] as const; };
    const [from, on] = [to(a), to(b)];
    if (i) s.lineTo(...from); else s.moveTo(...from);
    s.quadraticCurveTo(...p, ...on);
  });
  s.closePath();
  return s;
}
const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export function coach(deck: 1 | 2, paint: number) {
  const high = deck === 2 ? 4.35 : 3.15, low = 0.3, half = LONG / 2, side = WIDE / 2;
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, colour: number, { shine = 0, lamp = 0 }: Kind = {}) => {
    const flat = g.index ? g.toNonIndexed() : g, n = flat.getAttribute('position').count, c = new THREE.Color(colour);
    flat.deleteAttribute('uv');
    flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]!), 3));
    flat.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n * 2).map((_, i) => (i % 2 ? lamp : shine)), 2));
    parts.push(flat);
  };
  // flat against the right side, the left side, the front or the back, `out` before it. The front leans back a little
  const lean = 0.09;
  type Wall = 'right' | 'left' | 'front' | 'back';
  const on = (wall: Wall | 'both', shape: THREE.Shape, colour: number, kind?: Kind, out = 0.01) => {
    for (const w of wall === 'both' ? (['right', 'left'] as const) : [wall]) {
      const g = new THREE.ShapeGeometry(shape, 9);
      if (w === 'right') g.translate(0, 0, side + out);
      if (w === 'left') g.scale(-1, 1, 1).rotateY(Math.PI).translate(0, 0, -side - out); // mirrored, so that x stays x
      if (w === 'left') flip(g);
      if (w === 'front') g.rotateY(Math.PI / 2).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, -lean, 0, 0, 0)).translate(half + out + lean * low, 0, 0);
      if (w === 'back') g.rotateY(-Math.PI / 2).translate(-half - out, 0, 0);
      g.computeVertexNormals();
      add(g, colour, kind);
    }
  };
  // --- the body: its outline from the side, as deep as the bus is wide, all edges round ---
  const r = BEND, outline = round([[-half + r, low + r], [half - r, low + r], [half - r - lean * (high - low), high - r], [-half + r, high - r]], 0.3);
  const body = new THREE.ExtrudeGeometry(outline, { depth: WIDE - 2 * r, bevelThickness: r, bevelSize: r, bevelSegments: 4, curveSegments: 5 }).translate(0, 0, -side + r);
  add(body, paint, { shine: 0.22 });
  // --- the sides ---
  on('both', round(box(-half + 0.3, low + 0.15, half - 0.32, low + 0.3), 0.05), INK);
  const doors = [4.72, -0.7]; // front and middle, on the kerb side
  const storeys = deck === 2 ? [[1.42, 2.3], [2.95, 3.85]] : [[1.38, 2.62]];
  storeys.forEach(([y0, y1], n) => {
    on('both', round(box(-half + (n ? 0.3 : 0.75), y0!, half - (n ? 0.75 : 0.5), y1!), 0.16), GLASS, { shine: 0.75, lamp: 0.4 }, 0.012);
    for (let x = -half + 2.1; x < half - 1; x += 1.62) on('both', round(box(x - 0.035, y0! + 0.02, x + 0.035, y1! - 0.02), 0.01), INK, { shine: 0.1 }, 0.016);
  });
  if (deck === 2) on('both', round(box(-half + 0.35, 2.5, half - 0.75, 2.62), 0.04), TRIM, { shine: 0.15 });
  for (const x of doors) {
    on('left', round(box(x - 0.68, low + 0.16, x + 0.68, 2.55), 0.08), INK, {}, 0.02);
    for (const k of [-0.33, 0.33]) on('left', round(box(x + k - 0.27, low + 0.24, x + k + 0.27, 2.45), 0.06), GLASS, { shine: 0.9, lamp: 0.5 }, 0.024);
  }
  for (const x of [half - 2.75, -half + 3.1]) {
    const disc = (r1: number, y = 0.5) => { const s = new THREE.Shape(); s.absarc(x, y, r1, 0, 2 * Math.PI, false); return s; };
    const arch = new THREE.Shape(); arch.absarc(x, 0.5, 0.64, -0.3, Math.PI + 0.3, false); arch.closePath();
    on('both', arch, 0x0b0c0e, {}, 0.018);
    on('both', disc(0.5), TYRE, { shine: 0.05 }, 0.022);
    on('both', disc(0.31), RIM, { shine: 0.4 }, 0.026);
    on('both', disc(0.13), GREY, { shine: 0.3 }, 0.03);
  }
  // --- the front (its x runs to the left as the driver sees it) ---
  const w = side - 0.16;
  if (deck === 2) on('front', round(box(-w, 2.92, w, 3.95), 0.2), GLASS, { shine: 0.9, lamp: 0.3 });
  on('front', round(box(-w, 1.12, w, deck === 2 ? 2.38 : 2.5), 0.2), GLASS, { shine: 0.9, lamp: 0.12 });
  const sign = deck === 2 ? 2.45 : 2.55; // where it goes, in amber
  on('front', round(box(-w + 0.08, sign, w - 0.08, sign + 0.38), 0.08), INK, { shine: 0.1 }, 0.014);
  on('front', round(box(-w + 0.2, sign + 0.09, -w + 1.45, sign + 0.29), 0.03), 0xffa21f, { lamp: 1.2 }, 0.018);
  on('front', round(box(w - 0.72, sign + 0.07, w - 0.2, sign + 0.31), 0.03), 0xffa21f, { lamp: 1.2 }, 0.018);
  on('front', round(box(-w + 0.05, low + 0.16, w - 0.05, low + 0.34), 0.06), INK);
  for (const k of [-1, 1]) {
    on('front', round(box(k * 0.82 - 0.24, 0.68, k * 0.82 + 0.24, 0.93), 0.1), 0xf4f7fa, { shine: 0.3, lamp: 2.2 }, 0.014);
    on('back', round(box(k * 0.98 - 0.1, 0.8, k * 0.98 + 0.1, 1.45), 0.07), 0xc81e24, { shine: 0.2, lamp: 1.5 }, 0.014);
  }
  on('front', round(box(-0.28, 0.66, 0.28, 0.8), 0.02), 0xf2f2ee, {}, 0.014);
  // --- the back ---
  if (deck === 2) on('back', round(box(-w + 0.1, 3.0, w - 0.1, 3.8), 0.18), GLASS, { shine: 0.8, lamp: 0.4 });
  on('back', round(box(-w + 0.15, 1.72, w - 0.15, deck === 2 ? 2.3 : 2.55), 0.16), GLASS, { shine: 0.8, lamp: 0.4 });
  on('back', round(box(-0.62, 0.72, 0.62, 1.42), 0.06), 0x2a2f34);
  for (let y = 0.82; y < 1.4; y += 0.14) on('back', round(box(-0.55, y, 0.55, y + 0.05), 0.02), 0x0e1012, {}, 0.014);
  on('back', round(box(-w + 0.05, low + 0.16, w - 0.05, low + 0.34), 0.06), INK);
  // --- the roof: what cools it, and two hatches ---
  const lump = (x0: number, x1: number, wide: number, tall: number, colour: number) => add(new THREE.ExtrudeGeometry(round(box(x0 + 0.08, -wide / 2 + 0.08, x1 - 0.08, wide / 2 - 0.08), 0.2),
    { depth: tall - 0.08, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 3, curveSegments: 4 }).rotateX(-Math.PI / 2).translate(0, high - 0.01, 0), colour, { shine: 0.12 });
  if (deck === 1) lump(-3.6, -0.6, 1.8, 0.24, TRIM); else lump(-half + 0.5, -half + 2.2, 1.9, 0.1, TRIM);
  for (const x of deck === 1 ? [1.2, 3.4] : [-1.6, 2.2]) lump(x, x + 0.8, 0.8, 0.09, GREY);
  return merge(parts);
}

function flip(g: THREE.BufferGeometry) { const i = g.index!; for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); } }
function merge(parts: THREE.BufferGeometry[]) {
  const all = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['kind', 2]] as const) {
    const lists = parts.map((p) => p.getAttribute(name).array as Float32Array), out = new Float32Array(lists.reduce((n, l) => n + l.length, 0));
    let at = 0;
    for (const l of lists) { out.set(l, at); at += l.length; }
    all.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  for (const p of parts) p.dispose();
  return all;
}

// Paint and glass that mirror a little of the sky, and lights after dark
export function lacquer() {
  const m = new THREE.MeshLambertNodeMaterial({ depthTest: false, depthWrite: false, transparent: true, fog: false });
  const kind = attribute<'vec2'>('kind', 'vec2'), colour = attribute<'vec3'>('color', 'vec3');
  const look = normalize(positionWorld.sub(cameraPosition));
  const up = reflect(look, normalWorld).y;
  const sky = mix(skyLow.mul(0.4), mix(skyLow, skyTop, up.clamp(0, 1)), up.smoothstep(-0.05, 0.25));
  const edge = float(1).sub(look.dot(normalWorld).abs()).pow(3).mul(0.7).add(0.3); // more of it at a flat angle
  m.colorNode = colour;
  const warm = mix(vec3(1, 0.7, 0.36), colour, kind.y.greaterThan(1).select(1, 0)); // the windows are lit from inside, a lamp has its own colour
  Object.assign(m, { emissiveNode: sky.mul(kind.x).mul(edge).mul(0.6).add(colour.mul(night.mul(0.12).add(0.14))).add(warm.mul(kind.y).mul(night.mul(0.85).add(kind.y.greaterThan(1).select(0.15, 0)))) });
  return m;
}
