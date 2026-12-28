import * as THREE from 'three/webgpu';
import { abs, attribute, cross, dot, float, floor, fract, fwidth, mix, modelScale, normalize, normalWorld, positionLocal, positionWorld, renderGroup, sin, smoothstep, step, texture, uniform, vec2, vec3 } from 'three/tsl';

// Window pattern per wall style, as in zia-maps tests/render_check.py:
// along-wall period, glass from, to, floor height, glass from, to, glass colour.
export const WINDOWS: Record<string, [number, number, number, number, number, number, number[]]> = {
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
  green: [0.24, 0.4, 0.16], water: [0.06, 0.2, 0.24], tree: [0.2, 0.36, 0.14],
  plant: [0.62, 0.62, 0.6], // machines on a roof, not greenery
};

// 1 inside [from, to] of each period, with edges softened by the pixel size so far walls do not shimmer.
export function band(at: THREE.Node<'float'>, period: number, from: number, to: number) {
  const x = at.div(period);
  const w = fwidth(x).max(0.001);
  const d = abs(fract(x).sub((from + to) / 2)).sub((to - from) / 2);
  const sharp = float(1).sub(smoothstep(w.negate(), w, d));
  return mix(sharp, float(to - from), smoothstep(0.35, 0.9, w)); // too far to resolve: use the average
}

export const color = () => attribute<'vec4'>('color', 'vec4').rgb; // roofs and walls carry their own
// every node material reads emissiveNode, but the types only list it on the standard one
export const glow = (m: THREE.MeshLambertNodeMaterial, emissiveNode: THREE.Node) => Object.assign(m, { emissiveNode });
export const WARM = vec3(1, 0.7, 0.38);
export const STREET = vec3(1, 0.52, 0.18); // the lamps along the roads

// 0 by day, 1 at night
export const night = uniform(0).setGroup(renderGroup);

// Which cells a finer level covers, so the coarser one leaves them out. The grid repeats every SIDE cells,
// which is more than a level ever reaches.
const SIDE = 64;
export class Cover {
  private data = new Uint8Array(SIDE * SIDE);
  private map = new THREE.DataTexture(this.data, SIDE, SIDE, THREE.RedFormat);
  private origin = uniform(new THREE.Vector2()).setGroup(renderGroup);
  readonly mask;
  constructor(readonly id: string, private cell: number) {
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping;
    this.map.needsUpdate = true;
    const at = vec2(positionWorld.x, positionWorld.z.negate()).add(this.origin).div(cell * SIDE);
    this.mask = texture(this.map, at).r.lessThan(0.5);
  }
  // where the scene's origin lies in the pack: x east, y north
  move(x: number, y: number) {
    const span = this.cell * SIDE;
    this.origin.value.set(x - Math.floor(x / span) * span, y - Math.floor(y / span) * span);
  }
  set(cells: Iterable<[number, number]>) {
    this.data.fill(0);
    for (const [i, j] of cells) this.data[(j & (SIDE - 1)) * SIDE + (i & (SIDE - 1))] = 255;
    this.map.needsUpdate = true;
  }
  dispose() { this.map.dispose(); }
}

function wall(style: string) {
  const [pu, u0, u1, ph, h0, h1, glass] = WINDOWS[style] ?? WINDOWS.residential!;
  const m = new THREE.MeshLambertNodeMaterial();
  // measured inside the tile, so windows stay put when the scene's origin moves
  const p = positionLocal.mul(modelScale);
  const along = p.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
  const pane = band(along, pu, u0, u1).mul(band(p.y, ph, h0, h1));
  m.colorNode = mix(color(), vec3(glass[0]!, glass[1]!, glass[2]!), pane);
  // at night about a third of the rooms have a light on; too far to tell rooms apart, all glow a little
  const room = fract(sin(dot(vec2(floor(along.div(pu)), floor(p.y.div(ph))), vec2(12.9898, 78.233))).mul(43758.5453));
  const on = mix(step(0.66, room), float(0.2), smoothstep(0.35, 0.9, fwidth(along.div(pu))));
  glow(m, WARM.mul(pane).mul(on).mul(night));
  return m;
}

export function flat(name: string, tints = FLAT) {
  const m = new THREE.MeshLambertNodeMaterial();
  const c = tints[name];
  m.colorNode = c ? vec3(...c) : color();
  if (name.startsWith('road')) glow(m, WARM.mul(night).mul(name === 'road' ? 0.05 : 0.14)); // street lamps
  if (name === 'lamp') glow(m, color().mul(night).mul(1.6)); // shines by itself after dark
  return m;
}

// Light 3D: one plain colour for each thing, and nothing in it that a slow phone would have to work out
const PLAIN = { ...FLAT, land: [0.74, 0.7, 0.62], road: [0.27, 0.29, 0.33], road_major: [0.22, 0.24, 0.28], green: [0.3, 0.54, 0.22], water: [0.13, 0.42, 0.5] } as typeof FLAT;
function simple(name: string) {
  if (WINDOWS[name.slice(5)]) return wall(name.slice(5));
  const m = flat(name, PLAIN);
  if (name === 'land') m.colorNode = vec3(...PLAIN.land!).mul(float(1).sub(night.mul(0.7))); // the roads and windows shine out of it
  return m;
}

// three.js works out every value of a material with nodes again for every mesh in every frame, which a phone's JavaScript
// is far too slow for with hundreds of meshes. Nothing in a tile changes by itself: what does (light, night, the camera)
// is shared by all meshes, in `renderGroup`, and still comes in once a frame.
export function still<M extends THREE.NodeMaterial>(m: M) {
  const setup = m.setupObserver.bind(m);
  m.setupObserver = (b) => Object.assign(setup(b), { hasNode: false });
  return m;
}

// Materials by name; `cover` gives the version that leaves out what a finer level shows.
export function makeMaterials(draw: (name: string, far?: boolean) => THREE.MeshLambertNodeMaterial = simple) {
  const made = new Map<string, THREE.Material>();
  // `far`: for a level that is only seen from afar
  const material = (name: string, far = false, cover?: Cover) => {
    const key = `${name}/${far}/${cover?.id ?? ''}`;
    let m = made.get(key) as THREE.MeshLambertNodeMaterial | undefined;
    if (!m) {
      m = still(draw(name, far));
      if (cover) m.maskNode = cover.mask;
      // the bare ground lies a hand under grass and water, which from kilometres away is too little to stay under them
      if (name === 'land') Object.assign(m, { polygonOffset: true, polygonOffsetFactor: 0.2, polygonOffsetUnits: 1 }); // more would sink it below the sea
      made.set(key, m);
    }
    return m;
  };
  return Object.assign(material, { dispose() { for (const m of made.values()) m.dispose(); } });
}
