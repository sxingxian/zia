// The model of a station on the screen: it turns, comes closer, and shows one level by itself
import { PixelRatio } from 'react-native';
import type { RNCanvasContext } from 'react-native-webgpu';
import * as THREE from 'three/webgpu';
import { closeRenderer, direct, openRenderer } from '../map/chip';
import { picture } from '../map/picture';
import { Berth, type Due } from './arrive';
import type { Level, Side } from './levels';
import { build } from './model';

const LIFT = 70, MOVE = 900; // metres a level moves out of the way, and ms
const IDLE = 33; // ms between pictures while nobody touches it
const NEAR = 170; // a hall longer than this starts around its gates
const FOV = 26, LOW = 1.52, HIGH = 0.3; // how far down and up one may look, from straight above
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type Stage = Awaited<ReturnType<typeof startStage>>;
export async function startStage(screen: RNCanvasContext, o: { name: string; levels: Level[]; ground: string; dark: boolean; still: boolean; due: (s: Side) => Due; onTap: (level: number) => void; onDrawn: () => void }) {
  const canvas = screen.canvas as unknown as HTMLCanvasElement;
  const [renderer, sheet] = await Promise.all([openRenderer(screen), picture(require('../../assets/map/sign-letters.webp'), THREE.NoColorSpace)]);
  renderer.setPixelRatio(Math.min(PixelRatio.get(), 2));
  renderer.contextNode = direct(); renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, 5, 900), model = await build(o.name, o.levels, sheet);
  const sun = new THREE.DirectionalLight(o.dark ? '#c6d2ff' : '#fff2dc', o.dark ? 1.5 : 2.6), sky = new THREE.HemisphereLight('#ffffff', '#cbbba6', o.dark ? 1.5 : 2.1);
  sun.position.set(-34, 60, 42).multiplyScalar(model.long / 60 > 1 ? 2 : 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  const reach = model.half + 22, side = model.long / 2 + 22;
  Object.assign(sun.shadow.camera, { left: -side, right: side, top: side - 52 + reach, bottom: 52 - side - reach, near: 5, far: 180 + side });
  sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
  scene.add(model.root, sun, sun.target, sky);
  renderer.setClearColor(new THREE.Color().setStyle(o.ground, THREE.LinearSRGBColorSpace), 1); // as it is: this is no part of the lit scene

  const berths = new Map(model.floors.flatMap((f) => f.trains.map((t) => [t.side, new Berth()] as const)));
  let size = { width: 1, height: 1 }, room = { top: 0, bottom: 0, right: 0 }; // what lies over the picture
  let on = -1, turn = model.long > 60 ? 1.15 : 0.9, tip = 1.2, zoom = 1, spin = o.still ? 0 : 0.00006, fast = 0; // radians a ms
  let aim = { y: 0, far: 300 }, aside = { x: 0, z: 0 }, from: { t: number; up: number[]; y: number; far: number; tip: number } | null = null;
  let last = 0, drawn = 0, busy = 0, gone = false, shown = false;

  const wide = Math.hypot(model.long, model.half * 2);
  const spot = () => { const f = model.floors[on], v = f?.view ?? model.view; if (f?.level.drawn && Math.max(v.w, v.d) > NEAR) { const g = f.level.drawn.floors[on]!.parts.flatMap((p) => p.rail ?? []).filter((r) => r[0]), at = (n: number, or: number) => (g.length ? g.reduce((m, r) => m + r[n]! + r[n + 2]!, 0) / g.length / 20 : or); return { x: at(1, v.x), z: at(2, v.z), w: Math.min(v.w, NEAR), d: Math.min(v.d, NEAR / 2) }; } return f?.level.plan && v.w > NEAR ? { x: f.level.plan.mid, z: 0, w: NEAR, d: Math.min(v.d, NEAR / 2) } : v; }, home = () => ({ x: spot().x, z: spot().z });
  const goal = () => (on < 0 ? (model.top + model.foot) / 2 : model.floors[on]!.y + 1.5);
  function fit() { // so that it fills the free part of the screen
    const free = Math.max(160, size.height - room.top - room.bottom), v = Math.tan((FOV / 2) * (Math.PI / 180)), f = model.floors[on];
    const tall = f ? f.half * 1.3 + 12 : model.top - model.foot + model.half + 12, across = f ? model.long + 2 : wide + 4;
    if (model.long > 60) { // a whole station is long: as it lies now, seen from here
      const { w, d } = spot(), [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))], flat = Math.cos(on < 0 ? 1.18 : 0.95);
      return Math.max((((w * sin + d * cos) * flat + (f ? 6 : model.top - model.foot)) * size.height) / free / 2 / v, (w * cos + d * sin) / 2 / ((v * (size.width - room.right)) / size.height)) + w * 0.18 * sin;
    }
    return Math.max((tall * size.height) / free / 2 / v, across / 2 / ((v * (size.width - room.right)) / size.height) + (f ? f.half : 0)); // its front is nearer than its middle
  }
  function look() {
    const far = aim.far * zoom;
    camera.position.setFromSphericalCoords(far, tip, turn).add(new THREE.Vector3(aside.x, aim.y, aside.z));
    camera.lookAt(aside.x, aim.y, aside.z);
    camera.near = Math.max(1, far - model.long * 1.5); camera.far = far + 260 + model.long;
    camera.aspect = size.width / size.height;
    camera.setViewOffset(size.width, size.height, room.right / 2, (room.bottom - room.top) / 2, size.width, size.height);
  }
  function frame(t: number) {
    if (gone || (!from && t - busy > 250 && t - drawn < IDLE)) return;
    const dt = Math.min(60, t - last); last = drawn = t;
    turn += (spin + fast) * dt; fast *= Math.exp(-dt / 260);
    if (Math.abs(fast) > 0.00002) busy = t;
    if (from) { // lift off what is above, and come closer
      const p = o.still ? 1 : 1 - (1 - Math.min(1, (t - from.t) / MOVE)) ** 4, to = fit();
      model.floors.forEach((f, i) => { const up = on < 0 || i === on ? 0 : i < on ? LIFT : -LIFT, at = from!.up[i]! + (up - from!.up[i]!) * p; f.root.position.y = f.y + at; f.root.visible = Math.abs(at) < LIFT * 0.82; });
      aim = { y: from.y + (goal() - from.y) * p, far: from.far + (to - from.far) * p };
      tip = from.tip + ((on < 0 ? 1.18 : 0.95) - from.tip) * p;
      if (t - from.t >= MOVE || o.still) from = null;
    } else if (model.long > 60) aim = { ...aim, far: aim.far + (fit() - aim.far) * (o.still ? 1 : 1 - Math.exp(-dt / 400)) }; // a long one stays whole as it turns
    look();
    const now = Date.now();
    model.step(o.still ? 0 : t / 1000, (s) => { const x = berths.get(s)!.at(now, o.due(s)); return x !== null && o.still ? 0 : x; });
    model.seen(camera.position, on);
    renderer.render(scene, camera);
    screen.present?.();
    if (!shown) { shown = true; o.onDrawn(); }
  }
  function go(level: number) {
    on = level; zoom = 1; aside = home(); busy = performance.now();
    from = { t: performance.now(), up: model.floors.map((f) => f.root.position.y - f.y), y: aim.y, far: aim.far, tip };
  }
  const touch = () => { busy = performance.now(); spin = 0; };

  return {
    go,
    resize(to: typeof size, over: typeof room) {
      if (!to.width || !to.height) return;
      const first = size.width === 1;
      size = to; room = over;
      renderer.setSize(to.width, to.height, false);
      if (first && model.long > 60) { let least = Infinity, best = turn; for (const x of [0.75, 0.95, 1.15, 1.35]) { turn = x; const far = fit(); if (far < least) [least, best] = [far, x]; } turn = best; } // the side from which a long one fits best
      if (first) { aim = { y: goal(), far: fit() * (o.still ? 1 : 1.25) }; void renderer.setAnimationLoop(frame); }
      go(on);
    },
    tap(x: number, y: number) {
      const ray = new THREE.Raycaster(), box = new THREE.Box3(), at = new THREE.Vector3();
      camera.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2((x / size.width) * 2 - 1, 1 - (y / size.height) * 2), camera);
      let best = { d: Infinity, i: -1 };
      model.floors.forEach((f, i) => {
        if (!f.root.visible) return;
        box.min.set(-model.long / 2, f.root.position.y - 1.6, -f.half); box.max.set(model.long / 2, f.root.position.y + (i ? 3.4 : 5), f.half);
        if (ray.ray.intersectBox(box, at)) { const d = at.distanceTo(ray.ray.origin); if (d < best.d) best = { d, i }; }
      });
      if (best.i >= 0) o.onTap(best.i);
    },
    // for gestures.ts, as on the map
    look(dx: number, dy: number) { touch(); fast = 0; turn -= dx * 0.006; if (from) from.tip = clamp(from.tip - dy * 0.005, HIGH, LOW); else tip = clamp(tip - dy * 0.005, HIGH, LOW); },
    swing(vx: number) { touch(); if (!o.still) fast = clamp(-vx * 0.006, -0.012, 0.012); },
    pinch(by: number) { touch(); zoom = clamp(zoom / by, model.long > 60 ? 0.12 : 0.35, 1.5); },
    pan(dx: number, dy: number) { // the floor stays under the fingers
      touch();
      const k = (2 * aim.far * zoom * Math.tan((FOV / 2) * (Math.PI / 180))) / size.height, [cos, sin] = [Math.cos(turn), Math.sin(turn)], deep = dy / Math.max(0.35, Math.cos(tip)), most = model.long / 2;
      aside = { x: clamp(aside.x - (dx * cos + deep * sin) * k, -most, most), z: clamp(aside.z + (dx * sin - deep * cos) * k, -most, most) };
    },
    fling() {},
    dispose() { gone = true; void renderer.setAnimationLoop(null); model.dispose(); sheet.dispose(); closeRenderer(renderer); },
  };
}
