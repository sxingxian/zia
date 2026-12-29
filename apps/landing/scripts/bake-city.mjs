// Makes src/assets/{near,far}.bin.gz, the piece of Singapore on the table of the landing page (it shows only near), from the "area" tiles of a map pack.
// It needs the tools of zia-maps, so run it from there: node ../zia/apps/landing/scripts/bake-city.mjs TILES X Y OUT
// TILES holds the unpacked .glb tiles; X and Y are the middle in metres, as the pack counts them.
//
// A file, little endian: "ZIAC", corners, numbers in the index, then
//   x, height and z of every corner in fifths of a metre, as zigzag steps from the corner before, in three planes of bytes each
//   corners × uint8 what it is (KINDS), corners × uint8 how light it is by day
//   the index, counted back from the highest corner so far, in three planes. Steps and planes are what makes gzip work well.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const load = async (name) => import(pathToFileURL(createRequire(process.cwd() + '/').resolve(name)).href);
const { NodeIO } = await load('@gltf-transform/core');
const { ALL_EXTENSIONS } = await load('@gltf-transform/extensions');
const draco = (await load('draco3dgltf')).default;

const [tiles, X, Y, out] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5]];
const NEAR = 1250, FAR = 2600; // metres: what every phone gets, and what wider screens add around it
const KINDS = { land: 0, green: 1, water: 2, road: 3, road_major: 4, roof: 5, roof_pitched: 6, wall_tower: 7, wall_office: 7, lamp: 9 };
const kindOf = (n) => KINDS[n] ?? (n?.startsWith('wall') ? 8 : null);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco.createDecoderModule() });
const parts = { near: { at: new Map(), pos: [], kind: [], tone: [], index: [] }, far: { at: new Map(), pos: [], kind: [], tone: [], index: [] } };
const max = [0, 0, 0];

for (const f of fs.readdirSync(tiles).sort()) {
  const doc = await io.read(`${tiles}/${f}`);
  for (const node of doc.getRoot().listNodes()) {
    const t = node.getWorldMatrix();
    for (const p of node.getMesh()?.listPrimitives() ?? []) {
      const kind = kindOf(p.getMaterial()?.getName());
      if (kind === null) continue;
      const pos = p.getAttribute('POSITION'), col = p.getAttribute('COLOR_0'), idx = p.getIndices(), v = [];
      const corner = (n) => {
        const a = pos.getElement(n, v);
        const c = col ? col.getElement(n, []) : [0.6, 0.6, 0.6];
        // the tiles count from the middle of the country, with the north at -z
        return [a[0] + t[12] - X, a[1] + t[13], a[2] + t[14] + Y, c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11];
      };
      for (let k = 0; k < idx.getCount(); k += 3) {
        const tri = [0, 1, 2].map((d) => corner(idx.getScalar(k + d)));
        const x = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, z = (tri[0][2] + tri[1][2] + tri[2][2]) / 3, r = Math.hypot(x, z);
        const top = Math.max(...tri.map((c) => c[1]));
        max[0] = Math.max(max[0], Math.abs(x)); max[1] = Math.max(max[1], top); max[2] = Math.max(max[2], Math.abs(z));
        const ground = kind < 5;
        if (r > FAR && !(ground && kind !== 3)) continue;
        if (r > NEAR * 1.35 && ((kind >= 5 && top < 14) || kind === 3)) continue; // far away nobody sees a low house or a lane
        const part = r < NEAR ? parts.near : parts.far;
        const seen = tri.map((c) => {
          const q = [0, 1, 2].map((d) => Math.max(-32767, Math.min(32767, Math.round(c[d] * 5)))), tone = Math.round(Math.min(1, c[3]) * 15) * 17;
          return { q, tone, key: `${q},${kind},${tone}` };
        });
        if (new Set(seen.map((c) => String(c.q))).size < 3) continue; // rounded to nothing
        for (const { q, tone, key } of seen) {
          let id = part.at.get(key);
          if (id === undefined) { part.at.set(key, (id = part.kind.length)); part.pos.push(...q); part.kind.push(kind); part.tone.push(tone); }
          part.index.push(id);
        }
      }
    }
  }
}
console.log('reach', max.map(Math.round));

const planes = (values, bytes) => {
  const b = Buffer.alloc(values.length * bytes);
  values.forEach((v, n) => { for (let k = 0; k < bytes; k++) b[k * values.length + n] = (v >>> (8 * k)) & 255; });
  return b;
};
const zig = (v) => (v << 1) ^ (v >> 31);
for (const [name, p] of Object.entries(parts)) {
  const n = p.kind.length, head = Buffer.alloc(12);
  head.write('ZIAC'); head.writeUInt32LE(n, 4); head.writeUInt32LE(p.index.length, 8);
  const axis = (d) => planes(Array.from({ length: n }, (_, k) => zig(p.pos[k * 3 + d] - (k ? p.pos[k * 3 - 3 + d] : 0)) & 0xffff_ffff), 3);
  // the index: new corners come in order, so most numbers are "the next new one": count back from the highest so far
  let high = 0;
  const steps = p.index.map((v) => { const s = high - v; if (v === high) high++; return s; });
  const raw = Buffer.concat([head, axis(0), axis(1), axis(2), Buffer.from(p.kind), Buffer.from(p.tone), planes(steps, 3)]);
  const gz = zlib.gzipSync(raw, { level: 9 });
  fs.writeFileSync(`${out}/${name}.bin.gz`, gz);
  console.log(name, 'corners', n, 'triangles', p.index.length / 3, 'KB', Math.round(gz.length / 1024));
}
