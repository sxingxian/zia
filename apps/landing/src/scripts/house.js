// The house behind the page: rooms made and lit in Blender (scripts/house.py), and what moves in them. Loaded after the words.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, Mesh, PerspectiveCamera,
  Plane, PlaneGeometry, Raycaster, Scene, ShaderMaterial, SphereGeometry, TextureLoader, Vector2, Vector3, WebGLRenderer,
} from 'three';
import houseFile from '../assets/house.bin.gz?url';
import dayLight from '../assets/house-day.webp';
import nightLight from '../assets/house-night.webp';
import { town } from './town.js';

export const FLOOR = 3.2; // metres from one floor to the next
export { Vector3 };

// ---------- the file, see scripts/house.py ----------
async function open(url, name) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  let b = new Uint8Array(await r.arrayBuffer());
  // some servers unpack .gz by themselves
  if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const head = new DataView(b.buffer), n = head.getUint32(4, true), m = head.getUint32(8, true);
  if (String.fromCharCode(...b.subarray(0, 4)) !== name) throw new Error(`not ${name}`);
  let o = 12;
  const three = (k, size) => b[o + k] | (b[o + size + k] << 8) | (b[o + 2 * size + k] << 16);
  const g = new BufferGeometry();
  return {
    // numbers kept as steps from the one before
    steps(to, attribute, normal = false) {
      const wide = to.length / n;
      for (let d = 0; d < wide; d++, o += n * 3) for (let k = 0, at = 0; k < n; k++) { const z = three(k, n); to[k * wide + d] = at += (z >>> 1) ^ -(z & 1); }
      g.setAttribute(attribute, new BufferAttribute(to, wide, normal));
    },
    bytes(wide, attribute, normal = false) {
      const to = new Uint8Array(n * wide);
      for (let d = 0; d < wide; d++, o += n) for (let k = 0; k < n; k++) to[k * wide + d] = b[o + k];
      g.setAttribute(attribute, new BufferAttribute(to, wide, normal));
    },
    done() {
      const index = new Uint32Array(m);
      for (let k = 0, high = 0; k < m; k++) { const s = three(k, m); index[k] = high - s; if (!s) high++; }
      g.setIndex(new BufferAttribute(index, 1));
      return g;
    },
    n,
  };
}
async function readHouse() {
  const f = await open(houseFile, 'ZIAH');
  f.steps(new Int16Array(f.n * 3), 'position');
  f.steps(new Uint16Array(f.n * 2), 'uv', true);
  f.bytes(4, 'tint', true);
  return f.done();
}

// ---------- light ----------
// every floor has a lamp of its own; ends the way a photo does, without burnt-out whites
const shared = /* glsl */ `
uniform float uNight, uLamp[7], uAlarm, uTime;
float lamp(float y) { return uLamp[int(clamp(floor(y / 3.2), 0.0, 6.0))]; }
vec3 finish(vec3 c, float y) {
  float beat = 0.5 + 0.5 * sin(uTime * 7.0 - y * 0.9);
  c = mix(c, vec3(1.25, 0.16, 0.17) * (dot(c, vec3(0.35, 0.5, 0.15)) * 1.5 + 0.03), uAlarm * (0.25 + 0.6 * beat));
  c = mix(c, 0.62 + 0.38 * (1.0 - exp(-(c - 0.62) / 0.38)), step(0.62, c));
  return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}`;
