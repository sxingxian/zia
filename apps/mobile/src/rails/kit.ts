// What the model of a station is put together from: parts of simple shapes, joined to one mesh for each material, with their
// colours in the corners. No pictures but the letters, so it adds next to nothing to the app.
import * as THREE from 'three/webgpu';
import { abs, attribute, float, floor, Fn, fract, fwidth, hash, max, mix, normalLocal, positionLocal, smoothstep, step, texture, uv, vec2 } from 'three/tsl';
import letters from './letters.json';

export type Look = 'matt' | 'shiny' | 'glass' | 'lamp' | 'tiles' | 'wall' | 'grain' | 'ink';
type Part = { at: number[]; normal: number[]; color: number[]; uv: number[] };
type P2 = readonly [x: number, y: number];

// Tiles and grain are worked out from the place on the thing, so they run through from one part to the next and never flicker
const across = Fn(() => { const n = abs(normalLocal); return mix(mix(positionLocal.xy, positionLocal.zy, step(0.5, n.x)), positionLocal.xz, step(0.5, n.y)); });
const tiled = (size: number, joint: number) => {
  const p = across().div(size), w = fwidth(p).max(0.0001), d = float(0.5).sub(abs(fract(p).sub(0.5))); // to the next joint
  const line = max(float(1).sub(smoothstep(joint, w.x.add(joint), d.x)), float(1).sub(smoothstep(joint, w.y.add(joint), d.y)));
  const far = max(w.x, w.y).mul(3).min(1); // from far away the joints melt into the tiles
  return float(1).sub(line.mul(0.16).mul(float(1).sub(far))).mul(mix(0.96, 1.02, hash(floor(p).dot(vec2(157, 113)))));
};
const grain = (size: number) => { const p = across().div(size), near = float(1).sub(max(fwidth(p).x, fwidth(p).y).min(1)); return float(1).add(hash(floor(p).dot(vec2(269, 183)).add(1000)).sub(0.5).mul(0.16).mul(near)); };

