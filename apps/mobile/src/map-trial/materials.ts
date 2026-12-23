import * as THREE from 'three/webgpu';
import { abs, attribute, cross, float, fract, fwidth, mix, normalize, normalWorld, positionWorld, smoothstep, vec3 } from 'three/tsl';

// Window pattern per wall style, as in zia-maps tests/render_check.py:
// along-wall period, glass from, to, floor height, glass from, to, glass colour.
const WINDOWS: Record<string, [number, number, number, number, number, number, number[]]> = {
  tower: [1.6, 0.05, 0.95, 3.8, 0.08, 0.96, [0.1, 0.16, 0.2]],
  office: [2.6, 0.15, 0.85, 3.6, 0.25, 0.85, [0.12, 0.16, 0.2]],
  residential: [3.0, 0.25, 0.75, 3.0, 0.3, 0.8, [0.14, 0.16, 0.18]],
  hdb: [2.8, 0.22, 0.7, 2.8, 0.3, 0.75, [0.12, 0.13, 0.15]],
  house: [3.2, 0.3, 0.7, 3.2, 0.3, 0.8, [0.14, 0.15, 0.16]],
  industrial: [8.0, 0.4, 0.6, 6.0, 0.7, 0.85, [0.2, 0.22, 0.24]],
  civic: [3.4, 0.25, 0.75, 4.0, 0.25, 0.85, [0.13, 0.15, 0.18]],
};
const FLAT: Record<string, [number, number, number]> = {
  land: [0.56, 0.55, 0.52], road: [0.16, 0.16, 0.17], road_major: [0.13, 0.13, 0.14],
  green: [0.24, 0.4, 0.16], water: [0.06, 0.2, 0.24], plant: [0.2, 0.36, 0.14],
};

// 1 inside [from, to] of each period, with edges softened by the pixel size so far walls do not shimmer.
function band(at: THREE.Node<'float'>, period: number, from: number, to: number) {
  const x = at.div(period);
  const w = fwidth(x).max(0.001);
  const d = abs(fract(x).sub((from + to) / 2)).sub((to - from) / 2);
  const sharp = float(1).sub(smoothstep(w.negate(), w, d));
  return mix(sharp, float(to - from), smoothstep(0.35, 0.9, w)); // too far to resolve: use the average
}

function wall(style: string) {
  const [pu, u0, u1, ph, h0, h1, glass] = WINDOWS[style] ?? WINDOWS.residential!;
  const m = new THREE.MeshLambertNodeMaterial();
  const along = positionWorld.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
  const lit = band(along, pu, u0, u1).mul(band(positionWorld.y, ph, h0, h1));
  m.colorNode = mix(attribute<'vec4'>('color', 'vec4').rgb, vec3(glass[0]!, glass[1]!, glass[2]!), lit);
  return m;
}

function flat(name: string) {
  const m = new THREE.MeshLambertNodeMaterial();
  const c = FLAT[name];
  m.colorNode = c ? vec3(...c) : attribute<'vec4'>('color', 'vec4').rgb; // roofs carry their own colour
  return m;
}

export function makeMaterials() {
  const made = new Map<string, THREE.Material>();
  return (name: string) => {
    let m = made.get(name);
    if (!m) made.set(name, (m = name.startsWith('wall_') ? wall(name.slice(5)) : flat(name)));
    return m;
  };
}
