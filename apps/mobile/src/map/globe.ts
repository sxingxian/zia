// The Earth from space, with the real day and night, sun and moon. Earth pictures: NASA (public domain),
// clouds from github.com/turban/webgl-earth (MIT).
// Units: 1 is the Earth's radius.
import * as THREE from 'three/webgpu';
import { clamp, cross, dot, float, luminance, max, mix, mx_noise_float, normalize, positionGeometry, positionWorld, reflect, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { drawable, picture } from './picture';
import type { Pin } from './scene.ts';
import { name, squares, SPAN, type Square } from './squares.ts';
import { litPart, moonAt, sunAt, type Spot } from './sky.ts';

export type GlobeView = Spot & { distance: number; turn: number }; // distance from the ground
export const NEAR = 0.12;
export const LAND = 0.24; // from here down a zoom goes on to the streets, where there is a map
export const FAR = 9;
// from where the whole globe fits a screen this wide, with room for the sun and the moon
export const whole = (aspect: number) => 1 / Math.sin(Math.atan(Math.tan(Math.PI / 8) * Math.min(1, aspect) * 0.76)) - 1;

const rad = Math.PI / 180;
// how far from the middle of the globe, in degrees, a finger is: x east and y north, on a globe that is not turned
export const degrees = (points: number, distance: number, height: number) => ((points * distance * 2 * Math.tan(Math.PI / 8)) / height) / rad;
// how three.js wraps a picture around a sphere
const vector = ({ lon, lat }: Spot, out = new THREE.Vector3()) =>
  out.set(Math.cos(lat * rad) * Math.cos(lon * rad), Math.sin(lat * rad), -Math.cos(lat * rad) * Math.sin(lon * rad));

// NASA's sharp squares, see maps/space.ts
export type Sharp = { open(): Promise<void>; has(s: Square): boolean; get(s: Square): Promise<{ day: Uint8Array; night: Uint8Array | null } | null> };
const HELD = 14; // squares ready to draw

// `shown`: the Earth as a picture on a screen of its own, always in daylight, on this colour
export async function makeGlobe(shown?: THREE.ColorRepresentation) {
  const [day, lights, clouds, heights] = await Promise.all([
    picture(require('../../assets/map/earth.webp') as number, THREE.SRGBColorSpace),
    picture(require('../../assets/map/earth-lights.webp') as number, THREE.NoColorSpace),
    picture(require('../../assets/map/earth-clouds.webp') as number, THREE.NoColorSpace),
    picture(require('../../assets/map/earth-heights.webp') as number, THREE.NoColorSpace),
  ]);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(shown ?? 0x03050c);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 40);
  const toSun = uniform(new THREE.Vector3(1, 0, 0));
  const made: { dispose(): void }[] = [day, lights, clouds, heights];
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(g, m);
    made.push(g, m);
    scene.add(mesh);
    return mesh;
  };

  const normal = normalize(positionWorld); // the Earth sits at zero
  const eye = uniform(new THREE.Vector3());
  const look = normalize(eye.sub(positionWorld));
  const sunny = smoothstep(-0.1, 0.16, dot(normal, toSun));

  const drift = uniform(0);
  const cloudy = uniform(1); // the clouds thin out near the ground: their picture is too coarse for that, and they hide the land
  // The ground of the whole globe, or of a square of it. `by`: where in the pictures of the whole Earth it lies.
  function ground(dayPic: THREE.Texture, lightPic: THREE.Texture, by?: THREE.UniformNode<'vec4', THREE.Vector4>) {
    const m = new THREE.MeshBasicNodeMaterial();
    const own = vec2(uv().x, uv().y.oneMinus());
    const at = by ? own.mul(by.zw).add(by.xy) : own;
    const [dayAt, lightAt] = [texture(dayPic, own), texture(lightPic, own)];
    const pic = dayAt.rgb;
    const sea = max(smoothstep(0.004, 0.03, pic.b.sub(pic.r)).mul(smoothstep(0.5, 0.25, luminance(pic))), smoothstep(0.012, 0.004, luminance(pic)));
    // the picture shows the sea floor: keep a hint of it under a blue sea
    const water = mix(vec3(0.006, 0.034, 0.105), pic.mul(vec3(0.75, 1, 0.95)), 0.42);
    const map = mix(mix(vec3(luminance(pic)), pic, 0.92).add(0.008), water, sea);
    const lamps = lightAt.r;
    // mountains catch the light: lean the ground by how the heights change to the east and to the north
    const east = normalize(cross(vec3(0, 1, 0), normal));
    const up3 = cross(normal, east);
    const step = 1 / 2048;
    const high = (dx: number, dy: number) => texture(heights, at.add(vec2(dx, dy))).r;
    const lean = east.mul(high(step, 0).sub(high(-step, 0))).add(up3.mul(high(0, -step).sub(high(0, step))));
    const rough = normalize(normal.sub(lean.mul(2.6)));
    const sun3 = max(dot(rough, toSun), 0);
    const sky = (p: THREE.Node<'vec2'>) => smoothstep(0.03, 0.8, texture(clouds, p.add(vec2(drift, 0))).r).mul(cloudy);
    const white = sky(at);
    const shade = sky(at.add(vec2(dot(toSun, east), dot(toSun, up3).negate()).mul(0.0022))); // their shadows fall away from the sun
    const puffs = clamp(white.sub(shade).mul(0.9).add(0.92), 0.55, 1.15); // and their sunny sides are brighter
    const glint = max(dot(reflect(toSun.negate(), normal), look), 0);
    const shine = vec3(1, 0.93, 0.8).mul(glint.pow(70).mul(0.3).add(glint.pow(10).mul(0.09))).mul(sea).mul(white.oneMinus());
    const edge = float(1).sub(max(dot(normal, look), 0)).pow(3);
    const lit = map.mul(2.1).mul(mix(0.12, 1, sun3)).mul(float(1).sub(shade.mul(0.45))).add(shine);
    const covered = mix(lit, vec3(0.97, 0.98, 1).mul(puffs).mul(mix(0.12, 1.05, max(dot(normal, toSun), 0))), white.mul(0.9));
    const night = map.mul(vec3(0.13, 0.17, 0.28)).add(vec3(1, 0.68, 0.36).mul(lamps).mul(2.4)).mul(white.mul(-0.55).add(1)).add(vec3(0.02, 0.026, 0.042).mul(white));
    const dusk = vec3(1, 0.42, 0.16).mul(smoothstep(-0.12, 0.02, dot(normal, toSun))).mul(smoothstep(0.3, 0, dot(normal, toSun))).mul(0.045);
    m.colorNode = mix(night, covered, sunny).add(dusk).add(vec3(0.3, 0.58, 1).mul(edge).mul(sunny.mul(0.85).add(0.1)));
    return { m, dayAt, lightAt };
  }
  add(new THREE.SphereGeometry(1, 128, 96), ground(day, lights).m);

  // --- sharp squares over it, where someone looks from near ---
  const dark = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  dark.needsUpdate = true;
  made.push(dark);
  type Slot = { mesh: THREE.Mesh; by: { value: THREE.Vector4 }; look: ReturnType<typeof ground>; key: string; used: number; pics: THREE.Texture[] };
  const slots: Slot[] = [];
  const coming = new Set<string>();
  const broken = new Set<string>();
  let round = 0;
  let gone = false;
  let opened = false;
  function put(s: Square, dayPic: THREE.Texture, nightPic: THREE.Texture | null) {
    let slot = slots.length < HELD ? undefined : slots.reduce((a, b) => (b.used < a.used ? b : a));
    if (!slot) {
      const by = uniform(new THREE.Vector4());
      const look = ground(dayPic, nightPic ?? dark, by);
      slot = { by, look, key: '', used: 0, pics: [], mesh: new THREE.Mesh(new THREE.BufferGeometry(), look.m) };
      slots.push(slot);
      made.push(look.m);
      scene.add(slot.mesh);
    }
    for (const x of slot.pics) x.dispose();
    slot.mesh.geometry.dispose();
    const [w, h] = [SPAN[s.lod] / 360, SPAN[s.lod] / 180];
    slot.by.value.set(s.i * w, s.j * h, w, h);
    slot.look.dayAt.value = dayPic;
    slot.look.lightAt.value = nightPic ?? dark;
    slot.mesh.geometry = new THREE.SphereGeometry(1, 24, 24, s.i * w * 2 * Math.PI, w * 2 * Math.PI, s.j * h * Math.PI, h * Math.PI);
    slot.mesh.scale.setScalar({ island: 1.0004, area: 1.0007, street: 1.001 }[s.lod]);
    Object.assign(slot, { key: name(s), used: round, pics: nightPic ? [dayPic, nightPic] : [dayPic] });
  }
  async function fetch(s: Square, sharp: Sharp, changed: () => void) {
    const key = name(s);
    coming.add(key);
    try {
      const got = await sharp.get(s);
      const pics = got && await Promise.all([drawable(got.day, THREE.SRGBColorSpace), got.night && drawable(got.night, THREE.NoColorSpace)]);
      if (!pics || gone) { for (const x of pics ?? []) if (x) x.dispose(); return; }
      for (const x of pics) if (x) x.wrapS = THREE.ClampToEdgeWrapping;
      put(s, pics[0], pics[1]);
    } catch (e) { broken.add(key); setTimeout(() => broken.delete(key), 30_000); console.warn('globe:', (e as Error).message); } finally { coming.delete(key); if (!gone) changed(); }
  }

  // the air: a thin glow outside the edge, bright on the sunny side
  const air = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const rim = max(dot(normal, look).negate(), 0); // 0 at the shell's edge, larger towards the Earth
  air.colorNode = vec3(0.35, 0.62, 1).mul(smoothstep(0, 0.42, rim).pow(2)).mul(sunny.mul(0.95).add(0.08));
  add(new THREE.SphereGeometry(1.07, 64, 48), air);

  const stars = new THREE.BufferGeometry();
  const spots: number[] = [];
  for (let i = 0; i < 1400; i++) { // spread evenly, the same every time
    const y = 1 - (2 * (i + 0.5)) / 1400;
    const a = i * 2.399963 + Math.sin(i * 12.9898) * 0.9;
    const r = Math.sqrt(1 - y * y);
    spots.push(Math.cos(a) * r * 30, (y + Math.sin(i * 78.233) * 0.03) * 30, Math.sin(a) * r * 30);
  }
  stars.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  const starlight = new THREE.PointsNodeMaterial({ color: 0xaab4cc });
  made.push(stars, starlight);
  if (!shown) scene.add(new THREE.Points(stars, starlight));

  // Sun and moon stand beside the globe, on the side where they really are, but closer and bigger than life
  const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const out = uv().sub(0.5).length().mul(2);
  glow.colorNode = vec3(1, 0.93, 0.78).mul(smoothstep(0.24, 0.2, out)).add(vec3(1, 0.62, 0.28).mul(smoothstep(1, 0.1, out).pow(3)));
  const sun = add(new THREE.PlaneGeometry(1, 1), glow);
  const moonLight = uniform(new THREE.Vector3(0, 0, 1));
  const rock = new THREE.MeshBasicNodeMaterial();
  const grey = smoothstep(-0.25, 0.5, mx_noise_float(positionGeometry.mul(4))).mul(-0.38).add(0.82).add(mx_noise_float(positionGeometry.mul(14)).mul(0.08));
  rock.colorNode = vec3(1, 0.98, 0.94).mul(grey).mul(smoothstep(-0.04, 0.2, dot(normalize(positionGeometry), moonLight)).mul(0.97).add(0.03));
  const moon = add(new THREE.SphereGeometry(0.5, 40, 28), rock);

  sun.visible = moon.visible = !shown;

  const pins = new THREE.Group();
  const dot3 = new THREE.SphereGeometry(1, 16, 12);
  const teal = new THREE.MeshBasicNodeMaterial({ color: 0x5ee6c8 });
  const amber = new THREE.MeshBasicNodeMaterial({ color: 0xffb86b });
  made.push(dot3, teal, amber);
  scene.add(pins);

  const north = new THREE.Vector3(0, 1, 0);
  const [n, up, side, p] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  // a body's place on the screen, -1 to 1, between the edge of the globe and the edge of the screen
  function beside(body: Spot, v: GlobeView, size: number, mesh: THREE.Mesh) {
    vector(body, p).transformDirection(camera.matrixWorldInverse);
    const [x, y] = [p.x, p.y];
    const len = Math.hypot(x, y) || 1;
    const half = Math.tan((camera.fov / 2) * rad);
    const limb = Math.tan(Math.asin(1 / (1 + v.distance))) / half; // of half the screen's height
    const far = Math.acos(Math.min(1, Math.max(-1, -p.z))) / Math.PI; // 0 straight behind the Earth, 1 behind us
    const reach = (room: number) => Math.max(limb * 1.02, Math.min(limb * (1.12 + far * 0.6), room));
    const deep = v.distance + 2.5;
    const [sx, sy] = [(x / len) * reach(camera.aspect * 0.86), (y / len) * reach(0.6)];
    mesh.position.set(sx * half * deep, sy * half * deep, -deep).applyMatrix4(camera.matrixWorld);
    mesh.quaternion.copy(camera.quaternion);
    mesh.scale.setScalar(size * half * deep * Math.min(1, camera.aspect * 1.6));
    return [sx, sy] as const;
  }

  return {
    scene, camera,
    pins(list: Pin[]) {
      pins.clear();
      for (const s of list) {
        const mesh = new THREE.Mesh(dot3, s.home ? amber : teal);
        mesh.position.copy(vector(s));
        pins.add(mesh);
      }
    },
    place(v: GlobeView, now: number) {
      vector(v, n);
      side.crossVectors(north, n).normalize();
      up.crossVectors(n, side);
      camera.up.copy(up).applyAxisAngle(n, v.turn);
      camera.position.copy(n).multiplyScalar(1 + v.distance);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      eye.value.copy(camera.position);
      cloudy.value = Math.min(1, Math.max(0, (v.distance - 0.2) / 1));
      drift.value = (now / (shown ? 1_200_000 : 518_400_000)) % 1; // round in six days, or in twenty minutes where they are all that moves
      if (shown) { // the light comes from the upper left, wherever on the Earth this is
        toSun.value.copy(n).multiplyScalar(0.8).addScaledVector(side, -0.45).addScaledVector(up, 0.4).normalize();
        return;
      }
      const [s, m] = [sunAt(now), moonAt(now)];
      vector(s, toSun.value);
      const a = beside(s, v, 0.62, sun);
      const b = beside(m, v, 0.1, moon);
      // the bright side of the moon faces the sun, as wide as the real phase
      const facing = 2 * litPart(s, m) - 1;
      const away = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      const across = Math.sqrt(1 - Math.min(1, facing * facing));
      moonLight.value.set(((a[0] - b[0]) / away) * across, ((a[1] - b[1]) / away) * across, facing);
      for (const c of pins.children) c.scale.setScalar(0.0055 * Math.min(4, v.distance));
    },
    // Shows the sharp squares under this view, and fetches those that are missing, two at a time and the middle first
    sharpen(v: GlobeView, sharp: Sharp, changed: () => void) {
      if (v.distance > 1) { for (const x of slots) x.mesh.visible = false; return; }
      if (!opened) { opened = true; void sharp.open().then(changed, () => { setTimeout(() => { opened = false; }, 30_000); }); return; }
      round++;
      const want = squares(v, v.distance, camera.aspect, sharp.has);
      const keys = new Set(want.map(name));
      for (const x of slots) if (keys.has(x.key)) x.used = round;
      // the ones from before stay until all the new ones are there
      const all = want.every((s) => slots.some((x) => x.key === name(s)) || broken.has(name(s)));
      for (const x of slots) x.mesh.visible = keys.has(x.key) || !all;
      for (const s of want) if (coming.size < 2 && !coming.has(name(s)) && !broken.has(name(s)) && !slots.some((x) => x.key === name(s))) void fetch(s, sharp, changed);
    },
    dispose() { gone = true; for (const x of made) x.dispose(); for (const x of slots) { x.mesh.geometry.dispose(); for (const t of x.pics) t.dispose(); } },
  };
}
export type Globe = Awaited<ReturnType<typeof makeGlobe>>;
