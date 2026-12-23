import { PixelRatio } from 'react-native';
import type { RNCanvasContext } from 'react-native-webgpu';
import * as THREE from 'three/webgpu';
import { makeMaterials } from './materials';
import { loadCity } from './tiles';

export type View3D = { x: number; z: number; distance: number; turn: number; tilt: number };
export type Reading = { fps: number; slowest: number; draws: number };
export type Result = { fps: number; slow: number; frames: number; seconds: number };

const START: View3D = { x: 0, z: 0, distance: 620, turn: 0.6, tilt: 0.95 };
const LIMIT = 900; // metres from the middle; the trial has no map beyond that
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const average = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

// The same path every time, so two phones or two builds can be compared.
const tour = (s: number): View3D => ({
  x: Math.sin(s * 0.31) * 250,
  z: Math.sin(s * 0.23) * 250,
  distance: 700 - Math.cos(s * 0.42) * 520,
  turn: s * 0.42,
  tilt: 0.85 + Math.sin(s * 0.37) * 0.3,
});

export async function startMap(context: RNCanvasContext, onReading: (r: Reading) => void) {
  const canvas = context.canvas as unknown as HTMLCanvasElement;
  const renderer = new THREE.WebGPURenderer({ canvas, context, antialias: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(PixelRatio.get(), 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const sky = new THREE.Color(0xc9dde6);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 900, 2600);
  scene.add(new THREE.HemisphereLight(0xe4f0ff, 0x8a8273, 1.6));
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -520, right: 520, top: 520, bottom: -520, near: 10, far: 1800 });
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.6;
  sun.shadow.autoUpdate = false; // the city stands still: redraw shadows only after a real move
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(45, canvas.clientWidth / canvas.clientHeight, 5, 4000);
  const goal = { ...START };
  const now = { ...START };
  const material = makeMaterials();
  // packs leave out tiles that are only open sea, so the sea lies under everything
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000).rotateX(-Math.PI / 2), material('water'));
  sea.position.y = -0.6;
  scene.add(sea);
  let city: THREE.Group | null = null;
  let run: { started: number; seconds: number; frames: number[]; done: (r: Result) => void } | null = null;
  let recent: number[] = [];
  let last = 0;
  let reported = 0;
  let stopped = false;

  function place(dt: number) {
    const k = run ? 1 : 1 - Math.exp(-dt / 70); // ease to where the fingers point
    for (const key of Object.keys(now) as (keyof View3D)[]) now[key] += (goal[key] - now[key]) * k;
    const up = Math.cos(now.tilt) * now.distance;
    const out = Math.sin(now.tilt) * now.distance;
    camera.position.set(now.x + Math.sin(now.turn) * out, up + 2, now.z + Math.cos(now.turn) * out);
    camera.lookAt(now.x, 0, now.z);
    const near = clamp(now.distance / 40, 1, 20);
    if (near !== camera.near) { camera.near = near; camera.updateProjectionMatrix(); }
    if (Math.hypot(sun.target.position.x - now.x, sun.target.position.z - now.z) > 60) aimSun();
  }

  function aimSun() {
    sun.target.position.set(now.x, 0, now.z);
    sun.position.set(now.x - 520, 760, now.z + 380);
    sun.shadow.needsUpdate = true;
  }

  function frame(time: number) {
    if (stopped) return;
    const dt = last ? time - last : 16;
    last = time;
    if (run) {
      const s = (time - run.started) / 1000;
      Object.assign(goal, tour(s));
      run.frames.push(dt);
      if (s >= run.seconds) finish();
    }
    place(dt);
    renderer.render(scene, camera);
    context.present?.();
    recent.push(dt);
    if (time - reported > 500) {
      onReading({ fps: 1000 / average(recent), slowest: Math.max(...recent), draws: renderer.info.render.drawCalls });
      recent = [];
      reported = time;
    }
  }

  function finish() {
    const { frames, done, seconds } = run!;
    run = null;
    now.turn %= Math.PI * 2;
    Object.assign(goal, START);
    const kept = frames.slice(1).sort((a, b) => b - a);
    done({ fps: 1000 / average(kept), slow: kept[Math.floor(kept.length / 100)] ?? 0, frames: kept.length, seconds });
  }

  aimSun();
  renderer.setAnimationLoop(frame);

  return {
    async show(asset: number) {
      const next = await loadCity(asset, material);
      if (stopped) return null;
      if (city) {
        scene.remove(city);
        city.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      }
      scene.add((city = next.city));
      Object.assign(goal, START);
      sun.shadow.needsUpdate = true;
      return next;
    },
    shadows(on: boolean) {
      sun.castShadow = on;
      sun.shadow.needsUpdate = true;
    },
    // dx, dy in points; the ground follows the finger
    pan(dx: number, dy: number) {
      const m = (now.distance * 0.83) / canvas.clientHeight;
      const [s, c] = [Math.sin(now.turn), Math.cos(now.turn)];
      goal.x = clamp(goal.x - (dx * c + dy * s) * m, -LIMIT, LIMIT);
      goal.z = clamp(goal.z - (dy * c - dx * s) * m, -LIMIT, LIMIT);
    },
    zoom(scale: number) { goal.distance = clamp(goal.distance / scale, 90, 1500); },
    twist(angle: number) { goal.turn += angle; },
    test(seconds: number) {
      return new Promise<Result>((done) => { run = { started: last || performance.now(), seconds, frames: [], done }; });
    },
    stop() {
      stopped = true;
      renderer.setAnimationLoop(null);
      renderer.dispose();
    },
  };
}
export type MapScene = Awaited<ReturnType<typeof startMap>>;
