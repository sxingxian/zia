// Where names go beside the people on the map. Pure, tested in Node. All in screen points.
export type Spot2 = { id: string; x: number; y: number };

// People closer together than `near` form a group, in a fixed order, so they can stand side by side.
// Those of a group in `before` stay together a little longer, so that they do not part and meet again while the map moves
export function group(spots: Spot2[], near: number, before: Spot2[][] = []): Spot2[][] {
  const groups: Spot2[][] = [], was = new Map(before.flatMap((g, i) => g.map((s) => [s.id, i])));
  for (const s of [...spots].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const g = groups.find((h) => Math.hypot(h[0]!.x - s.x, h[0]!.y - s.y) < near * (was.has(s.id) && was.get(s.id) === was.get(h[0]!.id) ? 1.35 : 1));
    if (g) g.push(s); else groups.push([s]);
  }
  return groups;
}

export type Want = { key: string; x: number; y: number; half: number; width: number; must?: boolean }; // must: a bus; where there is no room beside it, over other pictures, or below or above it
export type Label = { key: string; left: number; top: number; width: number; side: 0 | 1 }; // side 1: left of the picture
export const TALL = 44;
const GIVE = 7;
export type Box = { x0: number; y0: number; x1: number; y1: number };
const over = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

// A name goes right of its picture, or left if there is no room. Without room on both sides it is left out:
// the row at the bottom of the map still names everyone. `keepOff`: pictures without a name. `before`: the side each name
// has now; it stays there while it fits, so names don't jump about while the map moves. `rather`: what it lies on only where it must, the
// names of stations.
export function labels(wants: Want[], area: { width: number; top: number; bottom: number; tools?: number }, keepOff: Omit<Want, 'key' | 'width'>[] = [], before?: ReadonlyMap<string, 0 | 1>, rather: Box[] = []): Label[] {
  const taken: Box[] = [...wants, ...keepOff].map((w) => ({ x0: w.x - w.half, y0: w.y - 26, x1: w.x + w.half, y1: w.y + ('must' in w && w.must ? 26 : 44) })); // a beacon has its tip below
  const all = taken.length; // and then the names
  // the buttons stand on the right, just above the card
  const tools: Box = { x0: area.width - 72, y0: area.bottom - (area.tools ?? 0), x1: area.width, y1: area.bottom };
  const out: Label[] = [];
  const own = wants.flatMap((w, i) => (w.must ? [i] : []));
  wants.forEach((w, n) => {
    if (w.x < 0 || w.x > area.width) return; // no name without its picture
    const sides = before?.get(w.key) ? ([1, 0] as const) : ([0, 1] as const);
    const spots = sides.map((side) => ({ side, left: side ? w.x - w.half - 4 - w.width : w.x + w.half + 4, top: w.y - TALL / 2 }));
    const under = [w.y + w.half + 4, w.y - w.half - 4 - TALL].map((top) => ({ side: 0 as const, left: w.x - w.width / 2, top }));
    const tries = w.must ? [[spots, taken], [[...spots, ...under], [...own.map((i) => taken[i]!), ...taken.slice(all)]]] as const : [[spots, taken]] as const;
    const both = tries.flatMap(([places, near]) => (rather.length ? [[places, [...near, ...rather]], [places, near]] as const : [[places, near]] as const));
    for (const [places, near] of both) for (const { side, left, top } of places) {
      const g = before?.has(w.key) && side === before.get(w.key) ? GIVE : 0, b = { x0: left + g, y0: top + g, x1: left + w.width - g, y1: top + TALL - g }; // one that is there may come a little closer
      if (b.x0 < 8 || b.x1 > area.width - 8 || b.y0 < area.top || b.y1 > area.bottom || over(b, tools) || near.some((t) => t !== taken[n] && over(b, t))) continue;
      taken.push({ x0: left, y0: top, x1: left + w.width, y1: top + TALL });
      out.push({ key: w.key, left, top, width: w.width, side });
      return;
    }
  });
  return out;
}

// What can be read on a line's colour, #rrggbb
export const inkOn = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]; return 0.3 * r + 0.59 * g + 0.11 * b > 150 ? '#15161D' : '#FFFFFF'; };