const houseShader = {
  vertexShader: 'attribute vec4 tint; varying vec4 vTint; varying vec2 vUv; varying vec3 vAt; void main() { vTint = tint; vUv = uv; vAt = position * 0.0008; gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt, 1.0); }',
  fragmentShader: /* glsl */ `${shared}
uniform sampler2D uDay, uDark; varying vec4 vTint; varying vec2 vUv; varying vec3 vAt;
void main() {
  vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt)));
  float on = lamp(vAt.y + (n.y < -0.7 ? -0.1 : 0.22)); // a ceiling is lit from the room below it
  vec3 day = texture2D(uDay, vUv).rgb, dark = texture2D(uDark, vUv).rgb, c = pow(vTint.rgb, vec3(2.2));
  day *= day * 4.0; dark *= dark * 4.0;
  vec3 light = mix(day * mix(0.86, 1.0, on) + dark * on * 0.3, dark * mix(0.4, 1.2, on), uNight);
  gl_FragColor = vec4(finish(mix(c * light, c * mix(0.75, 1.0 + on, uNight), vTint.a), vAt.y), 1.0);
}`,
};
// what moves has no light picture, so it gets a plain lamp from above
const thingShader = {
  vertexShader: `varying vec3 vN, vAt; varying vec2 vUv; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
  fragmentShader: /* glsl */ `${shared}
uniform vec3 uColor; uniform sampler2D uMap; uniform float uHasMap, uShow, uGlow; varying vec3 vN, vAt; varying vec2 vUv;
void main() {
  vec4 t = mix(vec4(uColor, 1.0), texture2D(uMap, vUv), uHasMap);
  if (t.a < 0.4) discard;
  float up = 0.62 + 0.38 * dot(normalize(gl_FrontFacing ? vN : -vN), normalize(vec3(0.35, 0.8, 0.5)));
  float on = lamp(vAt.y + 0.22);
  vec3 light = mix(vec3(1.0, 0.98, 0.95) * mix(0.95, 1.08, on), mix(vec3(0.26, 0.3, 0.44), vec3(1.08, 0.98, 0.86), on), uNight) * up;
  light = mix(light, vec3(1.0), uGlow);
  gl_FragColor = vec4(finish(pow(t.rgb, vec3(2.2)) * light, vAt.y), t.a * uShow);
}`,
};
// the town on the table
const cityShader = {
  vertexShader: 'attribute float kind; varying vec3 vAt; varying float vKind; void main() { vAt = position; vKind = kind; gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt * vec3(1.0, 1.7, 1.0), 1.0); }',
  fragmentShader: /* glsl */ `uniform float uNight, uAlarm; uniform vec3 uSun; varying vec3 vAt; varying float vKind;
void main() {
  float d = length(vAt.xz); if (d > 1230.0) discard;
  vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt))); if (n.y < 0.0) n = -n;
  float s = 0.62 + 0.38 * max(dot(n, uSun), 0.0);
  vec3 c = vKind < 0.5 ? vec3(0.09, 0.27, 0.31) : vKind < 1.5 ? vec3(0.10, 0.42, 0.33) : vKind < 2.5 ? vec3(0.03, 0.15, 0.22) : vKind < 3.5 ? vec3(0.2, 0.42, 0.45) : vKind < 4.5 ? vec3(1.0, 0.72, 0.42)
    : mix(vec3(0.22, 0.66, 0.6), vec3(0.8, 1.0, 0.95), clamp(vAt.y / 260.0, 0.0, 1.0)) * s;
  c = mix(c, vec3(1.0, 0.25, 0.25) * dot(c, vec3(0.5)), uAlarm * 0.7);
  gl_FragColor = vec4(c + vec3(0.2, 0.75, 0.65) * smoothstep(1190.0, 1226.0, d), 1.0);
}`,
};

const plain = (hex) => new Color(hex).convertLinearToSRGB(); // three.js takes a colour apart for its own sums; ours do that themselves
const sheet = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new CanvasTexture(c); t.anisotropy = 4; t.colorSpace = ''; return t; };
const font = (weight, size) => `${weight} ${size}px 'Plus Jakarta Sans', system-ui, sans-serif`;

export class House {
  static async open(canvas) {
    const gl = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    try {
      const load = (i) => new TextureLoader().loadAsync(i.src).then((t) => { t.colorSpace = ''; t.flipY = false; t.anisotropy = 4; return t; });
      const [body, day, dark] = await Promise.all([readHouse(), load(dayLight), load(nightLight)]);
      return new House(gl, body, day, dark);
    } catch (e) { gl.dispose(); throw e; }
  }

  constructor(gl, body, day, dark) {
    this.gl = gl;
    gl.outputColorSpace = 'srgb-linear'; // the shaders above end with what the screen shows
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(26, 1, 1, 160);
    this.u = { uNight: { value: 0 }, uLamp: { value: [0, 0, 0, 0, 0, 0, 0] }, uAlarm: { value: 0 }, uTime: { value: 0 }, uDay: { value: day }, uDark: { value: dark }, uSun: { value: new Vector3(-0.5, 0.75, 0.42).normalize() } };
    const m = new Mesh(body, new ShaderMaterial({ ...houseShader, uniforms: this.u }));
    m.frustumCulled = false;
    this.scene.add(m);
    this.ray = new Raycaster();
    this.size = [1, 1];
    this.pals = {};
    this.#lift();
    this.#fridge();
    this.#week();
    this.#button();
    this.#bus();
    this.#clouds();
    this.table = new Group();
    this.table.position.set(0.2, 5 * FLOOR + 0.66, 0.1);
    this.scene.add(this.table);
    const t = this.add(this.table, town(), new ShaderMaterial({ ...cityShader, uniforms: this.u, side: DoubleSide }));
    t.scale.setScalar(1.46 / 1230); t.frustumCulled = false;
    this.#photos();
  }

  paint(color, more = {}) {
    const { map = null, glow = 0, show = 1, ...rest } = more;
    return new ShaderMaterial({ ...thingShader, transparent: show < 1, ...rest, uniforms: { ...this.u, uColor: { value: plain(color) }, uMap: { value: map }, uHasMap: { value: map ? 1 : 0 }, uShow: { value: show }, uGlow: { value: glow } } });
  }
  add(to, geometry, material, x = 0, y = 0, z = 0) { const m = new Mesh(geometry, material); m.position.set(x, y, z); to.add(m); return m; }

  // ---------- somebody: a token with a pal on it ----------
  pal(id, src) {
    const g = new Group(), tilt = new Group(), map = sheet(256, 256, () => {});
    const rim = this.add(tilt, new CylinderGeometry(0.4, 0.4, 0.13, 40), this.paint(id === 'you' ? '#5EE6C8' : '#FFFFFF'), 0, 0.46, 0);
    rim.rotation.x = Math.PI / 2;
    const face = this.add(tilt, new PlaneGeometry(0.7, 0.7), this.paint('#fff', { map, glow: 0.25 }), 0, 0.46, 0.069);
    this.add(tilt, new CylinderGeometry(0.2, 0.25, 0.09, 28), rim.material, 0, 0.045, 0);
    const shade = this.add(g, new PlaneGeometry(1.1, 1.1), new ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 vUv; void main() { gl_FragColor = vec4(0.05, 0.04, 0.12, 0.42 * smoothstep(0.5, 0.1, length(vUv))); }' }), 0, 0.012, 0);
    shade.rotation.x = -Math.PI / 2;
    g.add(tilt);
    this.scene.add(g);
    const pal = { g, tilt, shade, face, wear: (url) => { const i = new Image(); i.onload = () => { const c = map.image.getContext('2d'); c.clearRect(0, 0, 256, 256); c.drawImage(i, 0, 0, 256, 256); map.needsUpdate = true; this.changed?.(); }; i.src = url; } };
    pal.wear(src);
    return (this.pals[id] = pal);
  }
  // `up` is how high it is in a hop
  place(id, at, up = 0, size = 1) {
    const p = this.pals[id];
    p.g.position.copy(at); p.g.scale.setScalar(size); p.g.visible = size > 0.02;
    p.tilt.position.y = up; p.shade.material.opacity = 1; p.shade.scale.setScalar(1 - Math.min(0.6, up * 0.5));
    p.tilt.rotation.y = Math.atan2(this.camera.position.x - at.x, this.camera.position.z - at.z);
  }

  #lift() {
    const g = (this.cab = new Group()), glass = this.paint('#BFF5EA', { show: 0.2, glow: 0.6, depthWrite: false, side: DoubleSide }), bar = this.paint('#5EE6C8', { glow: 0.55 });
    this.add(g, new BoxGeometry(1.2, 0.08, 1.26), this.paint('#F6F1E7'), 0, 0, 0);
    this.add(g, new BoxGeometry(1.2, 0.09, 1.26), this.paint('#FFF3D6', { glow: 0.8 }), 0, 2.2, 0);
    for (const x of [-0.57, 0.57]) for (const z of [-0.6, 0.6]) this.add(g, new BoxGeometry(0.06, 2.2, 0.06), bar, x, 1.1, z);
    this.add(g, new BoxGeometry(1.14, 2.12, 1.2), glass, 0, 1.1, 0);
    g.position.set(-3.84, 0, 0.3);
    this.scene.add(g);
  }

  // ---------- the kitchen: notes one can move ----------
  #fridge() {
    this.notes = [
      ['#FFE98A', -1.6, 1.72, 0.06, (c) => { c.font = font(800, 40); c.fillText('Shopping', 24, 62); c.font = font(600, 36); c.fillText('Milk', 24, 118); c.fillText('Bread', 24, 168); c.fillText('Jam!!', 24, 218); c.fillRect(20, 105, 86, 5); }],
      ['#FFC9DD', -1.14, 1.8, -0.08, (c) => { c.font = font(600, 38); c.fillText('Love you', 32, 74); c.fillText('Mum', 32, 120); c.strokeStyle = '#C8262A'; c.lineWidth = 10; c.lineCap = 'round'; c.beginPath(); c.moveTo(164, 222); c.bezierCurveTo(70, 170, 110, 118, 160, 156); c.bezierCurveTo(206, 112, 250, 172, 164, 222); c.stroke(); }],
      ['#BFE3FF', -1.56, 1.22, -0.05, (c) => { c.font = font(600, 36); c.fillText('Football', 24, 76); c.fillText('boots: size', 24, 124); c.fillText('6 now', 24, 172); }],
      ['#C6F3D3', -1.16, 1.28, 0.07, (c) => { c.font = font(600, 34); c.fillText('Coffee at the', 24, 70); c.fillText('park, Sunday', 24, 114); c.fillText('8am?', 24, 158); c.font = font(800, 34); c.fillText('Grandpa', 24, 216); }],
    ].map(([color, x, y, turn, write], i) => {
      const map = sheet(256, 256, (c, w, h) => { c.fillStyle = color; c.beginPath(); c.roundRect(2, 2, w - 4, h - 4, [8, 8, 54, 8]); c.fill(); c.fillStyle = '#15161D'; write(c); });
      const n = this.add(this.scene, new PlaneGeometry(0.44, 0.44), this.paint(color, { map }), x, 3 * FLOOR + y, -1.165 + i * 0.006);
      n.rotation.z = turn; n.userData = { turn, grow: 1 };
      return n;
    });
  }

  // ---------- the bedroom: the week on the wall ----------
  #week() {
    const map = sheet(1408, 760, (c, w, h) => {
      c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, w, h); c.fillStyle = '#15161D'; c.font = font(800, 72); c.fillText('This week', 52, 104);
      const wide = (w - 104) / 7, events = [[0, 0, 'Dentist', '#FFC9DD', 1], [1, 1, 'Football', '#FFD9AE', 1], [2, 0, 'Dinner at Grandpa’s', '#C6F3D3', 2], [4, 1, 'Maths test', '#BFE3FF', 1], [5, 0, 'Beach!', '#FFE98A', 2], [3, 2, 'Bring the cake', '#C6F3D3', 2], [5, 2, 'Laundry', '#E6DDF7', 1]];
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => {
        const x = 52 + i * wide;
        if (i === 2) { c.fillStyle = '#0B7A67'; c.beginPath(); c.roundRect(x + 4, 140, wide - 12, 74, 20); c.fill(); }
        c.fillStyle = i === 2 ? '#FFFFFF' : '#4F5260'; c.font = font(800, 38); c.fillText(`${d} ${i + 11}`, x + 16, 190);
        c.fillStyle = '#E8E3DA'; c.fillRect(x, 230, 3, h - 280);
      });
      for (const [d, row, words, color, days] of events) {
        c.fillStyle = color; c.beginPath(); c.roundRect(58 + d * wide, 250 + row * 154, wide * days - 14, 134, 20); c.fill(); c.fillStyle = '#15161D'; c.font = font(700, 32);
        const [a, ...rest] = days > 1 ? [words] : words.split(' ');
        c.fillText(a, 74 + d * wide, 304 + row * 154); c.fillText(rest.join(' '), 74 + d * wide, 344 + row * 154);
      }
    });
    this.add(this.scene, new PlaneGeometry(2.78, 1.5), this.paint('#fff', { map }), -0.05, 2 * FLOOR + 1.81, -1.9);
  }

  #button() {
    this.knob = this.add(this.scene, new CylinderGeometry(0.4, 0.44, 0.26, 48), this.paint('#E5262B', { glow: 0.3 }), 0.2, FLOOR + 1.03, 0.1);
    const map = sheet(256, 256, (c) => { c.fillStyle = '#E5262B'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#fff'; c.font = font(800, 92); c.textAlign = 'center'; c.fillText('SOS', 128, 162); });
    const top = this.add(this.knob, new CylinderGeometry(0.385, 0.385, 0.005, 48), this.paint('#fff', { map, glow: 0.4 }), 0, 0.133, 0);
    top.rotation.y = Math.PI / 2;
  }

  // ---------- the street ----------
  #bus() {
    const g = (this.bus = new Group()), red = this.paint('#F2735B'), glass = this.paint('#FFF0C8', { glow: 0.7 }), dark = this.paint('#2B3048');
    this.add(g, new BoxGeometry(3.7, 1.25, 1.35), red, 0, 0.92, 0); this.add(g, new BoxGeometry(3.6, 0.12, 1.25), this.paint('#FFFFFF'), 0, 1.6, 0);
    for (let i = 0; i < 4; i++) for (const z of [-0.68, 0.68]) this.add(g, new BoxGeometry(0.68, 0.52, 0.02), glass, -1.36 + i * 0.8, 1.13, z);
    this.add(g, new BoxGeometry(0.02, 0.62, 1.1), glass, 1.86, 1.08, 0);
    for (const x of [-1.15, 1.15]) for (const z of [-0.62, 0.62]) { const w = this.add(g, new CylinderGeometry(0.27, 0.27, 0.18, 24), dark, x, 0.27, z); w.rotation.x = Math.PI / 2; }
    for (const z of [-0.45, 0.45]) this.add(g, new BoxGeometry(0.03, 0.12, 0.2), this.paint('#FFFFFF', { glow: 1 }), 1.86, 0.55, z);
    g.position.set(-6, -0.08, 5.2);
    this.scene.add(g);
  }

  #clouds() {
    const white = this.paint('#FFFFFF', { glow: 0.35 }), ball = new SphereGeometry(1, 20, 14);
    this.clouds = [[-7.5, 16.5, -5, 1.1], [6.6, 12.2, -6, 1.3], [-7.2, 7.4, -7, 0.9], [7.4, 19.6, -7, 0.8]].map(([x, y, z, s]) => {
      const g = new Group();
      for (const [dx, dy, r] of [[0, 0, 0.8], [0.85, -0.12, 0.6], [-0.85, -0.14, 0.55], [0.35, 0.36, 0.55], [1.45, -0.28, 0.35], [-1.4, -0.3, 0.32]]) { const b = this.add(g, ball, white, dx, dy, 0); b.scale.set(r, r * 0.78, r * 0.8); }
      g.position.set(x, y, z); g.scale.setScalar(s); g.userData.x = x;
      this.scene.add(g);
      return g;
    });
  }

  // photos on stems over the map: drawn, of nowhere
  #photos() {
    const sky = (c, w, h, a, b) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, w, h); };
    const disc = (c, color, x, y, r) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    const shape = (c, color, ...p) => { c.fillStyle = color; c.beginPath(); p.forEach(([x, y]) => c.lineTo(x, y)); c.fill(); };
    const beach = (c, w, h) => { sky(c, w, h, '#FF9E80', '#FFE0A3'); disc(c, '#FFF6D8', 168, 88, 30); c.fillStyle = '#2E9CB0'; c.fillRect(0, 96, w, 44); c.fillStyle = '#F7D9A0'; c.fillRect(0, 134, w, 70); c.fillStyle = '#8A4B3A'; c.fillRect(82, 92, 5, 84); shape(c, '#E8504F', [28, 104], [84, 62], [142, 104]); shape(c, '#FFF6E9', [66, 104], [84, 62], [104, 104]); };
    const hills = (c, w, h) => { sky(c, w, h, '#7CC4F2', '#DDF4FB'); shape(c, '#6C8FB8', [-20, 160], [84, 38], [190, 160]); shape(c, '#FFFFFF', [60, 66], [84, 38], [109, 67], [92, 76], [82, 66], [72, 76]); shape(c, '#4F9F78', [80, 170], [190, 78], [300, 170]); c.fillStyle = '#3C8B62'; c.fillRect(0, 148, w, 60); shape(c, '#FFB347', [104, 172], [138, 124], [172, 172]); shape(c, '#7A4A1E', [128, 172], [138, 142], [148, 172]); };
    const cake = (c, w, h) => { sky(c, w, h, '#3A2350', '#7A3B62'); disc(c, 'rgb(255 200 120 / .35)', 135, 70, 76); c.fillStyle = '#FFF1E0'; c.beginPath(); c.roundRect(66, 104, 138, 66, 10); c.fill(); c.fillStyle = '#F2799B'; c.beginPath(); c.roundRect(66, 98, 138, 24, 10); c.fill(); ['#7FD1FF', '#FFE27A', '#8FE3B4'].forEach((f, i) => { c.fillStyle = f; c.fillRect(96 + i * 36, 62, 8, 38); disc(c, '#FFD27A', 100 + i * 36, 54, 8); }); };
    this.photos = [[beach, 0.62, -0.75, 0.62], [cake, 0.85, 0.45, 0.42], [hills, -0.8, 0.45, 0.5]].map(([draw, x, z, up]) => {
      const g = new Group();
      this.add(g, new BoxGeometry(0.012, up, 0.012), this.paint('#FFFFFF', { glow: 0.7 }), 0, up / 2, 0);
      this.add(g, new BoxGeometry(0.5, 0.42, 0.015), this.paint('#FFFFFF', { glow: 0.5 }), 0, up + 0.2, 0);
      this.add(g, new PlaneGeometry(0.45, 0.34), this.paint('#fff', { map: sheet(270, 204, draw), glow: 0.6 }), 0, up + 0.22, 0.009);
      g.position.set(x, 0, z);
      this.table.add(g);
      return g;
    });
  }

  // ---------- fingers ----------
  aim(x, y) { this.ray.setFromCamera(new Vector2((x / this.size[0]) * 2 - 1, 1 - (y / this.size[1]) * 2), this.camera); return this.ray; }
  onPlane(x, y, z) { return this.aim(x, y).ray.intersectPlane(new Plane(new Vector3(0, 0, 1), -z), new Vector3()); }
  hit(x, y) {
    const [a] = this.aim(x, y).intersectObjects([...this.notes, this.knob], false);
    if (a) return a.object;
    const p = this.onPlane(x, y, 0);
    return p && Math.abs(p.x) < 3 && p.y > -0.2 && p.y < 7 * FLOOR ? Math.floor((p.y + 0.2) / FLOOR) : null; // the number of a floor
  }

  resize(w, h, dpr) { this.size = [w, h]; this.gl.setPixelRatio(dpr); this.gl.setSize(w, h, false); this.camera.aspect = w / h; }

  // looks at a spot from a side, near enough that `wide` × `high` metres fill the given part of the screen: [middle x, middle y, width, height], 0 to 1
  look(to, side, above, wide, high, [px, py, pw, ph]) {
    const [w, h] = this.size, t = Math.tan((this.camera.fov * Math.PI) / 360);
    const far = Math.max(high / (2 * t * ph), wide / (2 * t * this.camera.aspect * pw));
    this.camera.position.set(to.x + Math.sin(side) * Math.cos(above) * far, to.y + Math.sin(above) * far, to.z + Math.cos(side) * Math.cos(above) * far);
    this.camera.lookAt(to);
    this.camera.setViewOffset(w, h, (0.5 - px) * w, (0.5 - py) * h, w, h);
    this.camera.updateMatrixWorld();
  }
  // where a spot is on the screen, for the words, which are ordinary elements
  spot(v, out) { out.copy(v).project(this.camera); out.x = ((out.x + 1) / 2) * this.size[0]; out.y = ((1 - out.y) / 2) * this.size[1]; return out; }
  draw() { this.gl.render(this.scene, this.camera); }
}
