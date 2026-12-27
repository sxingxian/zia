// Reads downloaded map files: a block (an uncompressed zip of tiles) and the tiles in it (glb with Draco meshes).
// Nothing here touches the phone, so it is tested in Node.

// tree: x, y, size; stations with the codes and colours of their lines (zia-maps, pipeline/stops.py)
export type Tile = {
  file: string; i: number; j: number; bytes: number; trees?: [number, number, number][];
  stations?: [name: string, x: number, y: number, codes: [code: string, colour: string][]][]; stops?: [name: string, x: number, y: number][];
};
export type Block = { tiles: Tile[]; entry(file: string): Uint8Array };

const json = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b));
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function openBlock(zip: Uint8Array): Block {
  const v = view(zip);
  const end = zip.length - 22; // the packer writes no zip comment, so the end record is always last
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('not a map block');
  const files = new Map<string, [number, number]>();
  for (let at = v.getUint32(end + 16, true), n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50 || v.getUint16(at + 10, true) !== 0) throw new Error('bad map block');
    const name = v.getUint16(at + 28, true);
    const header = v.getUint32(at + 42, true);
    const start = header + 30 + v.getUint16(header + 26, true) + v.getUint16(header + 28, true);
    files.set(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + name)), [start, v.getUint32(at + 24, true)]);
    at += 46 + name + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  const entry = (file: string) => {
    const f = files.get(file);
    if (!f || f[0] + f[1] > end) throw new Error(`${file} is not in its map block`);
    return zip.subarray(f[0], f[0] + f[1]);
  };
  return { tiles: json(entry('index.json')).tiles, entry };
}

export type Packed = { bin: Uint8Array; specs: number[]; materials: string[] }; // specs: five numbers a mesh, see cpp/unpack.h

export function openTile(glb: Uint8Array): Packed {
  const v = view(glb);
  if (glb.length < 28 || v.getUint32(0, true) !== 0x46546c67) throw new Error('not a map tile');
  const n = v.getUint32(12, true);
  const g = json(glb.subarray(20, 20 + n));
  const specs: number[] = [];
  const materials: string[] = [];
  for (const m of g.meshes) for (const p of m.primitives) {
    const d = p.extensions.KHR_draco_mesh_compression;
    const b = g.bufferViews[d.bufferView];
    specs.push(b.byteOffset ?? 0, b.byteLength, d.attributes.POSITION, d.attributes.NORMAL, d.attributes.COLOR_0 ?? -1);
    materials.push(g.materials[p.material].name);
  }
  return { bin: glb.subarray(28 + n), specs, materials };
}

export type Mesh = { positions: Int16Array; normals: Int8Array; colors: Uint8Array; indices: Uint16Array | Uint32Array };

// What `unpack` returns, as views on the same memory
export function readUnpacked(b: Uint8Array): { scale: number; meshes: Mesh[] } {
  if (b.length < 8) throw new Error('a map tile could not be unpacked');
  if (b.byteOffset % 4) b = b.slice();
  const u = new Uint32Array(b.buffer, b.byteOffset, 2 + new Uint32Array(b.buffer, b.byteOffset, 1)[0]! * 7);
  const at = (o: number) => b.byteOffset + o;
  return {
    scale: new Float32Array(b.buffer, b.byteOffset + 4, 1)[0]!,
    meshes: Array.from({ length: u[0]! }, (_, k) => {
      const [v, n, wide, p, r, c, x] = u.subarray(2 + k * 7, 9 + k * 7) as unknown as [number, number, number, number, number, number, number];
      return {
        positions: new Int16Array(b.buffer, at(p), v * 4), normals: new Int8Array(b.buffer, at(r), v * 4),
        colors: new Uint8Array(b.buffer, at(c), v * 4),
        indices: wide ? new Uint32Array(b.buffer, at(x), n) : new Uint16Array(b.buffer, at(x), n),
      };
    }),
  };
}
