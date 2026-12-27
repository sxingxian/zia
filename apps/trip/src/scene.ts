// The 3D map behind the card: streams the overview and the city level around the traveller, and follows along.
// Positions are the map's metres (x east, y north); the scene is kept near zero for the graphics chip's small numbers.
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { TripMap } from '@zia/shared';
import { lean } from '../../mobile/src/map/levels.ts';
import { litPart, moonAt, sunAt, toward } from '../../mobile/src/map/sky.ts';
import { readUnpacked } from '../../mobile/src/map/tile.ts';
import { project } from '../../mobile/src/maps/pack.ts';
import { Cover, light, material } from './surfaces.ts';
import type { Ask, Got } from './tiles.worker.ts';

type Lod = 'island' | 'area';
type Spot = { lon: number; lat: number };
type Tile = { group: THREE.Group; lod: Lod; i: number; j: number; used: number };
export type Pin = { el: HTMLElement; at: Spot };

const NEAREST = 260, FURTHEST = 30_000;
const KEEP = 60; // tiles
const REBASE = 4_000;
const SHADOW = 1_100; // metres around the middle
const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), Infinity);
const reach = (lod: Lod, d: number) => (lod === 'area' ? (d > 9_000 ? 0 : Math.min(5_000, 1_500 + d * 0.9)) : Math.min(50_000, 9_000 + d));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const TURN = 0.006, TIP = 0.004; // radians a point, as in the app

