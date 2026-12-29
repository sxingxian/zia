// The detailed look, for maps made with more in them (Singapore so far): glass that mirrors the sky, weathered paint,
// paving, grass, asphalt, tiled roofs, leaves and rippled water. All of it is drawn, so it adds nothing to a download.
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cos, cross, dot, float, floor, Fn, fract, fwidth, max, mix, modelScale, normalize, normalLocal, normalWorld, positionLocal, positionWorld, reflect, renderGroup, sin, smoothstep, step, texture, uniform, vec2, vec3 } from 'three/tsl';
import { band, color, flat, glow, night, STREET, WARM, WINDOWS } from './materials.ts';

// Where the light comes from and the colour of the sky, for glass and water. Set by the scene.
export const toLight = uniform(new THREE.Vector3(0, 1, 0)).setGroup(renderGroup);
export const skyTop = uniform(new THREE.Vector3()).setGroup(renderGroup);
export const skyLow = uniform(new THREE.Vector3()).setGroup(renderGroup);
export const sunGlow = uniform(new THREE.Vector3()).setGroup(renderGroup);

// One small seamless picture of noise gives grass, asphalt, concrete, leaves and ripples their grain.
// r: soft, g: fine, b: speckle. Its period divides a tile's side, so tiles meet without a seam.
let made: THREE.DataTexture | undefined; // when first needed
const noise = () => made ??= (() => {
  const N = 256;
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const octave = (cells: number) => {
    const v = Float32Array.from({ length: cells * cells }, rand);
    return (x: number, y: number) => {
      const [fx, fy] = [(x / N) * cells, (y / N) * cells];
      const [i, j] = [Math.floor(fx), Math.floor(fy)];
      const [u, w] = [fx - i, fy - j].map((t) => t * t * (3 - 2 * t)) as [number, number];
      const at = (a: number, b: number) => v[((b + cells) % cells) * cells + ((a + cells) % cells)]!;
      return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
    };
  };
  const layers = [[octave(4), octave(8), octave(16)], [octave(32), octave(64), octave(128)]] as const;
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = (y * N + x) * 4;
    layers.forEach((l, c) => { d[k + c] = 255 * (l[0](x, y) * 0.5 + l[1](x, y) * 0.3 + l[2](x, y) * 0.2); });
    d[k + 2] = rand() * 255; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
})();
// Lights in the rooms of a town, one dot a room. Seen from far the phone blends the dots by
// itself, so a wall fades to a soft glow instead of flickering.
let lit: THREE.DataTexture | undefined;
const rooms = () => lit ??= (() => {
  const N = 256;
  const soft = noise().image.data as Uint8Array;
  let seed = 23;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const d = new Uint8Array(N * N * 4);
  for (let k = 0; k < d.length; k += 4) {
    const home = THREE.MathUtils.smoothstep(soft[k]! / 255, 0.3, 0.72); // more in some parts of a building than in others
    const on = rand() < 0.16 + 0.1 * home ? 0.3 + 0.7 * rand() ** 2 : 0;
    const cool = rand() < 0.22 ? 1 : 0; // now and then a white lamp among the warm ones
    d[k] = 255 * on; d[k + 1] = 255 * on * (0.66 + 0.2 * cool); d[k + 2] = 255 * on * (0.3 + 0.5 * cool); d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
})();
export function lamplight(along: THREE.Node<'float'>, up: THREE.Node<'float'>, pu: number, ph: number) {
  const at = vec2(along.div(pu), up.div(ph));
  const small = smoothstep(0.15, 0.8, max(fwidth(at.x), fwidth(at.y))); // too small to tell apart: nearly even
  return mix(texture(rooms(), at.div(256)).rgb, vec3(0.13, 0.092, 0.047), small.mul(0.8));
}
const inTile = () => positionLocal.mul(modelScale); // metres
const grain = (at: THREE.Node<'vec2'>, metres: number) => texture(noise(), at.div(metres));
const hash = (at: THREE.Node<'vec2'>) => fract(sin(dot(at, vec2(12.9898, 78.233))).mul(43758.5453));
const sky3 = (up: THREE.Node<'float'>) => mix(skyLow, skyTop, smoothstep(-0.05, 0.75, up));

// What a facade has besides its windows: frame width, sill and slab shades, how much glass mirrors the sky, open ground floor
type Look = { frame: number; slab: number; mirror: number; ground: number; open?: boolean; bars?: number; tone: number };
const LOOK: Record<string, Look> = {
  tower: { frame: 0.05, slab: 0.5, mirror: 0.8, ground: 5, tone: 1.05 },
  office: { frame: 0.07, slab: 0.82, mirror: 0.55, ground: 4.5, tone: 1 },
  residential: { frame: 0.08, slab: 0.78, mirror: 0.4, ground: 3.6, tone: 1.05 },
  hdb: { frame: 0.08, slab: 0.8, mirror: 0.3, ground: 3.2, open: true, tone: 1.05 },
  house: { frame: 0.1, slab: 0.9, mirror: 0.25, ground: 3.2, open: true, tone: 1.05 },
  industrial: { frame: 0.1, slab: 0.92, mirror: 0.3, ground: 0, tone: 1 },
  civic: { frame: 0.1, slab: 0.85, mirror: 0.4, ground: 4, tone: 1 },
};

// Lamps under a ceiling at height `top`, every few metres: bright above, fading to the floor
function lamps(along: THREE.Node<'float'>, y: THREE.Node<'float'>, top: number) {
  if (!top) return float(0);
  const x = abs(fract(along.div(6.2)).sub(0.5)).mul(2);
  return float(1).sub(x.mul(0.8)).pow(2).mul(smoothstep(-0.4 * top, top, y)).mul(float(1).sub(smoothstep(top * 0.82, top * 0.86, y))).mul(0.3);
}

function wall(style: string) {
  const [pu, u0, u1, ph, h0, h1, glass] = WINDOWS[style] ?? WINDOWS.residential!;
  const look = LOOK[style] ?? LOOK.residential!;
  const m = new THREE.MeshLambertNodeMaterial();
  // measured inside the tile, so windows stay put when the scene's origin moves
  const p = inTile();
  const along = p.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
  const g = look.ground;
  const up = p.y.sub(g);
  const above = g ? step(0, up) : float(1);
  const cell = vec2(floor(along.div(pu)), floor(up.div(ph)));
  const r = hash(cell);
  const bay = hash(vec2(cell.x, 3.7));
  const sharp = float(1).sub(smoothstep(0.12, 0.5, fwidth(along.div(pu)))); // small parts only where they can be seen

  // windows, their frames, and the shade the wall throws into them
  const f = look.frame;
  const inner = band(along, pu, u0 + f / pu, u1 - f / pu).mul(band(up, ph, h0 + f / ph, h1 - f / ph));
  const outer = band(along, pu, u0, u1).mul(band(up, ph, h0, h1));
  const split = style === 'tower' ? float(0) : band(along, pu, (u0 + u1) / 2 - f / pu / 2, (u0 + u1) / 2 + f / pu / 2).mul(sharp);
  const pane = inner.mul(float(1).sub(split)).mul(above);
  const frame = max(outer.mul(above).sub(pane), 0);
  const y01 = fract(up.div(ph));
  const shade = float(1).sub(smoothstep(h1 - 0.16, h1, y01).mul(0.55)); // darker under the lintel

  const sheer = style === 'tower' || style === 'office'; // a curtain wall is one sheet of glass: its panes hardly differ
  // glass: rooms behind it, some with curtains, and the sky and the sun on it
  const eye = normalize(cameraPosition.sub(positionWorld));
  const n = normalize(normalWorld.add(vec3(r.sub(0.5), hash(cell.yx).sub(0.5), bay.sub(0.5)).mul(sheer ? 0.012 : 0.04).mul(sharp)));
  const mirrored = reflect(eye.negate(), n);
  const edge = float(1).sub(max(dot(eye, n), 0)).pow(3);
  const curtain = step(0.72, r).mul(sheer ? 0.05 : 0.5);
  const room = mix(vec3(glass[0]! * 0.7, glass[1]! * 0.7, glass[2]! * 0.7), vec3(0.5, 0.47, 0.42), curtain).mul(shade).mul(sheer ? r.mul(0.14).add(0.95) : r.mul(0.4).add(0.75));
  const mirror = float(look.mirror).mul(edge.mul(0.75).add(0.25));
  const behind = smoothstep(-0.25, 0.1, mirrored.y); // towards the ground it mirrors other buildings
  const seen = mix(vec3(0.1, 0.105, 0.11), sky3(mirrored.y), behind).mul(float(1).sub(night.mul(0.85)));
  const flash = max(dot(mirrored, toLight), 0).pow(180).mul(2.2);

  // the wall itself: weather, slab lines, and the building's second colour in some bays
  const own = color().mul(look.tone);
  const dirt = grain(vec2(along, p.y.mul(0.25)), 12.5).r.mul(0.22).add(0.86);
  let paint = own.mul(dirt);
  if (style === 'hdb' || style === 'residential') {
    const second = mix(own, own.mul(own).mul(vec3(1.02, 0.96, 0.9)), 0.85);
    paint = mix(paint, second.mul(dirt), step(0.74, bay).mul(0.8));
    // air-conditioner ledges under some windows
    const unit = band(along, pu, u1 + 0.03, Math.min(u1 + 0.24, 0.98)).mul(band(up, ph, 0.12, 0.36)).mul(step(0.35, r)).mul(sharp).mul(above);
    paint = mix(paint, vec3(0.42, 0.42, 0.41), unit);
  }
  const slab = band(up, ph, 0, 0.055).mul(above);
  paint = mix(paint, paint.mul(look.slab), slab);
  const drip = band(up, ph, h0 - 0.09, h0).mul(band(along, pu, u0 - 0.02, u1 + 0.02)).mul(above).mul(sharp); // shade under the sill
  paint = paint.mul(float(1).sub(drip.mul(0.3)));

  let body = mix(paint, mix(vec3(0.62, 0.62, 0.6), vec3(0.16, 0.17, 0.18), style === 'tower' || style === 'office' ? 1 : 0), frame.mul(0.8));
  body = mix(body, room, pane);
  let lit: THREE.Node<'vec3'> = seen.mul(mirror).add(sunGlow.mul(flash)).mul(pane);

  if (g) { // the ground floor: open with pillars under flats, shop windows elsewhere
    const low = float(1).sub(above);
    const pillar = look.open ? band(along, 3.6, 0, 0.14) : band(along, 4.2, 0, 0.08);
    const beam = smoothstep(g - 0.55, g - 0.5, p.y);
    const solid = max(pillar, beam);
    const deep = look.open ? mix(vec3(0.17, 0.165, 0.155), vec3(0.055, 0.055, 0.055), p.y.div(g)) : mix(vec3(0.2, 0.18, 0.15), vec3(0.07, 0.075, 0.08), p.y.div(g));
    body = mix(body, mix(deep, own.mul(0.92), solid), low);
    if (!look.open) lit = lit.add(seen.mul(mirror).mul(0.5).mul(low).mul(float(1).sub(solid)));
  }
  m.colorNode = body.mul(smoothstep(-2, 9, p.y).mul(0.25).add(0.75)); // less sky reaches the foot of a wall
  const down = lamps(along, p.y, g).mul(float(1).sub(above)); // and the ground floor has its own lamps
  glow(m, lit.add(max(lamplight(along, up, pu, ph).mul(pane), WARM.mul(down)).mul(night)));
  return m;
}

// Painted wall without windows: end walls, parapets, tanks
function plain(style: string) {
  const m = new THREE.MeshLambertNodeMaterial();
  const p = inTile();
  const along = p.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
  const dirt = grain(vec2(along, p.y.mul(0.25)), 12.5).r.mul(0.24).add(0.86);
  const line = style === 'gable' ? band(p.y.sub(3.2), 2.8, 0, 0.03).mul(0.14) : float(0);
  m.colorNode = color().mul(dirt).mul(float(1).sub(line)).mul(style === 'gable' ? smoothstep(-2, 9, p.y).mul(0.25).add(0.75) : 1);
  return m;
}

// A stack of balconies: on every floor a parapet, the shade behind it and a glass door deep inside
function balconies() {
  const m = new THREE.MeshLambertNodeMaterial();
  const p = inTile();
  const along = p.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
  const ph = 3;
  const gap = band(p.y, ph, 0.42, 0.93);
  const y01 = fract(p.y.div(ph));
  const r = hash(vec2(floor(along.div(3.6)), floor(p.y.div(ph))));
  const own = color();
  const dirt = grain(vec2(along, p.y.mul(0.25)), 12.5).r.mul(0.2).add(0.88);
  const inside = mix(vec3(0.1, 0.115, 0.125), own.mul(0.4), band(along, 1.8, 0, 0.3)).mul(float(1.1).sub(smoothstep(0.4, 0.95, y01).mul(0.7)));
  const slab = band(p.y, ph, 0.93, 1.02).mul(0.18);
  m.colorNode = mix(own.mul(dirt).mul(float(1).sub(slab)), inside, gap);
  glow(m, WARM.mul(gap).mul(step(0.62, r)).mul(night).mul(0.8));
  return m;
}

// The side of a block of flats with the common corridors: a parapet, the shade behind it, doors and windows deep inside
function corridor() {
  const m = new THREE.MeshLambertNodeMaterial();
  const p = inTile();
  const along = p.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
  const g = 3.2, ph = 2.8;
  const up = p.y.sub(g);
  const above = step(0, up);
  const cell = vec2(floor(along.div(3.1)), floor(up.div(ph)));
  const r = hash(cell);
  const gap = band(up, ph, 0.4, 0.93).mul(above);
  const y01 = fract(up.div(ph));
  const door = band(along, 6.2, 0.1, 0.25), win = band(along, 6.2, 0.4, 0.62);
  const own = color().mul(0.95);
  const dirt = grain(vec2(along, p.y.mul(0.25)), 12.5).r.mul(0.22).add(0.88);
  const back = own.mul(0.42).mul(float(1).sub(door.mul(0.45))).mul(float(1).sub(win.mul(0.6)));
  const depth = float(1.05).sub(smoothstep(0.4, 0.95, y01).mul(0.75));
  let body = mix(own.mul(dirt), back.mul(depth), gap);
  body = mix(body, own.mul(0.55), band(up, ph, 0.93, 1).mul(above).mul(0.5));
  body = mix(body, own.mul(0.8), band(along, 12.4, 0, 0.03).mul(gap)); // pillars
  const wash = band(along, 3.1, 0.2, 0.75).mul(band(up, ph, 0.42, 0.62)).mul(step(0.86, r)).mul(above); // laundry and plants on some rails
  body = mix(body, mix(vec3(0.5, 0.3, 0.25), vec3(0.25, 0.38, 0.5), hash(cell.yx)), wash.mul(0.7));
  const pillar = band(along, 3.6, 0, 0.14), beam = smoothstep(g - 0.55, g - 0.5, p.y);
  const low = float(1).sub(above);
  body = mix(body, mix(mix(vec3(0.17, 0.165, 0.155), vec3(0.055, 0.055, 0.055), p.y.div(g)), own.mul(0.92), max(pillar, beam)), low);
  m.colorNode = body.mul(smoothstep(-2, 9, p.y).mul(0.25).add(0.75));
  const lamp = max(lamps(along, fract(up.div(ph)).mul(ph).sub(1), 1.6).mul(gap), lamps(along, p.y, g).mul(low));
  glow(m, WARM.mul(lamp).mul(night));
  return m;
}

function water() {
  const m = new THREE.MeshLambertNodeMaterial();
  const at = vec2(positionWorld.x, positionWorld.z);
  const a = grain(at.add(vec2(3, 9)), 47);
  const b = grain(vec2(at.y, at.x), 13);
  const away = cameraPosition.sub(positionWorld);
  const calm = float(1).sub(smoothstep(200, 2500, away.length())).mul(0.12);
  const n = normalize(vec3(a.g.add(b.r).sub(1).mul(calm), 1, a.r.add(b.g).sub(1).mul(calm)));
  const eye = normalize(away);
  const mirrored = reflect(eye.negate(), n);
  const edge = float(1).sub(max(dot(eye, n), 0)).pow(4).mul(0.85).add(0.08);
  m.colorNode = mix(vec3(0.035, 0.13, 0.145), vec3(0.06, 0.19, 0.19), a.r);
  const flash = max(dot(mirrored, toLight), 0).pow(260).mul(3);
  glow(m, sky3(mirrored.y).mul(edge).add(sunGlow.mul(flash)).mul(float(1).sub(night.mul(0.35))));
  return m;
}

function ground(name: string) {
  const m = new THREE.MeshLambertNodeMaterial();
  const p = inTile();
  const at = vec2(p.x, p.z);
  const wide = grain(at, 125), near = grain(at, 12.5), tiny = grain(at, 2.5);
  const close = float(1).sub(smoothstep(0.1, 1.2, fwidth(p.x).add(fwidth(p.z))));
  if (name === 'green') {
    const c = mix(vec3(0.1, 0.17, 0.045), vec3(0.19, 0.25, 0.085), wide.r.mul(0.7).add(near.g.mul(0.3)));
    m.colorNode = mix(c, c.mul(tiny.g.mul(1.1).add(0.45)), close).mul(smoothstep(0.25, 0.5, near.r).mul(0.2).add(0.85));
  } else if (name.startsWith('road')) {
    const c = name === 'road' ? vec3(0.13, 0.13, 0.132) : vec3(0.1, 0.1, 0.104);
    m.colorNode = c.mul(near.r.mul(0.5).add(0.75)).mul(mix(float(1), tiny.b.mul(0.5).add(0.75), close));
    glow(m, STREET.mul(night).mul(name === 'road' ? 0.045 : 0.12)); // street lamps
  } else { // open ground in town: concrete and paving
    const joint = max(band(p.x, 3.125, 0, 0.02), band(p.z, 3.125, 0, 0.02)).mul(close);
    const c = mix(name === 'pave' ? vec3(0.4, 0.385, 0.36) : vec3(0.3, 0.29, 0.262), name === 'pave' ? vec3(0.5, 0.485, 0.455) : vec3(0.4, 0.385, 0.35), wide.r.mul(0.5).add(near.r.mul(0.5)));
    m.colorNode = c.mul(tiny.g.mul(0.2).add(0.9)).mul(float(1).sub(joint.mul(0.3)));
    if (name === 'pave') glow(m, WARM.mul(night).mul(0.035)); // the lamps along paths
  }
  return m;
}

function roof(name: string) {
  const m = new THREE.MeshLambertNodeMaterial();
  const p = inTile();
  const at = vec2(p.x, p.z);
  const near = grain(at, 12.5), wide = grain(at, 41.666);
  if (name === 'roof_pitched') { // rows of tiles down the slope
    const side = normalize(cross(normalWorld, vec3(0, 1, 0)));
    const row = band(p.y, 0.22, 0, 0.3), col = band(p.dot(side), 0.32, 0, 0.18);
    m.colorNode = color().mul(near.g.mul(0.5).add(0.7)).mul(float(1).sub(max(row, col).mul(0.35)));
  } else {
    const seam = max(band(p.x, 6.25, 0, 0.02), band(p.z, 6.25, 0, 0.02));
    m.colorNode = color().mul(1.1).mul(wide.r.mul(0.5).add(near.r.mul(0.35)).add(0.55)).mul(float(1).sub(seam.mul(0.22)));
  }
  return m;
}

function leaves() {
  const m = new THREE.MeshLambertNodeMaterial();
  const at = attribute<'vec4'>('color', 'vec4');
  const p = positionLocal;
  const speck = grain(vec2(p.x.add(p.y.mul(0.7)), p.z.add(p.y.mul(0.4))), 7);
  const own = texture(noise(), vec2(positionWorld.x, positionWorld.z).div(97));
  const leaf = mix(vec3(0.045, 0.1, 0.022), vec3(0.14, 0.215, 0.055), at.r.mul(0.65).add(speck.g.mul(0.5)).add(own.r.sub(0.5).mul(0.5)));
  m.colorNode = mix(vec3(0.17, 0.13, 0.1), leaf.mul(speck.b.mul(0.35).add(0.82)), at.g);
  return m;
}

// The same town from afar, where a window is a dot: what cannot be seen is not worked out, which a phone feels in every frame
function afar(name: string) {
  const m = new THREE.MeshLambertNodeMaterial();
  const p = inTile();
  const at = vec2(p.x, p.z);
  if (name.startsWith('wall_')) {
    const [pu, u0, u1, ph, h0, h1, glass] = WINDOWS[name.slice(5)] ?? WINDOWS.residential!;
    const windows = !!WINDOWS[name.slice(5)];
    const along = p.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
    const part = grain(at, 390); // the same for a whole building, another for the next
    const own = color().mul(part.r.mul(0.7).add(0.62));
    const foot = smoothstep(-6, 38, p.y); // less sky below, and the glow of the street
    if (!windows) { m.colorNode = own.mul(foot.mul(0.3).add(0.7)); return m; }
    const pane = band(along, pu, u0, u1).mul(band(p.y, ph, h0, h1));
    m.colorNode = mix(own, vec3(glass[0]!, glass[1]!, glass[2]!).add(skyLow.mul(0.12)), pane.mul(0.85)).mul(foot.mul(0.3).add(0.7));
    const awake = smoothstep(0.35, 0.65, part.g).mul(1.9).add(0.25);
    glow(m, lamplight(along, p.y, pu, ph).mul(pane).mul(awake).add(WARM.mul(float(1).sub(foot)).mul(0.05)).mul(night));
    return m;
  }
  const high = smoothstep(5_000, 25_000, cameraPosition.y);
  const wide = grain(at, name.startsWith('roof') ? 41.666 : 125).r;
  if (name === 'water') {
    const away = normalize(cameraPosition.sub(positionWorld));
    const edge = float(1).sub(max(away.y, 0)).pow(4).mul(0.85).add(0.08);
    m.colorNode = mix(vec3(0.035, 0.13, 0.145), vec3(0.06, 0.19, 0.19), wide);
    glow(m, sky3(away.y).mul(edge).mul(float(1).sub(night.mul(0.35)))); // as `water`, with a calm surface
  } else if (name === 'green') { // crowns of trees, here closer together, there open grass
    const crowns = grain(at, 62.5);
    m.colorNode = mix(vec3(0.145, 0.215, 0.072), vec3(0.098, 0.165, 0.052), smoothstep(0.3, 0.72, crowns.g.mul(0.45).add(wide.mul(0.55)))).mul(crowns.r.mul(0.28).add(0.86)); // soft: strong patches look like camouflage
  }
  else if (name.startsWith('road')) {
    m.colorNode = vec3(name === 'road' ? 0.13 : 0.1);
    glow(m, STREET.mul(night).mul(high.mul(name === 'road' ? 1 : 5).add(1)).mul(name === 'road' ? 0.045 : 0.12)); // from high up they draw the town
  } else if (name === 'land' || name === 'pave') {
    m.colorNode = mix(vec3(0.3, 0.29, 0.262), vec3(0.37, 0.355, 0.32), wide).mul(float(1).sub(night.mul(0.4))); // the roads and windows shine out of it
    glow(m, STREET.mul(wide.mul(0.05).add(grain(at, 16_000).r.mul(high).mul(0.05))).mul(night)); // lit yards and squares, and the glow of a town
  }
  else m.colorNode = color().mul(wide.mul(0.6).add(0.7));
  return m;
}

// The material for a name in the map file
export function detailed(name: string, far = false) {
  if (far && /^(wall_|roof|water$|land$|pave$|green$|road)/.test(name)) return afar(name);
  if (name === 'wall_corridor') return corridor();
  if (name === 'wall_balcony') return balconies();
  if (name === 'wall_gable' || name === 'wall_plain' || name === 'wall_dark') return plain(name);
  if (name.startsWith('wall_')) return wall(name.slice(5));
  if (name === 'water') return water();
  if (name === 'land' || name === 'pave' || name === 'green' || name.startsWith('road')) return ground(name);
  if (name.startsWith('roof')) return roof(name);
  if (name === 'tree') return leaves();
  if (name === 'grove') return planted();
  return flat(name);
}

// A lumpy ball of leaves. The colour says how light it is there (r) and whether it is leaf or bark (g).
type Clump = [x: number, y: number, z: number, radius: number];
function tree(clumps: Clump[], detail: number, trunk: boolean) {
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const [at, nrm, col]: [number[], number[], number[]] = [[], [], []];
  const n = new THREE.Vector3();
  for (const [x, y, z, r] of clumps) {
    const p = new THREE.IcosahedronGeometry(1, detail).attributes.position!;
    const bump = new Map<string, number>(); // the same corner of two faces moves the same way
    for (let i = 0; i < p.count; i++) {
      const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
      const k = [a, b, c].map((v) => v.toFixed(2)).join();
      if (!bump.has(k)) bump.set(k, 0.82 + rand() * 0.36);
      const s = bump.get(k)! * r;
      const [px, py, pz] = [x + a * s, y + b * s * 0.78, z + c * s];
      at.push(px, py, pz);
      n.set(px * 0.6 + a, (py - 4) * 0.5 + b, pz * 0.6 + c).normalize(); // lit as one crown
      nrm.push(n.x, n.y, n.z);
      col.push(THREE.MathUtils.clamp((py - 3) / 4, 0, 1), 1, 0, 1);
    }
  }
  if (trunk) {
    const t = new THREE.CylinderGeometry(0.16, 0.26, 3.6, 5, 1, true).translate(0, 1.8, 0).toNonIndexed();
    at.push(...t.attributes.position!.array);
    nrm.push(...t.attributes.normal!.array);
    for (let i = 0; i < t.attributes.position!.count; i++) col.push(0, 0, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return g;
}
// Every tree is a simple one; the nearest ones get the full crown around it
export const farTree = () => tree([[0, 4.7, 0, 2.5]], 0, true);
export const nearTree = () => tree([[0, 5.4, 0, 2.1], [1.5, 4.5, 0.5, 1.6], [-1.3, 4.7, 0.9, 1.6], [0.2, 4.4, -1.6, 1.7], [-0.9, 4.1, -0.9, 1.4], [0.5, 4.1, 1.6, 1.4]], 1, false);

// All the simple trees of a tile: one tree, drawn at each `spot` (x east, z south, how large). three.js's own InstancedMesh makes
// a new program for every tile, and a phone stands still for each.
export function grove(one: THREE.BufferGeometry, trees: [number, number, number][]) {
  const g = new THREE.InstancedBufferGeometry();
  // attributes of its own on the same numbers: they go when the tile goes
  for (const k of ['position', 'normal', 'color']) { const a = one.attributes[k]!; g.setAttribute(k, new THREE.BufferAttribute(a.array, a.itemSize)); }
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(trees.flat()), 3));
  g.instanceCount = trees.length;
  return g;
}
function planted() {
  const m = leaves();
  m.positionNode = Fn(() => {
    const spot = attribute<'vec3'>('spot', 'vec3');
    const [s, c] = [sin(spot.x), cos(spot.x)]; // each turned its own way
    const turned = (v: THREE.Node<'vec3'>) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    normalLocal.assign(turned(normalLocal));
    return turned(positionLocal).mul(spot.z).add(vec3(spot.x, 0, spot.y));
  })();
  return m;
}
