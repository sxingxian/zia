// The Earth from space, with the real day and night, sun and moon. Earth pictures: NASA (public domain).
// Units: 1 is the Earth's radius.
import { Asset } from 'expo-asset';
import * as THREE from 'three/webgpu';
import { dot, float, luminance, max, mix, mx_noise_float, normalize, positionGeometry, positionWorld, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import { bytes } from './bytes';
import type { Pin } from './scene.ts';
import { litPart, moonAt, sunAt, type Spot } from './sky.ts';

export type GlobeView = Spot & { distance: number; turn: number }; // distance from the ground
export const NEAR = 0.6;
export const FAR = 9;
// from where the whole globe fits a screen this wide, with room for the sun and the moon
export const whole = (aspect: number) => 1 / Math.sin(Math.atan(Math.tan(Math.PI / 8) * Math.min(1, aspect) * 0.76)) - 1;

const rad = Math.PI / 180;
// how three.js wraps a picture around a sphere
const vector = ({ lon, lat }: Spot, out = new THREE.Vector3()) =>
  out.set(Math.cos(lat * rad) * Math.cos(lon * rad), Math.sin(lat * rad), -Math.cos(lat * rad) * Math.sin(lon * rad));

async function picture(asset: number, colorSpace: THREE.ColorSpace) {
  const a = Asset.fromModule(asset);
  // In an Android build a picture counts as downloaded but only has a name, no file: have it copied out to one
  if (!a.localUri?.startsWith('file:')) a.downloaded = false;
  await a.downloadAsync();
  const image = await createImageBitmap(await bytes(a.localUri ?? a.uri), { colorSpaceConversion: 'none' });
  const t = new THREE.Texture(image);
  t.flipY = false; // the sphere below has its picture the right way up for that
  t.colorSpace = colorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export async function makeGlobe() {
  const [day, lights] = await Promise.all([
    picture(require('../../assets/map/earth.webp') as number, THREE.SRGBColorSpace),
    picture(require('../../assets/map/earth-lights.webp') as number, THREE.NoColorSpace),
  ]);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03050c);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 40);
  const toSun = uniform(new THREE.Vector3(1, 0, 0));
  const made: { dispose(): void }[] = [day, lights];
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

  const ground = new THREE.MeshBasicNodeMaterial();
  const at = uv();
  const pic = texture(day, at.setY(at.y.oneMinus())).rgb;
  const map = mix(vec3(luminance(pic)), pic, 0.8).add(0.012); // softer than the satellite's colours
  const lamps = texture(lights, at.setY(at.y.oneMinus())).r;
  const edge = float(1).sub(max(dot(normal, look), 0)).pow(3);
  const lit = map.mul(1.5).mul(mix(0.35, 1, max(dot(normal, toSun), 0)));
  const night = map.mul(vec3(0.13, 0.17, 0.28)).add(vec3(1, 0.68, 0.36).mul(lamps).mul(2.4));
  ground.colorNode = mix(night, lit, sunny).add(vec3(0.3, 0.58, 1).mul(edge).mul(sunny.mul(0.85).add(0.1)));
  add(new THREE.SphereGeometry(1, 96, 64), ground);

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
  scene.add(new THREE.Points(stars, starlight));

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
    dispose() { for (const x of made) x.dispose(); },
  };
}
export type Globe = Awaited<ReturnType<typeof makeGlobe>>;
