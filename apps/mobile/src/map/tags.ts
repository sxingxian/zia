// The station signs of the 3D map with their names, drawn as part of its picture: so they never lag behind it, and cost the phone
// no more than the sign alone. One shape for each station: the sign, a card below it, the name and the codes of its lines.
import * as THREE from 'three/webgpu';
import { attribute, float, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import { canWrite, corners, wide } from '../rails/kit.ts';
import { asDrawn } from './drawn.ts';
import type { Fixed } from './fixed.ts';
import { inkOn } from './labels.ts';
import { picture } from './picture.ts';

export type Look = { card: string; line: string; ink: string; mute: string };
export type Words = { title: string; note: string };
const [SIGN, SIZE, HIGH, CODE, NOTE] = [30, 13, 17, 11, 11.5]; // points: the sign, the letters, a line of them, the letters of a code and of a note
const LONG = 18; // letters: a longer name goes on two lines
export const writes = (f: Pick<Fixed, 'name' | 'codes'>) => canWrite(f.name) && f.codes.every(([c]) => canWrite(c));

// How wide the card of these words is; null where the picture lacks a letter of them
export const across = ({ title, note }: Words) => (canWrite(title) && canWrite(note) ? Math.max(wide(fits(title)) * SIZE, wide(fits(note)) * NOTE) + 22 : null);
export function fits(words: string) { // on one line of a card
  let out = words;
  while (wide(out) * SIZE > 168) out = `${out.replace(/\.\.$/, '').slice(0, -1).trimEnd()}..`;
  return out;
}

// In two lines at the space nearest the middle
export function lines(name: string): string[] {
  const gaps = name.length > LONG ? [...name.matchAll(/ /g)].map((m) => m.index) : [];
  if (!gaps.length) return [name];
  const at = gaps.reduce((a, b) => (Math.abs(b - name.length / 2) < Math.abs(a - name.length / 2) ? b : a));
  return [name.slice(0, at), name.slice(at + 1)];
}

export async function makeTags(sheet: THREE.Texture, at: number, of: number) { // the sign is the picture `at` of `of` in the sheet
  const letters = await picture(require('../../assets/map/sign-letters.webp') as number, THREE.NoColorSpace);
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
  // box: half its width and height, how round; what: 0 a card, 1 letters, 2 the sign
  const [box, what] = [attribute<'vec3'>('box', 'vec3'), attribute<'float'>('what', 'float')], own = attribute<'vec3'>('tint', 'vec3');
  const p = uv().abs().sub(box.xy).add(box.z), d = p.max(0).length().add(p.x.max(p.y).min(0)).sub(box.z);
  const plain = float(0.5).sub(d.div(d.fwidth().max(0.0001))).clamp(0, 1);
  const sign = texture(sheet, uv()), isSign = what.greaterThan(1.5);
  const fade = uniform(1).onObjectUpdate(({ object }) => (object?.userData.fade as number | undefined) ?? 1);
  material.colorNode = vec4(asDrawn(isSign.select(sign.rgb, own)), isSign.select(sign.a, what.greaterThan(0.5).select(texture(letters, uv()).a, plain)).mul(fade));

  const colour = new THREE.Color(), TWO = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const;
  function pen() { // everything goes into one shape
    const [xy, uvs, boxes, kinds, tints] = [[], [], [], [], []] as number[][] as [number[], number[], number[], number[], number[]];
    const put = (x: number, y: number, u: number, v: number, b: [number, number, number], kind: number) => { xy.push(x, y, 0); uvs.push(u, v); boxes.push(...b); kinds.push(kind); tints.push(colour.r, colour.g, colour.b); };
    return {
      put,
      plate(x: number, y: number, w: number, h: number, r: number, tint: string) { colour.set(tint); for (const [a, b] of TWO) put(x + a * (w / 2 + 1), y + b * (h / 2 + 1), a * (w / 2 + 1), b * (h / 2 + 1), [w / 2, h / 2, r], 0); },
      write(words: string, x: number, y: number, size: number, tint: string) { colour.set(tint); for (const [a, b, u, v] of corners(words, size)) put(x + a, y + b, u, v, [0, 0, 0], 1); }, // from x on
      done() {
        const g = new THREE.BufferGeometry(), all = [['position', xy, 3], ['uv', uvs, 2], ['box', boxes, 3], ['what', kinds, 1], ['tint', tints, 3]] as const;
        for (const [name, list, n] of all) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
        return g;
      },
    };
  }
  function draw(f: Pick<Fixed, 'name' | 'codes'>, look: Look) {
    const { put, plate, write, done } = pen(), middle = (words: string, x: number, y: number, size: number, tint: string) => write(words, x - (wide(words) * size) / 2, y, size, tint);
    colour.set('#ffffff');
    for (const [a, b] of TWO) put((a * SIGN) / 2, (b * SIGN) / 2, (0.01 + 0.98 * (a + 1) / 2 + at) / of, (1 - b) / 2, [0, 0, 0], 2);
    const said = lines(f.name), codes = f.codes.map(([c, tint]) => ({ c, tint, w: wide(c) * CODE + 10 }));
    const row = codes.reduce((n, c) => n + c.w + 3, -3), w = Math.max(...said.map((l) => wide(l) * SIZE), codes.length ? row : 0) + 20;
    const h = said.length * HIGH + (codes.length ? HIGH + 1 : 0) + 7, top = -SIGN / 2 - 3;
    plate(0, top - h / 2, w, h, 12, look.line);
    plate(0, top - h / 2, w - 2, h - 2, 11, look.card);
    said.forEach((l, i) => middle(l, 0, top - 3.5 - HIGH * (i + 0.5), SIZE, look.ink));
    let x = -row / 2;
    for (const c of codes) { const y = top - 4 - HIGH * (said.length + 0.5); plate(x + c.w / 2, y, c.w, 15, 4, c.tint); middle(c.c, x + c.w / 2, y, CODE, inkOn(c.tint)); x += c.w + 3; }
    return { g: done(), half: Math.max(w, SIGN) / 2, foot: h - top }; // foot: how far below the middle of the sign it ends
  }
  // The name beside a person, a bus or photos, its middle at 0,0
  function card({ title, note }: Words, look: Look) {
    const { plate, write, done } = pen(), w = across({ title, note })!, h = note ? HIGH * 2 + 9 : HIGH + 10, x = 11 - w / 2;
    plate(0, 0, w, h, 14, look.line);
    plate(0, 0, w - 2, h - 2, 13, look.card);
    write(fits(title), x, note ? HIGH / 2 - 0.5 : 0, SIZE, look.ink);
    if (note) write(fits(note), x, -HIGH / 2 - 0.5, NOTE, look.mute);
    return done();
  }
  return { material, draw, card, dispose() { material.dispose(); letters.dispose(); } };
}
