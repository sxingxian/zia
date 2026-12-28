// Writes assets/map/try.zip: one street tile and one area tile of a published map. The app draws them again and again
// side by side to see how fast a phone is (src/map/TryMap.tsx).
//   node --experimental-strip-types scripts/make-try-map.mjs <manifest.json> <its .pack file> <lon> <lat>
import { closeSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { openBlock } from '../src/map/tile.ts';
import { project } from '../src/maps/pack.ts';

const [manifest, pack, lon, lat] = process.argv.slice(2);
const m = JSON.parse(readFileSync(manifest, 'utf8')); // as published: it also says where each file lies in the pack
const [x, y] = project(m.origin_lonlat, +lon, +lat);
const file = openSync(pack, 'r');
const files = [], tiles = [];
for (const lod of ['area', 'street']) {
  const t = m.lods[lod].tile, [i, j] = [Math.floor(x / t), Math.floor(y / t)];
  const a = m.archives.find((e) => e.lod === lod && Math.floor(i / e.size) === e.block[0] && Math.floor(j / e.size) === e.block[1]);
  const zip = new Uint8Array(a.bytes);
  readSync(file, zip, 0, a.bytes, a.offset);
  const b = openBlock(zip), own = b.tiles.find((e) => e.i === i && e.j === j);
  tiles.push({ file: `${lod}.glb`, i, j, bytes: own.bytes, trees: own.trees?.map((v) => v.map((n) => Math.round(n * 10) / 10)) });
  files.push([`${lod}.glb`, Buffer.from(b.entry(own.file))]);
}
closeSync(file);
files.push(['index.json', Buffer.from(JSON.stringify({ tiles }))]);

// a zip without compression, as the map's own (src/map/tile.ts reads no other)
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }, u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const { crc32 } = await import('node:zlib');
const out = [], list = [];
let at = 0;
for (const [name, b] of files) {
  const head = Buffer.concat([u16(20), u16(0), u16(0), u16(0), u16(33), u32(crc32(b)), u32(b.length), u32(b.length), u16(name.length), u16(0)]);
  out.push(u32(0x04034b50), head, Buffer.from(name), b);
  list.push(u32(0x02014b50), u16(20), head, u16(0), u16(0), u16(0), u32(0), u32(at), Buffer.from(name));
  at += 30 + name.length + b.length;
}
const listed = Buffer.concat(list);
writeFileSync(new URL('../assets/map/try.zip', import.meta.url), Buffer.concat([...out, listed, u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(listed.length), u32(at), u16(0)]));
console.log(tiles.map((t) => `${t.file} ${t.i},${t.j}: ${t.bytes} bytes, ${t.trees?.length ?? 0} trees`).join('\n'));