export function looks(sheet: THREE.Texture) {
  const tint = attribute<'vec3'>('color', 'vec3');
  const std = (roughness: number, metalness = 0) => { const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness }); m.colorNode = tint; return m; };
  const out: Record<Look, THREE.Material> = { matt: std(0.78), shiny: std(0.38, 0.25), tiles: std(0.45), wall: std(0.5), grain: std(0.95), lamp: std(1), glass: std(0.1), ink: std(0.6) };
  (out.tiles as THREE.MeshStandardNodeMaterial).colorNode = tint.mul(tiled(1.2, 0.012));
  (out.wall as THREE.MeshStandardNodeMaterial).colorNode = tint.mul(tiled(0.6, 0.02));
  (out.grain as THREE.MeshStandardNodeMaterial).colorNode = tint.mul(grain(0.12));
  (out.lamp as THREE.MeshStandardNodeMaterial).emissiveNode = tint;
  Object.assign(out.glass, { transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  const ink = out.ink as THREE.MeshStandardNodeMaterial;
  Object.assign(ink, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  ink.opacityNode = texture(sheet, uv()).a;
  ink.emissiveNode = tint.mul(0.35);
  return out;
}
export type Looks = ReturnType<typeof looks>;

// Smooth where faces meet at less than `sharp`, an edge where they meet at more
function crease(g: THREE.BufferGeometry, sharp: number) {
  const p = g.getAttribute('position'), n = p.count, key = (i: number) => `${Math.round(p.getX(i) * 1e3)},${Math.round(p.getY(i) * 1e3)},${Math.round(p.getZ(i) * 1e3)}`;
  const face: THREE.Vector3[] = [], at = new Map<string, THREE.Vector3[]>(), [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    const f = b.clone().cross(c); face.push(f);
    for (let k = 0; k < 3; k++) { const its = at.get(key(i + k)); if (its) its.push(f); else at.set(key(i + k), [f]); }
  }
  const out = new Float32Array(n * 3), cos = Math.cos(sharp), sum = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const own = face[Math.floor(i / 3)]!, long = own.length() || 1;
    sum.set(0, 0, 0);
    for (const f of at.get(key(i))!) if (f.dot(own) >= cos * long * f.length()) sum.add(f);
    sum.normalize().toArray(out, i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

const PLACE = new Map([...letters.chars].map((c, i) => [c, i]));
export const canWrite = (text: string) => [...text].every((c) => PLACE.has(c));
export const wide = (text: string) => [...text].reduce((n, c) => n + (letters.wide[PLACE.get(c) ?? 0] ?? 0), 0); // times the size of the letters

// The corners of each letter's two triangles: from 0 on, with the middle of a capital at 0
export function* corners(words: string, size: number): Generator<[x: number, y: number, u: number, v: number]> {
  const { cols, rows, cell, left, foot } = letters;
  let at = 0;
  for (const c of words) {
    const i = PLACE.get(c)!, [u, v] = [(i % cols) / cols, Math.floor(i / cols) / rows];
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) yield [at + (a * cell - left) * size, (b * cell - foot - 0.35) * size, u + a / cols, v + (1 - b) / rows];
    at += letters.wide[i]! * size;
  }
}

const colour = new THREE.Color();
export class Kit {
  private by = new Map<Look, Part>();
  shade: [x: number, z: number, w: number, d: number, soft: number][] = []; // what stands on the floor here
  at?: { x: number; y: number; z: number; turn: number }; // where what comes next stands, and how it is turned; else as it says itself

  private place(p: number[], n: number[], x: number, y: number, z: number, a: number, b: number, c: number) {
    if (!this.at) { p.push(x, y, z); n.push(a, b, c); return; }
    const { at } = this, [cos, sin] = [Math.cos(at.turn), Math.sin(at.turn)];
    p.push(at.x + x * cos + z * sin, at.y + y, at.z - x * sin + z * cos); n.push(a * cos + c * sin, b, c * cos - a * sin);
  }
  stand(x: number, z: number, w: number, d: number, soft: number) {
    if (this.at) { const { at } = this, [cos, sin] = [Math.cos(at.turn), Math.sin(at.turn)], [c, s] = [Math.abs(cos), Math.abs(sin)]; [x, z, w, d] = [at.x + x * cos + z * sin, at.z - x * sin + z * cos, w * c + d * s, w * s + d * c]; }
    this.shade.push([x, z, w, d, soft]);
  }

  add(g: THREE.BufferGeometry, look: Look, tint: string, x = 0, y = 0, z = 0, turn = 0) {
    const s = g.index ? g.toNonIndexed() : g;
    if (turn) s.rotateY(turn);
    const [p, n] = [s.getAttribute('position'), s.getAttribute('normal')];
    let to = this.by.get(look);
    if (!to) this.by.set(look, (to = { at: [], normal: [], color: [], uv: [] }));
    colour.set(tint);
    for (let i = 0; i < p.count; i++) { this.place(to.at, to.normal, p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z, n.getX(i), n.getY(i), n.getZ(i)); to.color.push(colour.r, colour.g, colour.b); }
    g.dispose();
    return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, look: Look, tint: string) { return this.add(new THREE.BoxGeometry(w, h, d), look, tint, x, y, z); } // y is its middle
  on(w: number, h: number, d: number, x: number, y: number, z: number, look: Look, tint: string, soft = 0.7) { this.stand(x, z, w, d, soft); return this.box(w, h, d, x, y + h / 2, z, look, tint); } // stands on y
  tube(r: number, h: number, x: number, y: number, z: number, look: Look, tint: string, top = r, n = 24) { this.stand(x, z, r * 2, r * 2, 0.7); return this.add(new THREE.CylinderGeometry(top, r, h, n), look, tint, x, y + h / 2, z); }
  // A shape seen from the side, d deep, with soft edges
  side(shape: P2[] | THREE.Shape, d: number, x: number, y: number, z: number, look: Look, tint: string, soft = 0) {
    const s = shape instanceof THREE.Shape ? shape : new THREE.Shape(shape.map(([a, b]) => new THREE.Vector2(a, b))), deep = d - soft * 2;
    const g = new THREE.ExtrudeGeometry(s, { depth: deep, bevelEnabled: soft > 0, bevelSize: soft, bevelThickness: soft, bevelOffset: -soft, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -deep / 2);
    return this.add(crease(g.index ? g.toNonIndexed() : g, 0.7), look, tint, x, y, z);
  }
  soft(w: number, h: number, d: number, x: number, y: number, z: number, look: Look, tint: string, edge = 0.08, shade = 0.8) { // stands on y, with rounded edges
    if (shade) this.stand(x, z, w, d, shade);
    return this.side([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], d, x, y, z, look, tint, edge);
  }
  smooth(g: THREE.BufferGeometry, look: Look, tint: string, x: number, y: number, z: number) { return this.add(crease(g.index ? g.toNonIndexed() : g, 3.2), look, tint, x, y, z); }
  smoothed(g: THREE.BufferGeometry, look: Look, tint: string, x: number, y: number, z: number) { return this.add(crease(g.index ? g.toNonIndexed() : g, 0.7), look, tint, x, y, z); } // edges stay
  // Words from the left, or around their middle; `turn` is where they face. Nothing where a letter is missing
  text(words: string, size: number, x: number, y: number, z: number, turn: number, tint: string, from: 'left' | 'middle' = 'middle') {
    if (!canWrite(words)) return this;
    let to = this.by.get('ink');
    if (!to) this.by.set('ink', (to = { at: [], normal: [], color: [], uv: [] }));
    colour.set(tint);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)], from0 = from === 'middle' ? (-wide(words) * size) / 2 : 0;
    for (const [a, b, u, v] of corners(words, size)) { const across1 = from0 + a; this.place(to.at, to.normal, x + across1 * cos, y + b, z - across1 * sin, sin, 0, cos); to.color.push(colour.r, colour.g, colour.b); to.uv.push(u, v); }
    return this;
  }
  done(into: THREE.Object3D, all: Looks, sun = false) {
    for (const [look, p] of this.by) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p.at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.normal, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(p.color, 3));
      if (p.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
      const m = new THREE.Mesh(g, all[look]);
      m.castShadow = sun && look !== 'glass' && look !== 'ink'; m.receiveShadow = sun;
      m.renderOrder = look === 'glass' ? 3 : look === 'ink' ? 2 : 0;
      into.add(m);
    }
    this.by.clear();
  }
}

// A floor with holes in it: [x0, x1, z0, z1]
export type Hole = [x0: number, x1: number, z0: number, z1: number];
export function slab(k: Kit, long: number, deep: number, thick: number, y: number, z: number, holes: Hole[], top: [Look, string], rest: [Look, string]) {
  plate(k, [[-long / 2, z + deep / 2], [long / 2, z + deep / 2], [long / 2, z - deep / 2], [-long / 2, z - deep / 2]], thick, y, holes, top, rest);
}
// The same for a floor of any shape: its corners, one after the other
export function plate(k: Kit, corners: P2[], thick: number, y: number, holes: (Hole | P2[])[], top: [Look, string], rest: [Look, string]) {
  const s = new THREE.Shape(corners.map(([a, b]) => new THREE.Vector2(a, -b)));
  for (const o of holes) {
    const [x0, x1, z0, z1] = o as Hole, its = typeof o[0] === 'number' ? [[x0, z0], [x0, z1], [x1, z1], [x1, z0]] : (o as P2[]);
    s.holes.push(new THREE.Path(its.map(([a, b]) => new THREE.Vector2(a, -b!))));
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y - thick, 0), flat = g.index ? g.toNonIndexed() : g;
  const [p, n] = [flat.getAttribute('position'), flat.getAttribute('normal')];
  for (const up of [true, false]) {
    const [a, b]: [number[], number[]] = [[], []];
    for (let i = 0; i < p.count; i += 3) if (n.getY(i) > 0.5 === up) for (let j = i; j < i + 3; j++) { a.push(p.getX(j), p.getY(j), p.getZ(j)); b.push(n.getX(j), n.getY(j), n.getZ(j)); }
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(b, 3));
    k.add(o, ...(up ? top : rest));
  }
  g.dispose();
}

