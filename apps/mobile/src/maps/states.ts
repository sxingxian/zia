// Which US state a place is in. Its maps come state by state, and the nearest big town is in the wrong
// state for one place in eight, so this looks at the borders themselves.
// us-borders.json: US Census Bureau state outlines (public domain) at 1:10 million, from npm us-atlas 3.0.1
// (states-10m.json), without the territories. TopoJSON: states share `arcs`, and ~n is arc n backwards.
import topo from './us-borders.json';

type Shape = { code: string; rings: [number, number][][]; box: [number, number, number, number] };
let shapes: Shape[] | undefined; // unpacked when first needed

function unpack(): Shape[] {
  const [sx, sy] = topo.scale as [number, number];
  const [tx, ty] = topo.translate as [number, number];
  const arcs = topo.arcs.map((a) => {
    let x = 0;
    let y = 0;
    return a.map((p) => [(x += p[0]!) * sx + tx, (y += p[1]!) * sy + ty] as [number, number]);
  });
  return Object.entries(topo.states).map(([code, list]) => {
    const rings = list.map((ring) => ring.flatMap((i) => (i < 0 ? [...arcs[~i]!].reverse() : arcs[i]!)));
    const box: Shape['box'] = [180, 90, -180, -90];
    for (const [x, y] of rings.flat()) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
    return { code: `US-${code}`, rings, box };
  });
}

// "US-NY", or undefined outside every state
export function stateAt({ lon, lat }: { lon: number; lat: number }) {
  shapes ??= unpack();
  return shapes.find(({ box, rings }) => {
    if (lon < box[0] || lat < box[1] || lon > box[2] || lat > box[3]) return false;
    let inside = false; // crossed an odd number of borders on the way east
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i]!;
      const [xj, yj] = r[j]!;
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  })?.code;
}
