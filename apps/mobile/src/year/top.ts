// What lies over the map in the film, drawn by the same chip: the photos as prints with a white edge, and words that were made into
// pictures before (Words.tsx).
import * as THREE from 'three/webgpu';
import { float, mix, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { bytes } from '../map/bytes';
import { drawable } from '../map/picture.ts';
import { FILM, type Layer } from './film.ts';

export type Art = { title: string; end: string; stops: { photo: string; w: number; h: number; words: string }[] }; // where the pictures are
const EDGE = 26, SOFT = 60, ROUND = 44; // dots
export const PRINT = { wide: 720, high: 860 }; // a photo is never larger than this

export async function makeTop(art: Art) {
  const scene = new THREE.Scene(), made: { dispose(): void }[] = [], all = new Map<string, { mesh: THREE.Mesh; w: number; h: number; see: { value: number } }>();
  const plane = new THREE.PlaneGeometry(1, 1);
  made.push(plane);
  const add = (key: string, w: number, h: number, node: (see: THREE.UniformNode<'float', number>) => THREE.Node<'vec4'>) => {
    const see = uniform(1), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false }), look = node(see);
    m.colorNode = look.rgb; m.opacityNode = look.a.mul(see);
    const mesh = new THREE.Mesh(plane, m);
    mesh.visible = false; mesh.frustumCulled = false;
    made.push(m); scene.add(mesh); all.set(key, { mesh, w, h, see });
  };
  const open = async (uri: string) => { const t = await drawable(await bytes(uri), THREE.NoColorSpace); t.wrapS = THREE.ClampToEdgeWrapping; made.push(t); return t; };
  const words = async (key: string, uri: string) => {
    const t = await open(uri), { width, height } = t.image as { width: number; height: number };
    add(key, FILM.wide, (FILM.wide * height) / width, () => {
      const at = vec2(uv().x, float(1).sub(uv().y)), one = texture(t, at);
      // a soft shadow, so that white words can be read over a white town
      let dark: THREE.Node<'float'> = float(0);
      for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 6 + i * 2.4; dark = dark.add(texture(t, at.add(vec2((Math.cos(a) * r) / width, (Math.sin(a) * r - 5) / height))).a); }
      const see = one.a.add(dark.div(16).mul(0.62).mul(one.a.oneMinus()));
      return vec4(one.rgb.mul(one.a).div(see.max(0.001)), see);
    });
  };
  add('shade-1', FILM.wide, FILM.high, () => vec4(vec3(0.03, 0.05, 0.09), 1));
  add('top-1', FILM.wide, 800, () => vec4(vec3(0.03, 0.05, 0.09), smoothstep(0, 0.75, uv().y))); // behind the words, gone further down
  await words('title-1', art.title);
  for (const [i, s] of art.stops.entries()) {
    const t = await open(s.photo), k = Math.min(PRINT.wide / s.w, PRINT.high / s.h), [w, h] = [s.w * k, s.h * k], [W, H] = [w + 2 * (EDGE + SOFT), h + 2 * (EDGE + SOFT)];
    add(`photo${i}`, W, H, () => {
      const p = uv().sub(0.5).mul(vec2(W, H)), box = (x: number, y: number, r: number) => { const q = p.abs().sub(vec2(x / 2 - r, y / 2 - r)); return q.max(0).length().add(q.x.max(q.y).min(0)).sub(r); };
      const paper = smoothstep(1, -1, box(w + 2 * EDGE, h + 2 * EDGE, ROUND)), inside = smoothstep(1, -1, box(w, h, ROUND - EDGE)), soft = smoothstep(SOFT, -SOFT, box(w + 2 * EDGE, h + 2 * EDGE, ROUND)).mul(0.5);
      const shown = texture(t, vec2(p.x.div(w).add(0.5), float(0.5).sub(p.y.div(h))).clamp(0.002, 0.998)).rgb;
      const see = paper.max(soft);
      return vec4(mix(vec3(1), shown, inside).mul(paper).add(vec3(0.02, 0.03, 0.06).mul(paper.oneMinus())), see);
    });
    await words(`words${i}`, s.words);
  }
  await words(`end${art.stops.length}`, art.end);
  return {
    scene,
    set(layers: Layer[]) {
      for (const { mesh } of all.values()) mesh.visible = false;
      layers.forEach((l, n) => {
        const a = all.get(l.what + l.stop);
        if (!a) return;
        a.mesh.visible = l.see > 0; a.see.value = l.see; a.mesh.renderOrder = n;
        a.mesh.position.set(l.x, FILM.high - l.y, 0); a.mesh.rotation.z = -l.turn; a.mesh.scale.set(a.w * l.scale, a.h * l.scale, 1);
      });
    },
    dispose() { for (const m of made) m.dispose(); },
  };
}
