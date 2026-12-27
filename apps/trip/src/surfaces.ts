// The look of the map on the page of a shared trip: the app's colours and windows (apps/mobile/src/map/materials.ts and
// surfaces.ts) for plain WebGL, which every browser has. Kept light: one pass, no pictures to fetch.
import * as THREE from 'three';

// along the wall: period, glass from, to; upwards the same; colour of the glass
const WINDOWS: Record<string, [number, number, number, number, number, number, number, number, number]> = {
  tower: [1.6, 0.05, 0.95, 3.8, 0.08, 0.96, 0.1, 0.16, 0.2],
  office: [2.6, 0.15, 0.85, 3.6, 0.25, 0.85, 0.12, 0.16, 0.2],
  residential: [3, 0.25, 0.75, 3, 0.3, 0.8, 0.14, 0.16, 0.18],
  hdb: [2.8, 0.22, 0.7, 2.8, 0.3, 0.75, 0.12, 0.13, 0.15],
  house: [3.2, 0.3, 0.7, 3.2, 0.3, 0.8, 0.14, 0.15, 0.16],
  industrial: [8, 0.4, 0.6, 6, 0.7, 0.85, 0.2, 0.22, 0.24],
  civic: [3.4, 0.25, 0.75, 4, 0.25, 0.85, 0.13, 0.15, 0.18],
};

// shared by all materials, so that a change shows everywhere at once
export const light = { night: { value: 0 }, skyLow: { value: new THREE.Color() }, skyTop: { value: new THREE.Color() } };

// Which cells the finer level covers, so that the coarser one leaves them out
const SIDE = 64;
export class Cover {
  private data = new Uint8Array(SIDE * SIDE);
  readonly map = { value: new THREE.DataTexture(this.data, SIDE, SIDE, THREE.RedFormat) };
  readonly at = { value: new THREE.Vector3() }; // where the scene's zero lies in the grid, and one over its size
  constructor(private cell: number) { this.map.value.wrapS = this.map.value.wrapT = THREE.RepeatWrapping; }
  move(x: number, y: number) {
    const span = this.cell * SIDE;
    this.at.value.set(x - Math.floor(x / span) * span, y - Math.floor(y / span) * span, 1 / span);
  }
  set(cells: Iterable<[number, number]>) {
    this.data.fill(0);
    for (const [i, j] of cells) this.data[(j & (SIDE - 1)) * SIDE + (i & (SIDE - 1))] = 255;
    this.map.value.needsUpdate = true;
  }
}

const COMMON = /* glsl */ `
varying vec3 vTile; varying vec3 vWorld; varying vec3 vUp;
uniform float night; uniform vec3 skyLow; uniform vec3 skyTop;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  float n = mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  return mix(n, .5, smoothstep(.25, .8, max(fwidth(p.x), fwidth(p.y)))); // too small to see: even
}
// 1 within [a, b] of each period, softened by the size of a dot; too far to tell apart: the average
float band(float at, float period, float a, float b) {
  float x = at / period, w = max(fwidth(x), .001);
  float d = abs(fract(x) - (a + b) / 2.) - (b - a) / 2.;
  return mix(1. - smoothstep(-w, w, d), b - a, smoothstep(.35, .9, w));
}
const vec3 WARM = vec3(1, .7, .38); const vec3 STREET = vec3(1, .52, .18);
`;

const f = (n: number) => n.toFixed(4);
function look(name: string): string {
  const w = WINDOWS[name.slice(5)];
  if (name.startsWith('wall_')) return `
    float foot = smoothstep(-6., 38., vTile.y);
    vec3 own = vColor.rgb * (grain(vTile.xz / 90.) * .4 + .84);
    ${w ? `
    vec3 side = normalize(cross(vUp, vec3(0, 1, 0)));
    float along = dot(vTile, side), up = vTile.y;
    float pane = band(along, ${f(w[0])}, ${f(w[1])}, ${f(w[2])}) * band(up, ${f(w[3])}, ${f(w[4])}, ${f(w[5])});
    own = mix(own, vec3(${f(w[6])}, ${f(w[7])}, ${f(w[8])}) + skyLow * .12, pane * .85);
    float room = hash(floor(vec2(along / ${f(w[0])}, up / ${f(w[3])})) + floor(vTile.xz / 90.));
    float on = mix(step(.74, room) * (room * 2.2 - 1.45), .1, smoothstep(.2, .8, fwidth(along / ${f(w[0])})));
    lit = (WARM * pane * on + WARM * (1. - foot) * .05) * night;` : ''}
    base = own * (foot * .3 + .7);`;
  if (name === 'water') return `
    vec3 away = normalize(cameraPosition - vWorld);
    base = mix(vec3(.035, .13, .145), vec3(.06, .19, .19), grain(vWorld.xz / 120.));
    lit = mix(skyLow, skyTop, smoothstep(-.05, .75, away.y)) * (pow(1. - max(away.y, 0.), 4.) * .85 + .08) * (1. - night * .35);`;
  if (name === 'green') return `
    float wide = grain(vTile.xz / 32.) * .6 + grain(vTile.xz / 7.) * .4;
    base = mix(vec3(.15, .225, .075), vec3(.098, .165, .052), smoothstep(.3, .72, wide));`;
  if (name.startsWith('road')) return `
    base = vec3(${name === 'road' ? '.13' : '.1'});
    lit = STREET * night * ${name === 'road' ? '.06' : '.15'};`;
  if (name === 'land' || name === 'pave') return `
    base = mix(vec3(.36, .345, .3), vec3(.44, .42, .37), grain(vTile.xz / 32.)) * (1. - night * .4);
    lit = STREET * night * .02;`;
  return 'base = vColor.rgb * (grain(vTile.xz / 14.) * .3 + .82);';
}

const made = new Map<string, THREE.MeshLambertMaterial>();
export function material(name: string, cover?: Cover) {
  const key = `${name}/${cover ? 1 : 0}`;
  let m = made.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ vertexColors: true });
    // the bare ground lies a hand under grass and water, too little from far away
    if (name === 'land') Object.assign(m, { polygonOffset: true, polygonOffsetFactor: 0.2, polygonOffsetUnits: 1 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, light, cover && { cover: cover.map, coverAt: cover.at });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTile; varying vec3 vWorld; varying vec3 vUp;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTile = position * length(modelMatrix[0].xyz); vUp = normal; vWorld = (modelMatrix * vec4(position, 1.)).xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}${cover ? 'uniform sampler2D cover; uniform vec3 coverAt;' : ''}`)
        .replace('#include <color_fragment>', `
          ${cover ? 'if (texture2D(cover, (vec2(vWorld.x, -vWorld.z) + coverAt.xy) * coverAt.z).r > .5) discard;' : ''}
          vec3 base, lit = vec3(0); ${look(name)}
          diffuseColor.rgb = base;`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += lit;');
    };
    m.customProgramCacheKey = () => key;
    made.set(key, m);
  }
  return m;
}
