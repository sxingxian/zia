// How Light 3D looks: the shapes of the full map in few, calm colours. It has no shadows and works out little for each dot, so
// that a slow phone keeps up. Depth comes from walls that are darker at their foot, and at night all of it turns to blue,
// with soft lights in the rooms and along the roads.
import * as THREE from 'three/webgpu';
import { cross, float, mix, modelScale, normalize, normalWorld, positionLocal, smoothstep, vec3 } from 'three/tsl';
import { band, color, flat, glow, night, STREET, WARM, WINDOWS } from './materials.ts';
import { lamplight, skyLow } from './surfaces.ts';

const GROUND: Record<string, [number, number, number]> = {
  land: [0.5, 0.49, 0.45], pave: [0.56, 0.54, 0.5], road: [0.27, 0.285, 0.32], road_major: [0.21, 0.225, 0.26],
  green: [0.24, 0.4, 0.17], water: [0.09, 0.3, 0.4], tree: [0.2, 0.38, 0.15], plant: [0.6, 0.6, 0.59],
};
const BLUE = vec3(0.34, 0.38, 0.5); // what the night leaves of a colour
const GREY = vec3(0.3, 0.5, 0.2); // how bright a colour is
const dim = (c: THREE.Node<'vec3'>) => c.mul(mix(vec3(1), BLUE, night));
// by night the colours of roofs and walls fade: a red roof under blue light would be black
const faded = (c: THREE.Node<'vec3'>) => dim(mix(c, vec3(c.dot(GREY)).add(0.05), night.mul(0.6)));
const lift = (c: THREE.Node<'vec3'>) => c.mul(0.9).add(0.035); // no roof or wall is black, and none cries out

export function plainly(name: string) {
  const windows = name.startsWith('wall_') ? WINDOWS[name.slice(5)] : undefined;
  if (!GROUND[name] && !/^(wall_|roof)/.test(name)) return flat(name);
  const m = new THREE.MeshLambertNodeMaterial();
  const own = GROUND[name];
  if (own) {
    m.colorNode = dim(vec3(...own));
    if (name.startsWith('road')) glow(m, STREET.mul(night).mul(name === 'road' ? 0.06 : 0.14)); // street lamps
    if (name === 'water') glow(m, skyLow.mul(0.1));
    return m;
  }
  const p = positionLocal.mul(modelScale); // metres inside the tile, so windows stay put when the scene's origin moves
  if (name.startsWith('roof')) { m.colorNode = faded(lift(color())); return m; }
  const foot = smoothstep(-8, 45, p.y);
  const body = lift(color());
  if (!windows) { m.colorNode = faded(body.mul(foot.mul(0.35).add(0.65))); return m; }
  const [pu, u0, u1, ph, h0, h1, glass] = windows;
  const along = p.dot(normalize(cross(normalWorld, vec3(0, 1, 0))));
  const pane = band(along, pu, u0, u1).mul(band(p.y, ph, h0, h1));
  const pale = vec3(glass[0]!, glass[1]!, glass[2]!).add(skyLow.mul(float(1).sub(night)).mul(0.2)); // the sky in the glass
  m.colorNode = faded(mix(body, pale, pane.mul(0.8)).mul(foot.mul(0.35).add(0.65)));
  glow(m, lamplight(along, p.y, pu, ph).mul(pane).mul(1.3).add(WARM.mul(float(1).sub(foot)).mul(0.04)).mul(night));
  return m;
}
