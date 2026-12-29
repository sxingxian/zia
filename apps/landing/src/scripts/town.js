// The town on the table: made up, no real place, so it needs no credit for map data. The same one every time.
import { BufferAttribute, BufferGeometry } from 'three';

const EDGE = 615, BLOCK = 118, ROAD = 20, LARGE = 2; // metres, and how much larger it all is on the table, as in a toy
const GROUND = 0, GREEN = 1, WATER = 2, STREET = 3, AVENUE = 4, WALL = 5;

export function town() {
  let seed = 7;
  const dice = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const at = [], kind = [];
  const face = (k, a, b, c, d) => { for (const p of [a, b, c, a, c, d]) { at.push(p[0] * LARGE, p[1] * LARGE, p[2] * LARGE); kind.push(k); } };
  const flat = (k, y, x0, z0, x1, z1) => face(k, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]);
  // walls and a roof over any outline, narrower at the top if asked for
  const rise = (outline, y0, y1, top = 1, [mx, mz] = [0, 0]) => {
    const up = outline.map(([x, z]) => [mx + (x - mx) * top, y1, mz + (z - mz) * top]);
    outline.forEach(([x, z], i) => { const j = (i + 1) % outline.length; face(WALL, [x, y0, z], [outline[j][0], y0, outline[j][1]], up[j], up[i]); });
    for (let i = 1; i + 1 < up.length; i++) face(WALL, up[0], up[i], up[i + 1], up[i + 1]);
  };
  const box = (x, z, w, d) => [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]];
  const round = (x, z, r, n = 14) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), z + r * Math.sin((i / n) * 2 * Math.PI)]);

  flat(GROUND, 0, -EDGE, -EDGE, EDGE, EDGE);
  // a river that winds through, with green along it
  const river = (x) => 165 + 90 * Math.sin(x / 210 + 0.6) + 22 * Math.sin(x / 90);
  for (const [k, y, half] of [[GREEN, 2, 74], [WATER, 4, 46]]) for (let x = -EDGE; x < EDGE; x += 30) face(k, [x, y, river(x) - half], [x + 30, y, river(x + 30) - half], [x + 30, y, river(x + 30) + half], [x, y, river(x) + half]);
  // two great streets cross it, small ones stop at its banks
  for (let i = -5; i <= 5; i++) {
    const p = i * BLOCK, wide = i % 4 === 0, k = wide ? AVENUE : STREET, half = wide ? 9 : 5, y = wide ? 6 : 3;
    flat(k, y, p - half, -EDGE, p + half, EDGE);
    if (wide) flat(k, y, -EDGE, p - half, EDGE, p + half);
    else for (let x = -EDGE; x < EDGE; x += 30) if (Math.abs(p - river(x + 15)) > 76) flat(k, y, x, p - half, x + 30, p + half);
  }

  const parks = new Set(['-3,-1', '2,-3', '-2,3']), half = (BLOCK - ROAD) / 2;
  for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) {
    const x = (i + 0.5) * BLOCK, z = (j + 0.5) * BLOCK, far = Math.hypot(x, z);
    if (far > EDGE - 48 || Math.abs(z - river(x)) < 118) continue;
    if (parks.has(`${i},${j}`)) { flat(GREEN, 4, x - half, z - half, x + half, z + half); continue; }
    // high in the middle and in a second centre across the river
    const high = 235 * Math.exp(-(((x + 30) ** 2 + (z + 170) ** 2) / 52000)) + 170 * Math.exp(-(((x - 250) ** 2 + (z - 400) ** 2) / 24000));
    if (high > 70 && dice() < 0.75) {
      const h = high * (0.6 + dice() * 0.75), w = 28 + dice() * 14, d = 28 + dice() * 14, sort = dice();
      rise(box(x, z, half * 0.85, half * 0.85), 0, 14);
      if (sort < 0.25) { rise(round(x, z, w), 14, h); rise(round(x, z, w * 0.6), h, h + 12); }
      else if (sort < 0.5) { rise(box(x, z, w, d), 14, h * 0.6); rise(box(x, z, w * 0.75, d * 0.75), h * 0.6, h * 0.86); rise(box(x, z, w * 0.45, d * 0.45), h * 0.86, h); }
      else if (sort < 0.7) { rise(box(x, z, w, d), 14, h, 0.55, [x, z]); rise(box(x, z, 2.5, 2.5), h, h + 34); }
      else { rise(box(x - 20, z, 15, d), 14, h); rise(box(x + 20, z, 15, d), 14, h * 0.8); }
    } else for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      if (dice() < 0.1) continue;
      const w = 15 + dice() * 8, d = 15 + dice() * 8, h = 16 + dice() * 24 + high * 0.4 * dice(), mx = x + a * 25, mz = z + b * 25;
      rise(box(mx, mz, w, d), 0, h);
      if (h < 30) rise(box(mx, mz, w + 1.5, d + 1.5), h, h + 11, 0.12, [mx, mz]); // a pitched roof
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('kind', new BufferAttribute(new Uint8Array(kind), 1));
  return g;
}