export function makeScene(canvas: HTMLCanvasElement, map: TripMap, token: string, base: string, hooks: { onFirst(): void; onTouch(): void }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  let dots = Math.min(devicePixelRatio, 2);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // the city stands still
  const scene = new THREE.Scene();
  const sky = new THREE.Color();
  scene.fog = new THREE.Fog(sky, 1, 2);
  const [air, sun] = [new THREE.HemisphereLight(), new THREE.DirectionalLight()];
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.8;
  Object.assign(sun.shadow.camera, { left: -SHADOW, right: SHADOW, top: SHADOW, bottom: -SHADOW, near: 10, far: SHADOW * 4 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material('water'));
  sea.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3));
  // the sky: a big ball, light at the horizon
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: light,
    vertexShader: 'varying float up; void main() { up = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying float up; uniform vec3 skyLow; uniform vec3 skyTop; void main() { gl_FragColor = vec4(mix(skyLow, skyTop, smoothstep(0., .35, up)), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  }));
  dome.renderOrder = -1; dome.frustumCulled = false;
  scene.add(air, sun, sun.target, sea, dome);
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 1000);

  const goal = { x: 0, y: 0, distance: 900, turn: 0.6, tip: 0 };
  const now = { ...goal };
  let origin = { x: 0, y: 0 };
  let started = false, dirty = true, raf = 0, last = 0, lift = 0, first = false;
  let shadowAt = { x: Infinity, y: 0 };
  let pins: (Pin & { x: number; y: number; now: { x: number; y: number } })[] = [];
  const tiles = new Map<string, Tile | null>(); // null: nothing there
  const asked = new Map<number, { key: string; lod: Lod; i: number; j: number }>();
  const again = new Map<string, number>(); // what failed, and when to ask next
  let count = 0;
  const cover = new Cover(map.tile.area);
  const spot = (p: Spot) => { const [x, y] = project(map.origin, p.lon, p.lat); return { x, y }; };

  // --- tiles ---

  const worker = new Worker(new URL('./tiles.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: g }: MessageEvent<Got>) => {
    const a = asked.get(g.id)!;
    asked.delete(g.id);
    if (g.failed) again.set(a.key, performance.now() + 5_000);
    else tiles.set(a.key, g.data ? build(a.lod, a.i, a.j, g.data, g.materials!) : null);
    if (tiles.get(a.key)) shadowAt.x = Infinity;
    dirty = true;
    plan();
  };

  function build(lod: Lod, i: number, j: number, data: Uint8Array, names: string[]): Tile {
    const { scale, meshes } = readUnpacked(data);
    const group = new THREE.Group();
    meshes.forEach((m, n) => {
      if (!m.indices.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 4, true));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 4, true));
      g.setAttribute('color', new THREE.BufferAttribute(m.colors, 4, true));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.boundingSphere = EVERYWHERE;
      const mesh = new THREE.Mesh(g, material(names[n]!, lod === 'island' ? cover : undefined));
      mesh.scale.setScalar(scale);
      mesh.castShadow = lod === 'area' && /^(wall|roof|plant)/.test(names[n]!);
      mesh.receiveShadow = lod === 'area';
      group.add(mesh);
    });
    group.visible = false;
    scene.add(group);
    const t = { group, lod, i, j, used: last };
    stand(t);
    return t;
  }
  const side = (t: { lod: Lod }) => map.tile[t.lod];
  const stand = (t: Tile) => t.group.position.set((t.i + 0.5) * side(t) - origin.x, 0, origin.y - (t.j + 0.5) * side(t));

  function plan() {
    const want: { key: string; lod: Lod; i: number; j: number; away: number }[] = [];
    for (const lod of ['island', 'area'] as const) {
      const [r, t] = [reach(lod, goal.distance), map.tile[lod]];
      if (!r) continue;
      for (let i = Math.floor((goal.x - r) / t); i * t <= goal.x + r; i++) for (let j = Math.floor((goal.y - r) / t); j * t <= goal.y + r; j++) {
        const away = Math.hypot(Math.max(i * t - goal.x, 0, goal.x - (i + 1) * t), Math.max(j * t - goal.y, 0, goal.y - (j + 1) * t));
        if (away <= r) want.push({ key: `${lod}/${i}/${j}`, lod, i, j, away });
      }
    }
    want.sort((a, b) => a.away - b.away || (a.lod === 'island' ? -1 : 1));
    const keys = new Set(want.map((w) => w.key));
    for (const [k, t] of tiles) if (t) { if (keys.has(k)) t.used = last; t.group.visible = keys.has(k); }
    cover.set([...tiles.values()].filter((t): t is Tile => !!t && t.lod === 'area' && t.group.visible).map((t) => [t.i, t.j]));
    const held = [...tiles].filter(([k, t]) => t && !keys.has(k)).sort((a, b) => a[1]!.used - b[1]!.used);
    for (const [k, t] of held.slice(0, Math.max(0, tiles.size - KEEP))) {
      scene.remove(t!.group);
      for (const o of t!.group.children) (o as THREE.Mesh).geometry.dispose();
      tiles.delete(k);
    }
    const busy = new Set([...asked.values()].map((a) => a.key));
    for (const w of want) {
      if (asked.size >= 4) break;
      if (tiles.has(w.key) || busy.has(w.key) || (again.get(w.key) ?? 0) > performance.now()) continue;
      const t = map.tile[w.lod], id = count++;
      asked.set(id, w);
      worker.postMessage({ id, url: `${base}/${map.country}/${map.version}/${w.lod}/${w.i}/${w.j}`, token, cx: (w.i + 0.5) * t, cz: -(w.j + 0.5) * t } satisfies Ask);
    }
    if (!first && want.length && want.every((w) => tiles.has(w.key) || w.away > 900)) { first = true; hooks.onFirst(); }
  }

  // --- light: as it is right now at this place ---

  const toSun = new THREE.Vector3();
  function shine(p: Spot, time = Date.now()) {
    const mix = (day: number, evening: number, dark: number) => new THREE.Color(dark).lerp(new THREE.Color(day), d).lerp(new THREE.Color(evening), dusk);
    const [s, m] = [toward(p, sunAt(time)), toward(p, moonAt(time))];
    const d = THREE.MathUtils.smoothstep(s[1], -0.1, 0.2);
    const dusk = 0.55 * (1 - THREE.MathUtils.smoothstep(Math.abs(s[1] - 0.03), 0.04, 0.26));
    const byMoon = s[1] < -0.08;
    const moon = m[1] > 0.05 ? litPart(sunAt(time), moonAt(time)) : 0;
    const from = !byMoon ? s : moon ? m : [-0.4, 0.8, 0.4];
    toSun.set(from[0]!, 0, -from[2]!).setLength(Math.min(Math.hypot(from[0]!, from[2]!), 0.87));
    toSun.y = Math.max(0.5, from[1]!);
    toSun.normalize();
    sky.copy(mix(0xc9dde6, 0xe0a583, 0x1b2a47));
    (scene.fog as THREE.Fog).color.copy(sky);
    air.color.copy(mix(0xe4f0ff, 0xffd9c0, 0x6684b4));
    air.groundColor.copy(mix(0x8a8273, 0x6b5a5c, 0x3a3440));
    air.intensity = 1.17;
    sun.intensity = 1.3 * (byMoon ? 0.15 + 0.35 * moon : 0.3 + 2.1 * d);
    sun.color.copy(mix(0xfff0d8, 0xffa565, 0xa9b8e0));
    light.night.value = 1 - d;
    light.skyLow.value.copy(sky);
    light.skyTop.value.copy(mix(0x4f86c0, 0x7d7f9f, 0x091124));
    shadowAt.x = Infinity;
    dirty = true;
  }

  // --- the way: a white edge and the colour on it, as in the app ---

  let way: { x: number; y: number }[] = [];
  const bands = [[9, 0xffffff], [5.5, 0x0e8f79]].map(([wide, color], n) => {
    const l = new Line2(new LineGeometry(), new LineMaterial({ color, linewidth: wide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    l.renderOrder = 10 + n; l.frustumCulled = false; l.visible = false;
    scene.add(l);
    return l;
  });
  function draw() {
    for (const b of bands) {
      b.visible = way.length > 1;
      if (!b.visible) continue;
      b.geometry.dispose();
      b.geometry = new LineGeometry().setPositions(way.flatMap((p) => [p.x - origin.x, 2, origin.y - p.y]));
    }
  }

  let wide = false; // the whole way is in view
  function frameAll() {
    const all = [spot(here), ...way];
    const [xs, ys] = [all.map((q) => q.x), all.map((q) => q.y)];
    const [w, e, n, u] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const free = Math.max(0.3, 1 - (2 * lift + 120) / canvas.clientHeight); // the part of the screen that no card covers
    goal.turn = Math.round(goal.turn / (2 * Math.PI)) * 2 * Math.PI; // north is up
    Object.assign(goal, { x: (w + e) / 2, y: (n + u) / 2, distance: clamp(Math.max((u - n) / free, (e - w) / camera.aspect) * 1.45, 900, FURTHEST) });
  }

  function rebase() {
    origin = { x: Math.round(now.x), y: Math.round(now.y) };
    for (const t of tiles.values()) if (t) stand(t);
    cover.move(origin.x, origin.y);
    shadowAt.x = Infinity;
    draw();
  }

  // --- drawing, only when something changed ---

  const v = new THREE.Vector3();
  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(100, t - last);
    last = t;
    const k = still ? 1 : 1 - Math.exp(-dt / 260);
    let moving = false;
    for (const p of ['x', 'y', 'distance', 'turn', 'tip'] as const) {
      const far = Math.abs(goal[p] - now[p]) > (p === 'turn' || p === 'tip' ? 0.001 : now.distance / 4_000);
      moving ||= far;
      now[p] = far ? now[p] + (goal[p] - now[p]) * k : goal[p];
    }
    for (const p of pins) for (const a of ['x', 'y'] as const) {
      const far = Math.abs(p[a] - p.now[a]) > 0.3;
      moving ||= far;
      p.now[a] = far && Math.abs(p[a] - p.now[a]) < 3_000 ? p.now[a] + (p[a] - p.now[a]) * (still ? 1 : 1 - Math.exp(-dt / 900)) : p[a];
    }
    if (!moving && !dirty) return;
    dirty = false;
    render();
  }

  function render() {
    if (Math.hypot(now.x - origin.x, now.y - origin.y) > REBASE) rebase();
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    const [x, z, d] = [now.x - origin.x, origin.y - now.y, now.distance];
    const down = lean(d, now.tip);
    camera.position.set(x + Math.sin(now.turn) * Math.sin(down) * d, Math.cos(down) * d + 2, z + Math.cos(now.turn) * Math.sin(down) * d);
    camera.lookAt(x, 0, z);
    const far = d + reach('island', d);
    camera.near = d / 40; camera.far = far * 1.2;
    camera.setViewOffset(w, h, 0, lift, w, h);
    Object.assign(scene.fog!, { near: d * 1.3 + 1_000, far });
    sea.position.set(x, -Math.max(0.6, d / 400), z);
    sea.scale.setScalar(far * 2.4);
    dome.position.copy(camera.position);
    dome.scale.setScalar(far);
    if (d < 6_000 && Math.hypot(shadowAt.x - now.x, shadowAt.y - now.y) > SHADOW / 4) {
      shadowAt = { x: now.x, y: now.y };
      sun.target.position.set(x, 0, z);
      sun.position.copy(toSun).multiplyScalar(SHADOW * 2).add(sun.target.position);
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.render(scene, camera);
    for (const p of pins) {
      v.set(p.now.x - origin.x, 0, origin.y - p.now.y).project(camera);
      p.el.hidden = v.z > 1;
      p.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((0.5 - v.y * 0.5) * h).toFixed(1)}px, 0)`;
    }
  }

  function size() {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    dots = Math.min(devicePixelRatio, 2);
    renderer.setPixelRatio(dots);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    dirty = true;
  }

  // --- fingers: around the traveller, never away from them ---

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const at = new Map<number, PointerEvent>();
  const zoom = (by: number) => { goal.distance = clamp(goal.distance * by, NEAREST, FURTHEST); hooks.onTouch(); plan(); dirty = true; };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); at.set(e.pointerId, e); });
  canvas.addEventListener('pointermove', (e) => {
    const was = at.get(e.pointerId);
    if (!was) return;
    if (at.size === 1) { goal.turn -= (e.clientX - was.clientX) * TURN; goal.tip = clamp(goal.tip + (e.clientY - was.clientY) * -TIP, -0.9, 0.5); } else {
      const other = [...at.values()].find((p) => p.pointerId !== e.pointerId)!;
      const gap = (p: PointerEvent) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY) || 1;
      zoom(gap(was) / gap(e));
    }
    at.set(e.pointerId, e);
    dirty = true;
  });
  for (const e of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(e, (p) => at.delete(p.pointerId));
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0022)); }, { passive: false });
  const sized = new ResizeObserver(size);
  sized.observe(canvas);
  const minute = setInterval(() => { if (started) { shine(here); plan(); } }, 60_000);
  let here: Spot = { lon: map.origin[0], lat: map.origin[1] };

  return {
    // where they are, what lies ahead and what stands on the map
    show(p: Spot, line: Spot[], marks: Pin[], clear: number) {
      here = p;
      lift = clear / 2;
      const s = spot(p);
      way = line.map(spot);
      const old = new Map(pins.map((o) => [o.el, o.now]));
      pins = marks.map((m) => { const q = spot(m.at); return { ...m, ...q, now: old.get(m.el) ?? { ...q } }; });
      if (!wide) Object.assign(goal, s); else frameAll();
      if (!started) {
        started = true;
        const next = way.find((q) => Math.hypot(q.x - s.x, q.y - s.y) > 200) ?? way.at(-1); // the way leads up the screen
        if (next && Math.hypot(next.x - s.x, next.y - s.y) > 5) goal.turn = Math.atan2(-(next.x - s.x), next.y - s.y) + 0.3;
        Object.assign(now, goal, still ? {} : { distance: goal.distance * 1.8 });
        rebase(); shine(p); size();
        raf = requestAnimationFrame(frame);
      } else draw();
      plan();
      dirty = true;
    },
    // from close by, or so that the whole way is in view
    whole(on: boolean) {
      wide = on;
      if (on) { goal.tip = -0.9; frameAll(); } else Object.assign(goal, spot(here), { distance: 900, tip: 0 });
      plan();
      dirty = true;
    },
    stop() { cancelAnimationFrame(raf); clearInterval(minute); sized.disconnect(); worker.terminate(); renderer.dispose(); },
    shine, render, // for tests
  };
}
export type Scene = ReturnType<typeof makeScene>;
