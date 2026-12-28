// Where things are on the 2D map: always north up, seen from straight above. Pure, tested in Node.
// The rest of Zia says how high a camera of the 3D map stands (metres); here that becomes a zoom of the web's maps with as much ground on the screen.
import { box, everything, project, web, type Archive, type FlatLod, type Lod, type Manifest } from '../maps/pack.ts';

const TILE = 512; // points a map tile is wide in MapLibre
const SEEN = 2 * Math.tan(Math.PI / 8); // of the 3D camera: metres from top to bottom for each metre it is high

export type Camera = { x: number; y: number; zoom: number }; // the middle of the screen, on the web's square world of 0 to 1
export type Size = { width: number; height: number };

export const world = (zoom: number) => TILE * 2 ** zoom; // points
const around = (origin: [number, number]) => project(origin, origin[0] + 1, origin[1])[0] * 360; // the pack's metres, all the way round
export const zoomAt = (distance: number, height: number, origin: [number, number]) => Math.log2((around(origin) * height) / (SEEN * distance * TILE));
export const distanceAt = (zoom: number, height: number, origin: [number, number]) => (around(origin) * height) / (SEEN * world(zoom));

export const onScreen = (p: { lon: number; lat: number }, c: Camera, { width, height }: Size) => {
  const [x, y] = web(p), s = world(c.zoom);
  return { x: (x - c.x) * s + width / 2, y: (y - c.y) * s + height / 2 };
};
export const under = (x: number, y: number, c: Camera, { width, height }: Size): [number, number] => {
  const s = world(c.zoom);
  return [c.x + (x - width / 2) / s, c.y + (y - height / 2) / s];
};

// The files that this part of the map is made of. The wide ones always: they show until the near ones are here
export function pieces(m: Manifest, [w, s, e, n]: [number, number, number, number], zoom: number): Archive<Lod | FlatLod>[] {
  if (!m.flat) return [];
  const near = zoom >= m.flat.zooms.near[0];
  return everything(m).filter((a) => {
    if (a.lod !== 'wide' && !(near && a.lod === 'near')) return false;
    const [w1, s1, e1, n1] = box(m, a);
    return w1 < e && e1 > w && s1 < n && n1 > s;
  });
}
