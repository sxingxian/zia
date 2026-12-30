// The names beside the family, the buses and the photos on the 3D map. Names.tsx says where each goes; here they are drawn with the
// same picture as what they belong to, so they never come after it. One that changes sides slides there, behind its picture.
import * as THREE from 'three/webgpu';
import type { makeTags, Look, Words } from './tags.ts';

export type Card = Words & { key: string; x: number; y: number; dx: number; dy: number }; // x, y: what it belongs to, on the screen; dx, dy: from there to its own middle
type One = Card & { mesh: THREE.Mesh; says: string; fade: number; ax: number; ay: number };
const [FADE, SLIDE] = [140, 70]; // ms

// One step of the ways and the light of a card. True while there is more to come. Pure
export function ease(o: { dx: number; dy: number; ax: number; ay: number; fade: number }, dt: number) {
  const k = 1 - Math.exp(-dt / SLIDE), near = Math.hypot(o.dx - o.ax, o.dy - o.ay) < 0.5;
  o.ax = near ? o.dx : o.ax + (o.dx - o.ax) * k; o.ay = near ? o.dy : o.ay + (o.dy - o.ay) * k;
  o.fade = Math.min(1, o.fade + dt / FADE);
  return !near || o.fade < 1;
}

export function makeCards(tags: Awaited<ReturnType<typeof makeTags>>) {
  const root = new THREE.Group(), all = new Map<string, One>(), v = new THREE.Vector3();
  const drop = (o: One) => { root.remove(o.mesh); o.mesh.geometry.dispose(); all.delete(o.key); };
  return {
    root,
    // True while one still moves
    place(list: Card[], look: Look, camera: THREE.PerspectiveCamera, height: number, dt: number) {
      const keys = new Set(list.map((c) => c.key)), width = height * camera.aspect, onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height;
      const deep = Math.min(camera.far / 2, Math.max(camera.near * 2, Math.abs(camera.position.y))); // as far as the ground: nearer, the numbers of the phone's graphics are too coarse for a point
      let more = false;
      for (const o of [...all.values()]) if (!keys.has(o.key)) drop(o);
      for (const c of list) {
        const says = [c.title, c.note, look.card, look.line, look.ink, look.mute].join('|');
        let o = all.get(c.key);
        if (!o) { o = { ...c, mesh: new THREE.Mesh(tags.card(c, look), tags.material), says, fade: 0, ax: c.dx, ay: c.dy }; o.mesh.frustumCulled = false; all.set(c.key, o); root.add(o.mesh); }
        else if (o.says !== says) { o.mesh.geometry.dispose(); o.mesh.geometry = tags.card(c, look); o.says = says; }
        Object.assign(o, c);
        more = ease(o, dt) || more;
        o.mesh.userData.fade = o.fade;
        v.set(((o.x + o.ax) / width) * 2 - 1, 1 - ((o.y + o.ay) / height) * 2, 0.5).applyMatrix4(camera.projectionMatrixInverse); // which way from the camera
        o.mesh.position.copy(v.multiplyScalar(-deep / v.z)).applyMatrix4(camera.matrixWorld);
        o.mesh.quaternion.copy(camera.quaternion);
        o.mesh.scale.setScalar(deep * onePoint);
        o.mesh.renderOrder = o.y / 10; // nearer ones in front
      }
      return more;
    },
    dispose() { for (const o of [...all.values()]) drop(o); },
  };
}
