// Bus stops, buses and the end of a way on the 3D map: small flat signs, always the same size on the screen, under the family.
import * as THREE from 'three/webgpu';
import { float, texture, uniform, uv, vec2 } from 'three/tsl';
import { asDrawn } from './drawn.ts';
import type { Placed } from './people.ts';
import { picture } from './picture.ts';

export type Sign = { id: string; x: number; y: number; kind: 'halt' | 'station' | 'stop' | 'open' | 'bus' | 'place'; says?: { title: string; note: string } }; // x, y: the pack's metres; halt: a bus stop while the buses are not looked at; says: written beside it

const KINDS = ['halt', 'station', 'stop', 'open', 'bus', 'place'] as const; // the later, the higher they lie
const SHEET = ['stop', 'open', 'bus', 'place', 'station']; // signs.webp from brand/build_bus_signs.py, left to right
const SIZE = { halt: 22, station: 30, stop: 28, open: 40, bus: 38, place: 42 }; // points
type One = Sign & { mesh: THREE.Mesh; now: { x: number; y: number }; at: { x: number; y: number } };

export async function makeSigns() {
  const sheet = await picture(require('../../assets/map/signs.webp') as number, THREE.SRGBColorSpace);
  const root = new THREE.Group();
  const plane = new THREE.PlaneGeometry(1, 1);
  const materials = SHEET.map((_, i) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
    const t = texture(sheet, vec2(uv().x.clamp(0.01, 0.99).add(uniform(i)).div(SHEET.length), float(1).sub(uv().y)));
    m.colorNode = asDrawn(t.rgb);
    m.opacityNode = t.a;
    return m;
  });
  let all: One[] = [];

  return {
    root,
    set(list: Sign[]) {
      const old = new Map(all.map((o) => [o.id, o]));
      all = list.map((s) => {
        let o = old.get(s.id);
        old.delete(s.id);
        if (!o) {
          const mesh = new THREE.Mesh(plane);
          mesh.frustumCulled = false;
          root.add(mesh);
          o = { ...s, mesh, now: { x: s.x, y: s.y }, at: { x: 0, y: 0 } };
        }
        Object.assign(o, { says: undefined }, s);
        if (Math.hypot(o.now.x - s.x, o.now.y - s.y) > 2_000) Object.assign(o.now, { x: s.x, y: s.y });
        o.mesh.material = materials[SHEET.indexOf(s.kind === 'halt' ? 'stop' : s.kind)]!;
        return o;
      });
      for (const o of old.values()) root.remove(o.mesh);
    },
    // Buses glide to where they are now. True while one still moves.
    step(dt: number) {
      const k = 1 - Math.exp(-dt / 600);
      let moving = false;
      for (const o of all) {
        const far = Math.hypot(o.x - o.now.x, o.y - o.now.y) > 0.5;
        moving ||= far;
        o.now.x = far ? o.now.x + (o.x - o.now.x) * k : o.x;
        o.now.y = far ? o.now.y + (o.y - o.now.y) * k : o.y;
      }
      return moving;
    },
    // Returns where the buses and stations are on the screen, for their numbers and names
    place(camera: THREE.PerspectiveCamera, origin: { x: number; y: number }, height: number): Placed[] {
      const v = new THREE.Vector3();
      const onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height; // at distance 1
      camera.updateMatrixWorld();
      return all.flatMap((o) => {
        v.set(o.now.x - origin.x, 0, origin.y - o.now.y);
        o.mesh.position.copy(v);
        const d = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
        o.mesh.visible = d > camera.near;
        o.mesh.quaternion.copy(camera.quaternion);
        o.mesh.scale.setScalar(SIZE[o.kind] * d * onePoint);
        v.project(camera);
        o.at = { x: (v.x * 0.5 + 0.5) * height * camera.aspect, y: (0.5 - v.y * 0.5) * height };
        o.mesh.renderOrder = 900 + KINDS.indexOf(o.kind); // below the family's
        return (o.says || o.kind === 'station') && o.mesh.visible ? [{ ids: [o.id], ...o.at, half: SIZE[o.kind] / 2 }] : [];
      });
    },
    // the stop, station or bus under a finger
    hit(x: number, y: number) {
      let best: { id: string; d: number } | undefined;
      for (const o of all) {
        const d = Math.hypot(o.at.x - x, o.at.y - y);
        if (o.mesh.visible && d < 26 && (!best || d < best.d)) best = { id: o.id, d };
      }
      return best?.id;
    },
    dispose() { plane.dispose(); sheet.dispose(); for (const m of materials) m.dispose(); },
  };
}
export type Signs = Awaited<ReturnType<typeof makeSigns>>;
