// The browser's version of modules/zia-draco: Google's WebAssembly decoder, writing the same layout (cpp/unpack.h)
export type Draco = any; // the decoder has no useful types
type Factory = (o: { wasmBinary: ArrayBuffer }) => Promise<Draco>;
export const startDraco = (make: unknown, wasmBinary: ArrayBuffer) => (make as Factory)({ wasmBinary });

// Colours are stored as whole numbers, not always marked as standing for 0 to 1: the largest number of each type (cpp/unpack.cpp)
const most = (d: Draco, type: number): number => (type === d.DT_UINT8 ? 255 : type === d.DT_UINT16 ? 65535 : 1);

const clamp = (v: number, lo: number) => Math.min(1, Math.max(lo, v));

export function unpackWith(d: Draco, bin: Uint8Array, specs: number[], cx: number, cz: number): Uint8Array {
  const raw: { v: number; pos: Float32Array; nrm: Float32Array; col: Float32Array | null; idx: Uint32Array }[] = [];
  let half = 1e-3;
  for (let s = 0; s < specs.length; s += 5) {
    const [offset, length, position, normal, color] = specs.slice(s, s + 5) as [number, number, number, number, number];
    const decoder = new d.Decoder();
    const mesh = new d.Mesh();
    try {
      const data = bin.subarray(offset, offset + length);
      const status = decoder.DecodeArrayToMesh(data, data.length, mesh);
      if (!status.ok() || !mesh.num_points()) return new Uint8Array();
      const v: number = mesh.num_points();
      const read = (id: number, n: number) => {
        const size = v * n * 4;
        const p = d._malloc(size);
        decoder.GetAttributeDataArrayForAllPoints(mesh, decoder.GetAttributeByUniqueId(mesh, id), d.DT_FLOAT32, size, p);
        const out = new Float32Array(d.HEAPF32.buffer, p, v * n).slice();
        d._free(p);
        return out;
      };
      const pos = read(position, 3);
      for (let i = 0; i < v * 3; i += 3) half = Math.max(half, Math.abs(pos[i]! - cx), Math.abs(pos[i + 1]!), Math.abs(pos[i + 2]! - cz));
      const size = mesh.num_faces() * 12;
      const p = d._malloc(size);
      decoder.GetTrianglesUInt32Array(mesh, size, p);
      const idx = new Uint32Array(d.HEAPU32.buffer, p, size / 4).slice();
      d._free(p);
      const col = color < 0 ? null : read(color, 4);
      if (col) {
        const a = decoder.GetAttributeByUniqueId(mesh, color);
        const top = a.normalized() ? 1 : most(d, a.data_type());
        for (let i = 0; i < col.length; i++) col[i]! /= top;
      }
      raw.push({ v, pos, nrm: read(normal, 3), col, idx });
    } finally { d.destroy(mesh); d.destroy(decoder); }
  }
  half = Math.fround(half);
  let size = 8 + raw.length * 28;
  const room = (n: number) => { const at = (size + 3) & ~3; size = at + n; return at; };
  const heads = raw.map(({ v, idx }) => {
    const wide = v > 65535;
    return [v, idx.length, wide ? 1 : 0, room(v * 8), room(v * 4), room(v * 4), room(idx.length * (wide ? 4 : 2))] as const;
  });
  const out = new ArrayBuffer((size + 3) & ~3);
  new Uint32Array(out, 0, 1)[0] = raw.length;
  new Float32Array(out, 4, 1)[0] = half;
  raw.forEach(({ v, pos, nrm, col, idx }, k) => {
    const [, , wide, p, n, c, x] = heads[k]!;
    new Uint32Array(out, 8 + k * 28, 7).set(heads[k]!);
    const [op, on, oc] = [new Int16Array(out, p, v * 4), new Int8Array(out, n, v * 4), new Uint8Array(out, c, v * 4).fill(255)];
    for (let i = 0; i < v; i++) {
      op[i * 4] = Math.round(((pos[i * 3]! - cx) / half) * 32767);
      op[i * 4 + 1] = Math.round((pos[i * 3 + 1]! / half) * 32767);
      op[i * 4 + 2] = Math.round(((pos[i * 3 + 2]! - cz) / half) * 32767);
      for (let a = 0; a < 3; a++) {
        on[i * 4 + a] = Math.round(clamp(nrm[i * 3 + a]!, -1) * 127);
        if (col) oc[i * 4 + a] = Math.round(clamp(col[i * 4 + a]!, 0) * 255);
      }
    }
    (wide ? new Uint32Array(out, x, idx.length) : new Uint16Array(out, x, idx.length)).set(idx);
  });
  return new Uint8Array(out);
}
