// The family's photos on the 3D map: small prints with a white edge, always the same size on the screen, under the family.
// Photos that would cover each other are one print, the newest, with their number beside it.
import * as THREE from 'three/webgpu';
import { color, float, mix, smoothstep, texture, uv, vec2 } from 'three/tsl';
import { bytes } from './bytes';
import { asDrawn } from './drawn.ts';
import type { Placed } from './people.ts';
import { drawable } from './picture.ts';
import { prints } from './prints.ts';

export type ShotAt = { id: string; x: number; y: number; load: () => Promise<string | null> }; // x, y: the pack's metres. The newest first
export const SHOT = 'shot:'; // before the ids of photos in what the map tells about

const [WIDE, HIGH] = [64, 76]; // points, with room for the soft edge
const SIDE = 54, TOP = 5, TIP = 71; // the print, and where its point stands
type One = ShotAt & { mesh: THREE.Mesh | null; own?: THREE.Texture; asked: number; ids: string[]; at: { x: number; y: number } };

export function makeShots(changed: () => void) {
  const root = new THREE.Group();
  // its tip at 0,0, one unit high
  const plane = new THREE.PlaneGeometry(WIDE / HIGH, 1).translate(0, TIP / HIGH - 0.5, 0);
  let all: One[] = [];
  let over = false;

  function print(own: THREE.Texture) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
    const p = vec2(uv().x.sub(0.5).mul(WIDE), float(1).sub(uv().y).mul(HIGH).sub(TOP + SIDE / 2)); // points from the middle of the print
    const box = (half: number, r: number) => p.abs().sub(half - r).max(0).length().sub(r); // how far outside
    const point = p.x.abs().add(p.y.sub(SIDE / 2 + 1).abs()).sub(10).mul(0.7);
    const out = box(SIDE / 2, 14).min(point);
    const paper = smoothstep(0.7, -0.7, out);
    const inside = smoothstep(0.7, -0.7, box(SIDE / 2 - 3.5, 10.5));
    const shown = texture(own, p.div(SIDE - 7).add(0.5).clamp(0.01, 0.99));
    m.colorNode = asDrawn(mix(mix(color(0x10131f), color(0xffffff), paper), shown.rgb, inside));
    m.opacityNode = paper.max(smoothstep(5, -1, out).mul(0.3));
    const mesh = new THREE.Mesh(plane, m);
    mesh.frustumCulled = false;
    return mesh;
  }
  const drop = (o: One) => { if (o.mesh) { root.remove(o.mesh); (o.mesh.material as THREE.Material).dispose(); } o.own?.dispose(); o.mesh = null; o.own = undefined; };
  // Only a print that is to be seen gets its picture. One that could not come is asked for again later.
  async function show(o: One) {
    if (Date.now() - o.asked < 30_000) return;
    o.asked = Date.now();
    const uri = await o.load();
    if (!uri) return;
    const own = await drawable(await bytes(uri), THREE.SRGBColorSpace);
    if (over || o.mesh || !all.includes(o)) return own.dispose();
    o.own = own;
    root.add((o.mesh = print(own)));
    o.mesh.visible = false; // until it has been placed
    changed();
  }

  return {
    root,
    set(list: ShotAt[]) {
      const old = new Map(all.map((o) => [o.id, o]));
      all = list.map((s) => { const o = old.get(s.id) ?? { ...s, mesh: null, asked: 0, ids: [], at: { x: 0, y: 0 } }; old.delete(s.id); return Object.assign(o, s); });
      for (const o of old.values()) drop(o);
    },
    // Stands them on the map for this camera, beside the people who are there. Returns where the prints are, for their numbers.
    place(camera: THREE.PerspectiveCamera, origin: { x: number; y: number }, height: number, people: Placed[]): Placed[] {
      if (!all.length) return [];
      const width = height * camera.aspect, v = new THREE.Vector3(), side = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height;
      const spots = all.flatMap((o) => {
        v.set(o.x - origin.x, 0, origin.y - o.y);
        const d = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
        if (o.mesh) o.mesh.visible = false;
        if (d <= camera.near) return [];
        v.project(camera);
        return [{ id: o.id, x: (v.x * 0.5 + 0.5) * width, y: (0.5 - v.y * 0.5) * height, d }];
      });
      for (const o of all) o.ids = [];
      return prints(spots, people, SIDE).flatMap((g): Placed[] => {
        const o = all.find((x) => x.id === g.ids[0])!;
        if (g.x < -SIDE || g.x > width + SIDE || g.y < 0 || g.y > height + 2 * SIDE) return [];
        if (!o.mesh) { void show(o).catch((e) => console.warn('map: no photo', (e as Error).message)); return []; }
        const unit = g.d * onePoint;
        o.ids = g.ids;
        o.at = { x: g.x, y: g.y - TIP + TOP + SIDE / 2 };
        o.mesh.visible = true;
        o.mesh.quaternion.copy(camera.quaternion);
        o.mesh.position.set(o.x - origin.x, 0, origin.y - o.y).addScaledVector(side, g.aside * unit);
        o.mesh.scale.setScalar(HIGH * unit);
        o.mesh.renderOrder = g.y / 10; // nearer ones in front
        return [{ ids: g.ids.map((id) => SHOT + id), x: o.at.x, y: o.at.y, half: SIDE / 2 }];
      });
    },
    // the photos under a finger
    hit(x: number, y: number): string[] | undefined {
      let best: One | undefined;
      for (const o of all) if (o.mesh?.visible && Math.max(Math.abs(o.at.x - x), Math.abs(o.at.y - y)) < SIDE / 2 + 3 && (!best || o.at.y > best.at.y)) best = o;
      return best?.ids;
    },
    dispose() { over = true; for (const o of all) drop(o); all = []; plane.dispose(); },
  };
}
export type Shots = ReturnType<typeof makeShots>;
