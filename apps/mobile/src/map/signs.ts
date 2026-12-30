// Bus stops and the end of a way on the 3D map: small flat signs, always the same size on the screen, under the family.
import * as THREE from 'three/webgpu';
import { float, texture, uniform, uv, vec2 } from 'three/tsl';
import { asDrawn } from './drawn.ts';
import type { XY } from '../bus/drive.ts';
import type { Fixed } from './fixed.ts';
import type { Placed } from './people.ts';
import { picture } from './picture.ts';
import { room } from './room.ts';
import { makeCards, type Card } from './cards.ts';
import { makeTags, writes, type Look } from './tags.ts';

export type Sign = { id: string; x: number; y: number; says?: { title: string; note: string } } & ({ kind: 'halt' | 'stop' | 'open' | 'place' } | { kind: 'station'; name: string; codes: Fixed['codes'] } | { kind: 'bus'; road: XY[]; deck: 1 | 2; paint: number }); // x, y: the pack's metres; halt: a bus stop while the buses are not looked at; says: written beside it. A bus is no sign: buses.ts

const KINDS = ['halt', 'station', 'stop', 'open', 'place'] as const; // the later, the higher they lie
const SHEET = ['stop', 'open', 'place', 'station']; // signs.webp from brand/build_bus_signs.py, left to right
const SIZE = { halt: 22, station: 30, stop: 28, open: 40, place: 42 }; // points
type Post = Exclude<Sign, { kind: 'bus' }>;
type One = Post & { mesh: THREE.Mesh; at: { x: number; y: number }; tag?: { g: THREE.BufferGeometry; half: number; foot: number }; on?: boolean }; // tag: a station with its name; on: it has room
const FADE = 160; // ms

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
  const tags = await makeTags(sheet, SHEET.indexOf('station'), SHEET.length);
  const cards = makeCards(tags);
  let all: One[] = [], painted = '', fading = false;
  const drop = (o: One) => { root.remove(o.mesh); o.tag?.g.dispose(); };

  return {
    root, cards,
    set(list: Post[], look: Look) {
      const paint = look.card + look.line + look.ink;
      if (paint !== painted) { painted = paint; for (const o of all) if (o.tag) drop(o); all = all.filter((o) => !o.tag); } // light or dark
      const old = new Map(all.map((o) => [o.id, o]));
      all = list.map((s) => {
        let o = old.get(s.id);
        old.delete(s.id);
        if (!o) {
          const tag = s.kind === 'station' && writes(s) ? tags.draw(s, look) : undefined, mesh = new THREE.Mesh<THREE.BufferGeometry>(tag?.g ?? plane, tag && tags.material);
          mesh.userData.fade = 0;
          mesh.frustumCulled = false;
          root.add(mesh);
          o = { ...s, mesh, at: { x: 0, y: 0 }, tag };
        }
        Object.assign(o, { says: undefined }, s);
        if (!o.tag) o.mesh.material = materials[SHEET.indexOf(s.kind === 'halt' ? 'stop' : s.kind)]!;
        return o;
      });
      for (const o of old.values()) drop(o);
    },
    // Returns where those with something to say are on the screen
    place(camera: THREE.PerspectiveCamera, origin: { x: number; y: number }, height: number, dt: number): Placed[] {
      const v = new THREE.Vector3();
      const onePoint = (2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD)) / height; // at distance 1
      camera.updateMatrixWorld();
      const width = height * camera.aspect;
      const out = all.flatMap((o) => {
        v.set(o.x - origin.x, 0, origin.y - o.y);
        o.mesh.position.copy(v);
        const d = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
        o.mesh.visible = d > camera.near;
        o.mesh.quaternion.copy(camera.quaternion);
        o.mesh.scale.setScalar((o.tag ? 1 : SIZE[o.kind]) * d * onePoint);
        v.project(camera);
        o.at = { x: (v.x * 0.5 + 0.5) * height * camera.aspect, y: (0.5 - v.y * 0.5) * height };
        o.mesh.renderOrder = 900 + KINDS.indexOf(o.kind); // below the family's
        return (o.says || (o.kind === 'station' && !o.tag)) && o.mesh.visible ? [{ ids: [o.id], ...o.at, half: SIZE[o.kind] / 2 }] : [];
      });
      const seen = all.filter((o) => {
        if (!o.tag) return false;
        const { half, foot } = o.tag, inside = o.mesh.visible && o.at.x > -half && o.at.x < width + half && o.at.y > -foot && o.at.y < height + 20;
        if (!inside) { o.mesh.visible = false; o.on = false; o.mesh.userData.fade = 0; }
        return inside;
      });
      const has = room(seen.map(({ at, tag }) => ({ x0: at.x - tag!.half, x1: at.x + tag!.half, y0: at.y - 15, y1: at.y + tag!.foot })), (i) => !!seen[i]!.on);
      fading = false;
      seen.forEach((o, i) => {
        o.on = has[i];
        const f = o.mesh.userData as { fade: number };
        f.fade = Math.min(1, Math.max(0, f.fade + (o.on ? dt : -dt) / FADE));
        o.mesh.visible = f.fade > 0;
        if (f.fade !== (o.on ? 1 : 0)) fading = true;
      });
      return out;
    },
    fading: () => fading,
    // where the stations' signs and names are
    boxes: () => all.flatMap((o) => (o.tag && o.on ? [{ x0: o.at.x - o.tag.half, x1: o.at.x + o.tag.half, y0: o.at.y - 15, y1: o.at.y + o.tag.foot }] : [])),
    // the stop or station under a finger, or its name
    hit(x: number, y: number) {
      let best: { id: string; d: number } | undefined;
      for (const o of all) {
        const d = Math.hypot(o.at.x - x, o.at.y - y);
        if (o.mesh.visible && d < 26 && (!best || d < best.d)) best = { id: o.id, d };
      }
      return best?.id ?? all.find((o) => o.tag && o.on && Math.abs(x - o.at.x) < o.tag.half && y > o.at.y && y < o.at.y + o.tag.foot)?.id;
    },
    dispose() { cards.dispose(); for (const o of all) o.tag?.g.dispose(); tags.dispose(); plane.dispose(); sheet.dispose(); for (const m of materials) m.dispose(); },
  };
}
export type Signs = Awaited<ReturnType<typeof makeSigns>>;
