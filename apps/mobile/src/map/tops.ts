// How high the roofs are, on a grid over one tile, so a low camera can rise over what it would fly into. Pure, tested in Node.
export const CELLS = 100; // a side: 5 m in a tile of 500 m, 20 m in one of 2 km (Light 3D)

type Roof = { positions: Int16Array; indices: Uint16Array | Uint32Array };

// Positions are x, up, z and a spare, from the middle of the tile, in steps of scale / 32767 metres
export function tops(roofs: Roof[], scale: number, side: number) {
  const top = new Uint16Array(CELLS * CELLS); // decimetres
  const cell = side / CELLS;
  const step = scale / 32767;
  for (const { positions: p, indices } of roofs) for (let n = 0; n < indices.length; n += 3) {
    const [a, b, c] = [indices[n]! * 4, indices[n + 1]! * 4, indices[n + 2]! * 4];
    const at = (v: number) => (v * step + side / 2) / cell;
    const [ax, az, bx, bz, cx, cz] = [at(p[a]!), at(p[a + 2]!), at(p[b]!), at(p[b + 2]!), at(p[c]!), at(p[c + 2]!)];
    const high = Math.max(p[a + 1]!, p[b + 1]!, p[c + 1]!) * step * 10;
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    const [x0, x1] = [Math.max(0, Math.floor(Math.min(ax, bx, cx))), Math.min(CELLS - 1, Math.floor(Math.max(ax, bx, cx)))];
    const [z0, z1] = [Math.max(0, Math.floor(Math.min(az, bz, cz))), Math.min(CELLS - 1, Math.floor(Math.max(az, bz, cz)))];
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (top[z * CELLS + x]! >= high) continue;
      const [px, pz] = [x + 0.5, z + 0.5];
      // the middle of the cell lies in the triangle, or the triangle is smaller than a cell
      const u = ((bx - px) * (cz - pz) - (cx - px) * (bz - pz)) / area;
      const v = ((cx - px) * (az - pz) - (ax - px) * (cz - pz)) / area;
      if ((u >= -0.05 && v >= -0.05 && u + v <= 1.05) || (x0 === x1 && z0 === z1)) top[z * CELLS + x] = high;
    }
  }
  return top;
}

// metres, for a place from the middle of the tile, z to the south
export function topAt(top: Uint16Array, side: number, x: number, z: number) {
  const [i, j] = [Math.floor((x / side + 0.5) * CELLS), Math.floor((z / side + 0.5) * CELLS)];
  return i < 0 || j < 0 || i >= CELLS || j >= CELLS ? 0 : top[j * CELLS + i]! / 10;
}
