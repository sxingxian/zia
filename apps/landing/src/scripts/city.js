// The piece of Singapore behind the page: Zia's own map, drawn live. Loaded only once the page itself is there.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Group, Mesh, MeshBasicMaterial,
  PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import near from '../assets/near.bin.gz?url';
import far from '../assets/far.bin.gz?url';

// ---------- the file, see scripts/bake-city.mjs ----------
async function read(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  let b = new Uint8Array(await r.arrayBuffer());
  // some servers unpack .gz by themselves
  if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const head = new DataView(b.buffer);
  if (head.getUint32(0) !== 0x5a494143) throw new Error('not a city');
  const n = head.getUint32(4, true), m = head.getUint32(8, true);
  let o = 12;
  const pos = new Int16Array(n * 3), index = new Uint32Array(m);
  for (let d = 0; d < 3; d++, o += n * 3) {
    for (let k = 0, at = 0; k < n; k++) {
      const z = b[o + k] | (b[o + n + k] << 8) | (b[o + 2 * n + k] << 16);
      pos[k * 3 + d] = at += (z >>> 1) ^ -(z & 1);
    }
  }
  const look = new Uint8Array(n * 2);
  for (let k = 0; k < n; k++) { look[k * 2] = b[o + k]; look[k * 2 + 1] = b[o + n + k]; }
  o += n * 2;
  for (let k = 0, high = 0; k < m; k++) {
    const s = b[o + k] | (b[o + m + k] << 8) | (b[o + 2 * m + k] << 16);
    index[k] = high - s;
    if (!s) high++;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('look', new BufferAttribute(look, 2));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

// ---------- how it looks ----------
const vertexShader = /* glsl */ `
attribute vec2 look;
uniform float uGrow;
varying vec3 vAt; varying float vKind, vTone, vUp;
void main() {
  vec3 p = position * 0.2;
  float d = length(p.xz);
  float k = clamp((uGrow - d) / 420.0, 0.0, 1.0);
  k = 1.0 - pow(1.0 - k, 3.0); // houses rise out of the ground as the wave passes
  vUp = k;
  if (look.x > 4.5) p.y *= k;
  vAt = p; vKind = look.x; vTone = look.y / 255.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const fragmentShader = /* glsl */ `
uniform float uNight, uGrow, uTime, uAlarm; uniform vec3 uHaze, uSun; uniform vec2 uAlarmAt; uniform float uFog;
varying vec3 vAt; varying float vKind, vTone, vUp;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// 1 inside [a, b] of each turn; too far to tell apart it becomes the average, so nothing flickers
float band(float x, float a, float b) {
  float w = max(fwidth(x), 0.001), d = abs(fract(x) - (a + b) * 0.5) - (b - a) * 0.5;
  return mix(1.0 - smoothstep(-w, w, d), b - a, smoothstep(0.35, 0.9, w));
}
void main() {
  if (vUp < 0.002) discard;
  vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt)));
  if (dot(n, cameraPosition - vAt) < 0.0) n = -n;
  float sun = max(dot(n, uSun), 0.0), far = distance(cameraPosition, vAt);
  vec3 day, dark, lit = vec3(0.0);
  if (vKind < 0.5)      { day = vec3(0.90, 0.885, 0.85); dark = vec3(0.060, 0.072, 0.135); }
  else if (vKind < 1.5) { day = vec3(0.62, 0.80, 0.58);  dark = vec3(0.025, 0.150, 0.130); }
  else if (vKind < 2.5) {
    float a = sin(vAt.x * 0.047 + sin(vAt.z * 0.11) * 1.9 + uTime * 0.5) * sin(vAt.z * 0.23 + sin(vAt.x * 0.071) * 1.6 - uTime * 0.6) * (0.75 + 0.25 * sin(vAt.x * 0.013 - vAt.z * 0.017));
    float s = smoothstep(0.45, 1.0, a) * smoothstep(2600.0, 300.0, far);
    day = vec3(0.42, 0.78, 0.80) + s * 0.10; dark = vec3(0.020, 0.105, 0.165); lit = vec3(0.12, 0.55, 0.52) * s * 0.7;
  }
  else if (vKind < 3.5) { day = vec3(0.985); dark = vec3(0.055, 0.062, 0.105); lit = vec3(1.0, 0.60, 0.25) * 0.10; }
  else if (vKind < 4.5) { day = vec3(1.0);   dark = vec3(0.09, 0.075, 0.095);  lit = vec3(1.0, 0.62, 0.28) * 0.78; }
  else {
    float t = 0.90 + vTone * 0.14;
    day = vec3(t, t * 0.985, t * 0.955); dark = vec3(0.090, 0.112, 0.200);
    if (vKind > 5.5 && vKind < 6.5) day = mix(day, vec3(0.94, 0.58, 0.42), 0.75);
    if (vKind > 6.5 && vKind < 8.5) {
      vec3 side = normalize(cross(n, vec3(0.0, 1.0, 0.0)) + 1e-5);
      float glass = step(vKind, 7.5), along = dot(vAt, side) / mix(4.2, 3.4, glass), up = vAt.y / 3.9;
      float pane = band(along, 0.14, 0.86) * band(up, 0.2, 0.86);
      day = mix(day, mix(vec3(0.80, 0.86, 0.88), vec3(0.52, 0.80, 0.82), glass), pane * mix(0.55, 0.8, glass));
      vec2 room = vec2(floor(along) + floor(n.x * 7.0) * 31.0, floor(up));
      float h = hash(room), near = 1.0 - smoothstep(0.35, 0.9, max(fwidth(along), fwidth(up)));
      float on = mix(0.15, step(0.70, h), near);
      vec3 lamp = mix(vec3(1.0, 0.72, 0.40), vec3(0.45, 0.95, 0.85), step(0.93, h) * near + 0.12 * glass);
      lit = lamp * pane * on * 1.25;
      lit += vec3(0.10, 0.62, 0.56) * exp(-vAt.y / 14.0) * 0.55; // the streets shine up the walls
    }
    if (vKind > 8.5) lit = vec3(1.0, 0.75, 0.4);
    lit += vec3(0.16, 0.75, 0.68) * step(vKind, 6.5) * smoothstep(70.0, 230.0, vAt.y) * 0.40; // tall roofs catch the glow
  }
  float shade = 0.70 + 0.30 * sun + 0.04 * n.y;
  vec3 c = mix(day * shade, dark * (0.75 + 0.7 * sun) + lit, uNight);
  // the edge of the wave that builds the city
  float wave = 1.0 - smoothstep(0.0, 110.0, abs(uGrow - length(vAt.xz) - 60.0));
  c += mix(vec3(0.0, 0.40, 0.34), vec3(0.30, 0.95, 0.82), uNight) * wave * (vKind > 4.5 ? 0.9 : 0.4);
  // an SOS runs through the streets
  float a = distance(vAt.xz, uAlarmAt);
  float ring = exp(-pow((a - fract(uTime * 0.42) * 900.0) / 38.0, 2.0)) * (1.0 - fract(uTime * 0.42)) + exp(-a / 90.0) * 0.55;
  c = mix(c, vec3(1.0, 0.20, 0.22), clamp(ring * uAlarm, 0.0, 0.9));
  float fog = 1.0 - exp(-pow(far / uFog, 2.2));
  gl_FragColor = vec4(mix(c, uHaze, clamp(fog, 0.0, 1.0)), 1.0);
}`;

// the page's own colour above, and the haze of the city where the sky meets it
const skyShader = {
  vertexShader: 'varying vec3 vTo; void main() { vTo = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); }',
  fragmentShader: 'uniform vec3 uSky, uHaze; varying vec3 vTo; void main() { gl_FragColor = vec4(mix(uHaze, uSky, smoothstep(-0.02, 0.17, normalize(vTo).y)), 1.0); }',
};

const wayShader = {
  vertexShader: 'varying float vAlong; void main() { vAlong = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uTo, uShow, uTime; varying float vAlong;
void main() { if (vAlong > uTo || uShow < 0.01) discard;
  float run = smoothstep(0.75, 1.0, fract(vAlong * 7.0 - uTime * 0.6));
  gl_FragColor = vec4(mix(uColor, vec3(1.0), run * 0.55), uShow); }`,
};

