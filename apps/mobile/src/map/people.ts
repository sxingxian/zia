// The family on the 3D map: a glass beacon for each person with their picture in it, always the same size on the
// screen and never hidden behind a building. They are part of the 3D scene, so they stay put while the map moves.
import * as THREE from 'three/webgpu';
import { float, mix, positionGeometry, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { avatarCell, AVATAR_COLS, AVATAR_ROWS, avatarOf, isPhoto } from '../family/avatars.ts';
import { photo } from '../family/photos';
import { asDrawn } from './drawn.ts';
import { group, type Spot2 } from './labels.ts';
import { drawable, picture } from './picture.ts';

export type Marker = { id: string; x: number; y: number; avatar: string; old: boolean; picked: boolean; sos: boolean }; // x, y: the pack's metres
export type Placed = { ids: string[]; x: number; y: number; half: number }; // people side by side: middle of their pictures, half their width

// beacon.webp from brand/build_avatars.py, in parts of its width and height
const HEIGHT = 78; // points
const WIDTH = HEIGHT * (344 / 432);
const TIP = 0.993;
const FACE = { x: 0.4904, y: 0.405, size: 0.596 };
const APART = 0.72 * WIDTH; // people in the same spot stand side by side

type One = Marker & { mesh: THREE.Mesh; ring: THREE.Mesh; now: { x: number; y: number; size: number; aside: number }; beside: number; at: Spot2; cell: ReturnType<typeof uniform>; grid: ReturnType<typeof uniform>; face: { value: THREE.Texture }; shows: string; own?: THREE.Texture; grey: ReturnType<typeof uniform>; material: THREE.Material };

export async function makePeople(changed: () => void) {
  const [faces, glass] = await Promise.all([
    picture(require('../../assets/map/avatars.webp') as number, THREE.SRGBColorSpace),
    picture(require('../../assets/map/beacon.webp') as number, THREE.SRGBColorSpace),
  ]);
  const root = new THREE.Group();
  // its tip at 0,0, one unit high
  const plane = new THREE.PlaneGeometry(WIDTH / HEIGHT, 1).translate(0, TIP - 0.5, 0);
  const flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const amber = new THREE.MeshBasicNodeMaterial({ color: 0xffb86b, transparent: true, depthTest: false, depthWrite: false, fog: false });
  const out = positionGeometry.xz.length();
  amber.opacityNode = smoothstep(0.62, 0.68, out).mul(smoothstep(0.78, 0.72, out)).add(smoothstep(1, 0.4, out).mul(0.35));
  // someone who needs help: a wide red ring instead
  const red = new THREE.MeshBasicNodeMaterial({ color: 0xff3b3f, transparent: true, depthTest: false, depthWrite: false, fog: false });
  red.opacityNode = smoothstep(0.8, 0.84, out).mul(smoothstep(0.98, 0.94, out)).add(smoothstep(1, 0.96, out).mul(0.28));
  let all: One[] = [];
  let rows: Spot2[][] = [];
  let held: { id: string; x: number; y: number } | null = null; // who is moved by hand, not by the news

  function make(m: Marker): One {
    const cell = uniform(new THREE.Vector2(...avatarCell(avatarOf({ id: m.id, avatar: null })))); // until a photo has come
    const grid = uniform(new THREE.Vector2(AVATAR_COLS, AVATAR_ROWS)); // a photo is a sheet of one
    const grey = uniform(0);
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
    const p = vec2(uv().x, float(1).sub(uv().y)); // from the top left
    const beacon = texture(glass, vec2(p.x.add(grey).div(2), p.y));
    const q = p.sub(vec2(FACE.x, FACE.y)).mul(vec2(1 / FACE.size, HEIGHT / WIDTH / FACE.size)); // -0.5 to 0.5 across the picture
    const face = texture(faces, q.add(0.5).clamp(0.01, 0.99).add(cell).div(grid));
    const inside = smoothstep(0.5, 0.47, q.length());
    const shade = mix(face.rgb, face.rgb.dot(new THREE.Vector3(0.3, 0.6, 0.1) as never), grey.mul(0.8));
    material.colorNode = asDrawn(mix(beacon.rgb, shade, inside));
    material.opacityNode = beacon.a;
    const mesh = new THREE.Mesh(plane, material);
    const ring = new THREE.Mesh(flat, amber);
    mesh.frustumCulled = ring.frustumCulled = false;
    root.add(ring, mesh);
    return { ...m, mesh, ring, cell, grid, face, shows: '', grey, material, now: { x: m.x, y: m.y, size: 1, aside: 0 }, beside: 0, at: { id: m.id, x: 0, y: 0 } };
  }

  // Put someone's picture in their marker. A photo has to come first; until then the marker shows what it showed.
  async function show(o: One) {
    const id = (o.shows = o.avatar);
    if (!isPhoto(id)) return put(o, faces, avatarCell(id));
    const file = await photo(id);
    if (!file) { o.shows = ''; return; } // tried again with the next news of the family
    const own = await drawable(file.bytes, THREE.SRGBColorSpace);
    if (o.shows !== id || !all.includes(o)) return own.dispose();
    put(o, own, [0, 0], [1, 1], own);
    changed();
  }
  function put(o: One, sheet: THREE.Texture, cell: [number, number], grid: [number, number] = [AVATAR_COLS, AVATAR_ROWS], own?: THREE.Texture) {
    o.face.value = sheet;
    (o.cell.value as THREE.Vector2).set(...cell);
    (o.grid.value as THREE.Vector2).set(...grid);
    o.own?.dispose();
    o.own = own;
  }

  return {
    root,
    set(list: Marker[]) {
      const old = new Map(all.map((o) => [o.id, o]));
      all = list.map((m) => {
        const o = Object.assign(old.get(m.id) ?? make(m), m);
        old.delete(m.id);
        // far away at once: nobody flies across the country
        if (Math.hypot(o.now.x - m.x, o.now.y - m.y) > 5_000) Object.assign(o.now, { x: m.x, y: m.y });
        o.grey.value = m.old ? 1 : 0;
        return o;
      });
      for (const o of old.values()) { root.remove(o.mesh, o.ring); o.material.dispose(); o.own?.dispose(); }
      for (const o of all) if (o.shows !== o.avatar) void show(o).catch((e) => console.warn('map: no photo', e));
    },
    // Someone goes exactly there, whatever is told of them, until null
    carry(to: typeof held) {
      const o = held && !to && all.find((x) => x.id === held!.id);
      if (o) Object.assign(o.now, { x: o.x, y: o.y });
      held = to;
    },
    // A step towards where everyone is. True while something still moves.
    step(dt: number) {
      const k = 1 - Math.exp(-dt / 220);
      let moving = false;
      for (const o of all) {
        const by = held?.id === o.id ? held : null;
        if (by) Object.assign(o.now, { x: by.x, y: by.y });
        const to = { x: (by ?? o).x, y: (by ?? o).y, size: o.picked || o.sos ? 1.3 : 1, aside: o.beside };
        const far = Math.hypot(to.x - o.now.x, to.y - o.now.y) > 0.3 || Math.abs(to.size - o.now.size) > 0.004 || Math.abs(to.aside - o.now.aside) > 0.3;
        moving ||= far;
        for (const p of ['x', 'y', 'size', 'aside'] as const) o.now[p] = far ? o.now[p] + (to[p] - o.now[p]) * k : to[p];
      }
      return moving;
    },
    // Stand everyone in the scene for this camera; `height` is the screen's in points
    place(camera: THREE.PerspectiveCamera, origin: { x: number; y: number }, height: number) {
      const width = height * camera.aspect;
      const v = new THREE.Vector3();
      const side = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height; // at distance 1
      const depth = new Map<string, number>();
      camera.updateMatrixWorld();
      for (const o of all) {
        v.set(o.now.x - origin.x, 0, origin.y - o.now.y);
        o.mesh.position.copy(v);
        o.ring.position.copy(v);
        depth.set(o.id, -v.clone().applyMatrix4(camera.matrixWorldInverse).z);
        v.project(camera);
        o.at.x = (v.x * 0.5 + 0.5) * width;
        o.at.y = (0.5 - v.y * 0.5) * height;
      }
      rows = group(all.filter((o) => depth.get(o.id)! > camera.near).map((o) => o.at), 0.6 * WIDTH, rows);
      for (const row of rows) row.forEach((s, i) => { all.find((o) => o.id === s.id)!.beside = (i - (row.length - 1) / 2) * APART; });
      for (const o of all) {
        const d = depth.get(o.id)!;
        const unit = d * onePoint;
        o.mesh.visible = d > camera.near;
        o.ring.visible = o.mesh.visible && (o.picked || o.sos);
        o.ring.material = o.sos ? red : amber;
        o.mesh.quaternion.copy(camera.quaternion);
        o.mesh.scale.setScalar(HEIGHT * o.now.size * unit);
        o.mesh.position.addScaledVector(side, o.now.aside * unit);
        o.ring.position.copy(o.mesh.position);
        o.ring.scale.setScalar((o.sos ? 58 : 46) * unit);
        o.at.x += o.now.aside;
        // nearer ones in front, the chosen one before all
        o.mesh.renderOrder = 1_000 + (o.sos ? 700 : o.picked ? 500 : 0) + o.at.y / 10;
        o.ring.renderOrder = 999;
      }
      return rows.map((row): Placed => {
        const of = row.map((s) => all.find((o) => o.id === s.id)!);
        const size = Math.max(...of.map((o) => o.now.size));
        return {
          ids: row.map((s) => s.id), x: of.reduce((n, o) => n + o.at.x, 0) / of.length, y: of[0]!.at.y - HEIGHT * size * (TIP - FACE.y),
          half: ((row.length - 1) * APART + WIDTH * size) / 2,
        };
      });
    },
    // who is under a finger
    hit(x: number, y: number) {
      let best: { id: string; d: number } | undefined;
      for (const o of all) {
        if (!o.mesh.visible) continue;
        const d = Math.hypot(o.at.x - x, o.at.y - HEIGHT * o.now.size * (TIP - FACE.y) - y);
        if (d < 34 * o.now.size && (!best || d < best.d)) best = { id: o.id, d };
      }
      return best?.id;
    },
    dispose() { for (const o of all) { o.material.dispose(); o.own?.dispose(); } all = []; for (const x of [plane, flat, amber, red, faces, glass]) x.dispose(); },
  };
}
export type People = Awaited<ReturnType<typeof makePeople>>;
