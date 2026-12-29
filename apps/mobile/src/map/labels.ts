// Where names go beside the people on the map. Pure, tested in Node. All in screen points.
export type Spot2 = { id: string; x: number; y: number };

// People closer together than `near` form a group, in a fixed order, so they can stand side by side
export function group(spots: Spot2[], near: number): Spot2[][] {
  const groups: Spot2[][] = [];
  for (const s of [...spots].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const g = groups.find((h) => Math.hypot(h[0]!.x - s.x, h[0]!.y - s.y) < near);
    if (g) g.push(s); else groups.push([s]);
  }
  return groups;
}

export type Want = { key: string; x: number; y: number; half: number; width: number; must?: boolean; loose?: boolean }; // loose: a station; its name also goes below or above, and leaves the screen with it. must: a bus; where there is no room beside it, over other pictures, or below or above it
export type Label = { key: string; left: number; top: number; width: number; side: 0 | 1 | 2 | 3 }; // side 1: left of the picture, 2 below, 3 above
export const TALL = 44;
type Box = { x0: number; y0: number; x1: number; y1: number };
const over = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

// A name goes right of its picture, or left if there is no room. Without room on both sides it is left out:
// the row at the bottom of the map still names everyone. `keepOff`: pictures without a name. `before`: the side each name
// has now; it stays there while it fits, so names don't jump about while the map moves.
export function labels(wants: Want[], area: { width: number; top: number; bottom: number; tools?: number }, keepOff: Omit<Want, 'key' | 'width'>[] = [], before?: ReadonlyMap<string, Label['side']>): Label[] {
  const taken: Box[] = [...wants, ...keepOff].map((w) => ('loose' in w && w.loose ? { x0: w.x - w.half, y0: w.y - w.half, x1: w.x + w.half, y1: w.y + w.half } : { x0: w.x - w.half, y0: w.y - 26, x1: w.x + w.half, y1: w.y + ('must' in w && w.must ? 26 : 44) })); // a beacon has its tip below
  const all = taken.length; // and then the names
  // the buttons stand on the right, just above the card
  const tools: Box = { x0: area.width - 72, y0: area.bottom - (area.tools ?? 0), x1: area.width, y1: area.bottom };
  const out: Label[] = [];
  const own = wants.flatMap((w, i) => (w.must ? [i] : []));
  wants.forEach((w, n) => {
    if (w.loose) {
      const was = before?.get(w.key), left = w.x - w.width / 2;
      const all4: Pick<Label, 'side' | 'left' | 'top'>[] = [{ side: 0, left: w.x + w.half + 2, top: w.y - TALL / 2 }, { side: 1, left: w.x - w.half - 2 - w.width, top: w.y - TALL / 2 }, { side: 2, left, top: w.y + w.half + 2 }, { side: 3, left, top: w.y - w.half - 2 - TALL }];
      if (w.y < area.top) return; // its sign is under the bar as well
      // whole and beside the buttons where it can be, else partly out of sight like its sign
      for (const whole of [true, false]) for (const p of was === undefined ? all4 : [all4[was]!, ...all4]) {
        const give = p.side === was ? 5 : 0; // where it is it may stay, even when another comes a little close
        const b = { x0: p.left + give, y0: p.top + give, x1: p.left + w.width - give, y1: p.top + TALL - give };
        if (whole ? b.x0 < 0 || b.x1 > area.width || b.y0 < area.top || b.y1 > area.bottom || over(b, tools) : b.x0 > area.width || b.x1 < 0 || b.y0 > area.bottom) continue;
        if (taken.some((t) => t !== taken[n] && over(b, t))) continue;
        taken.push(b); out.push({ key: w.key, ...p, width: w.width });
        return;
      }
      return;
    }
    if (w.x < 0 || w.x > area.width) return; // no name without its picture
    const sides = before?.get(w.key) === 1 ? ([1, 0] as const) : ([0, 1] as const);
    const spots = sides.map((side) => ({ side, left: side ? w.x - w.half - 4 - w.width : w.x + w.half + 4, top: w.y - TALL / 2 }));
    const under = [w.y + w.half + 4, w.y - w.half - 4 - TALL].map((top) => ({ side: 0 as const, left: w.x - w.width / 2, top }));
    const tries = w.must ? [[spots, taken], [[...spots, ...under], [...own.map((i) => taken[i]!), ...taken.slice(all)]]] as const : [[spots, taken]] as const;
    for (const [places, near] of tries) for (const { side, left, top } of places) {
      const b = { x0: left, y0: top, x1: left + w.width, y1: top + TALL };
      if (b.x0 < 8 || b.x1 > area.width - 8 || b.y0 < area.top || b.y1 > area.bottom || over(b, tools) || near.some((t) => t !== taken[n] && over(b, t))) continue;
      taken.push(b);
      out.push({ key: w.key, left, top, width: w.width, side });
      return;
    }
  });
  return out;
}

// What can be read on a line's colour, #rrggbb
export const inkOn = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]; return 0.3 * r + 0.59 * g + 0.11 * b > 150 ? '#15161D' : '#FFFFFF'; };
