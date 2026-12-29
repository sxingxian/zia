// The buses on their way to the open stop, on the 3D map (coach.ts). From afar they are drawn larger than they are, or nobody would see them.
import * as THREE from 'three/webgpu';
import { smoothstep, uv } from 'three/tsl';
import { Fleet } from '../bus/drive.ts';
import { coach, lacquer, LONG } from './coach.ts';
import type { Placed } from './people.ts';
import type { Sign } from './signs.ts';

const LEAST = 46; // points long on the screen
const HIGH = 1.6; // metres: the middle of it, which its number stands beside
export type BusSign = Sign & { kind: 'bus' };

export function makeBuses() {
  const root = new THREE.Group();
  const paint = lacquer();
  const plane = new THREE.PlaneGeometry(LONG * 1.5, 6.4).rotateX(-Math.PI / 2);
  const dim = new THREE.MeshBasicNodeMaterial({ color: 0x05080c, transparent: true, depthTest: false, depthWrite: false, fog: false });
  const out = uv().sub(0.5).mul(2).abs();
  dim.opacityNode = smoothstep(1, 0.45, out.x).mul(smoothstep(1, 0.25, out.y)).mul(0.5);
  const shapes = new Map<string, THREE.BufferGeometry>();
  const shape = (deck: 1 | 2, colour: number) => { const k = `${deck} ${colour}`; let g = shapes.get(k); if (!g) shapes.set(k, (g = coach(deck, colour))); return g; };
  const fleet = new Fleet<BusSign>();
  const mesh = new Map<string, { bus: THREE.Mesh; under: THREE.Mesh; x: number; y: number }>();

  return {
    root, fleet,
    set(list: BusSign[], now: number) {
      fleet.set(list, now);
      for (const [id, m] of mesh) if (!list.some((s) => s.id === id)) { root.remove(m.bus, m.under); mesh.delete(id); }
      for (const s of list) {
        let m = mesh.get(s.id);
        if (!m) {
          mesh.set(s.id, (m = { bus: new THREE.Mesh(plane, paint), under: new THREE.Mesh(plane, dim), x: 0, y: 0 }));
          m.bus.frustumCulled = m.under.frustumCulled = false;
          root.add(m.under, m.bus);
        }
        m.bus.geometry = shape(s.deck, s.paint);
      }
    },
    moving: (now: number) => fleet.moving(now),
    place(camera: THREE.PerspectiveCamera, origin: { x: number; y: number }, height: number, now: number): Placed[] {
      const v = new THREE.Vector3(), onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height; // at distance 1
      camera.updateMatrixWorld();
      return fleet.spots(now).flatMap(({ it, x, y, dx, dy }) => {
        const m = mesh.get(it.id)!, [px, pz] = [x - origin.x, origin.y - y];
        const d = -v.set(px, 0, pz).applyMatrix4(camera.matrixWorldInverse).z, seen = d > camera.near;
        const by = Math.max(1, (LEAST * d * onePoint) / LONG);
        for (const o of [m.bus, m.under]) {
          o.visible = seen;
          o.position.set(px, 0, pz);
          o.rotation.y = Math.atan2(dy, dx);
          o.scale.setScalar(by);
        }
        if (it.deck === 2) m.bus.scale.y *= Math.min(1.6, by); // from afar two decks look like one, so there they are higher
        m.under.renderOrder = 950; // over the signs (900 and up), below the family
        m.bus.renderOrder = 951 + 1 / Math.max(1, d); // the nearer over the farther
        v.set(px, HIGH * by, pz).project(camera);
        [m.x, m.y] = [(v.x * 0.5 + 0.5) * height * camera.aspect, (0.5 - v.y * 0.5) * height];
        return seen ? [{ ids: [it.id], x: m.x, y: m.y, half: (LONG * by) / d / onePoint / 2 }] : [];
      });
    },
    hit(x: number, y: number) {
      let best: { id: string; d: number } | undefined;
      for (const [id, m] of mesh) { const d = Math.hypot(m.x - x, m.y - y); if (m.bus.visible && d < 28 && (!best || d < best.d)) best = { id, d }; }
      return best?.id;
    },
    dispose() { for (const g of [plane, ...shapes.values()]) g.dispose(); paint.dispose(); dim.dispose(); },
  };
}
export type Buses = ReturnType<typeof makeBuses>;
