// Which names of stations have room on the map. Those that are there keep it, even when another comes a little close, so that they do
// not come and go while the map moves. Pure, tested in Node.
export type Box = { x0: number; y0: number; x1: number; y1: number };
const GIVE = 6; // points

export function room(boxes: Box[], there: (i: number) => boolean): boolean[] {
  const out = boxes.map(() => false), taken: Box[] = [];
  for (const was of [true, false]) boxes.forEach((b, i) => {
    if (there(i) !== was) return;
    const g = was ? GIVE : 0;
    if (taken.some((t) => b.x0 + g < t.x1 && t.x0 + g < b.x1 && b.y0 + g < t.y1 && t.y0 + g < b.y1)) return;
    out[i] = true;
    taken.push(b);
  });
  return out;
}