// Soft shadows where things meet a floor, darker along its edges: what makes a room look lit
export function contact(into: THREE.Object3D, w: number, d: number, y: number, z: number, shade: Kit['shade'], under = 0, rim = 0.3) {
  const S = 4, [W, H] = [Math.round(w * S), Math.round(d * S)], dark = new Float32Array(W * H).fill(under);
  const soft = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
  const blob = (x: number, zc: number, sw: number, sd: number, a: number, blur: number) => {
    const [cx, cy] = [(x + w / 2) * S, (zc - z + d / 2) * S], [hx, hy, b] = [(sw / 2) * S, (sd / 2) * S, blur * S];
    for (let j = Math.max(0, Math.floor(cy - hy - b)); j < Math.min(H, cy + hy + b); j++) for (let i = Math.max(0, Math.floor(cx - hx - b)); i < Math.min(W, cx + hx + b); i++) {
      const v = a * soft((hx + b - Math.abs(i + 0.5 - cx)) / (2 * b)) * soft((hy + b - Math.abs(j + 0.5 - cy)) / (2 * b));
      dark[j * W + i] = 1 - (1 - dark[j * W + i]!) * (1 - v);
    }
  };
  for (const [x, zc, sw, sd, a] of shade) { blob(x, zc, sw + 0.3, sd + 0.3, 0.34 * a, 0.8); blob(x, zc, sw + 0.1, sd + 0.1, 0.4 * a, 0.3); }
  const data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const edge = Math.min(i, W - 1 - i, j, H - 1 - j) / S, k = (j * W + i) * 4;
    data.set([24, 18, 12, 255 * Math.min(0.85, 1 - (1 - dark[j * W + i]!) * (1 - rim * soft(1 - edge / 1.8)))], k);
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  (m.geometry.getAttribute('uv') as THREE.BufferAttribute).array.forEach((v, i, a) => { if (i % 2) a[i] = 1 - v; }); // the first row lies at -z
  m.position.set(0, y + 0.014, z); m.renderOrder = 1;
  into.add(m);
}