const shown = (hex) => new Color(hex).convertLinearToSRGB(); // three.js takes a colour apart for its own sums; ours are already done
const SKY = { day: shown('#F7F5F1'), night: shown('#0C0D16') }; // the page's own background
const HAZE = { day: shown('#DDF1EE'), night: shown('#17424F') };

export { Vector3 };
export class City {
  static async open(canvas, { wide }) {
    const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
    try {
      const city = new City(gl, await read(near));
      if (wide) read(far).then((g) => city.add(g)).catch(() => {}); // it also stands without
      return city;
    } catch (e) { gl.dispose(); throw e; }
  }

  constructor(gl, middle) {
    this.gl = gl;
    gl.outputColorSpace = 'srgb-linear'; // the colours above are already what the screen shows
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(38, 1, 8, 9000);
    this.u = {
      uGrow: { value: 0 }, uTime: { value: 0 }, uNight: { value: 1 }, uAlarm: { value: 0 }, uAlarmAt: { value: new Vector2() },
      uSky: { value: new Color() }, uHaze: { value: new Color() }, uSun: { value: new Vector3(-0.5, 0.75, 0.42).normalize() }, uFog: { value: 3000 },
    };
    this.material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.u, side: 2 });
    const sky = new Mesh(new SphereGeometry(5000, 24, 12), new ShaderMaterial({ ...skyShader, uniforms: this.u, side: 1, depthWrite: false }));
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.scene.add(sky);
    this.ways = new Group();
    this.scene.add(this.ways);
    this.add(middle);
    this.size = [1, 1];
    this.shift = [0, 0];
  }

  add(g) { const m = new Mesh(g, this.material); m.frustumCulled = false; this.scene.add(m); }

  // a glowing line over the streets: points are [x, z] in metres from the middle, z to the south
  way(points, color, thick = 5) {
    const curve = new CatmullRomCurve3(points.map(([x, z, y = 7]) => new Vector3(x, y, z)), false, 'catmullrom', 0.08);
    const uniforms = { uColor: { value: shown(color) }, uTo: { value: 0 }, uShow: { value: 0 }, uTime: this.u.uTime };
    const mesh = new Mesh(new TubeGeometry(curve, points.length * 14, thick, 6), new ShaderMaterial({ ...wayShader, uniforms, transparent: true }));
    this.ways.add(mesh);
    return { curve, to: uniforms.uTo, show: uniforms.uShow };
  }

  bus(color) {
    const g = new Group(), box = (x, y, z, c, up) => { const m = new Mesh(new BoxGeometry(x, y, z), new MeshBasicMaterial({ color: shown(c) })); m.position.y = up; g.add(m); return m; };
    box(13, 15, 40, color, 10); box(13.6, 5, 37, '#FFF3D6', 13); box(13.4, 1.5, 40.4, '#FFFFFF', 18.2);
    g.visible = false;
    this.scene.add(g);
    return g;
  }

  resize(w, h, dpr) {
    this.size = [w, h];
    this.gl.setPixelRatio(dpr);
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
  }

  night(k) { this.u.uNight.value = k; this.u.uSky.value.copy(SKY.day).lerp(SKY.night, k); this.u.uHaze.value.copy(HAZE.day).lerp(HAZE.night, k); }

  look(from, to, shift = [0, 0]) {
    const [w, h] = this.size;
    this.camera.position.copy(from);
    this.camera.lookAt(to);
    this.camera.setViewOffset(w, h, -shift[0] * w, -shift[1] * h, w, h); // moves the middle of the picture beside the words
    this.camera.updateMatrixWorld();
  }

  // where a spot is on the screen, for the pins, which are ordinary elements
  spot(v, out) {
    out.copy(v).project(this.camera);
    out.x = (out.x + 1) / 2 * this.size[0]; out.y = (1 - out.y) / 2 * this.size[1];
    return out;
  }

  draw() { this.gl.render(this.scene, this.camera); }
}
