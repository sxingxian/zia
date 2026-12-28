// Which photos on the map become one print, and where it stands. Pure, tested in Node.
export type Spot3 = { id: string; x: number; y: number; d: number }; // on the screen, and how far from the eye
export type Print = Spot3 & { ids: string[]; aside: number };

export const SHOT = 'shot:'; // before the ids of photos in what the map tells about
const FACES = 78; // how high the people's markers are, in points

// `spots` come in the order of who stays on top. A photo taken where someone stands goes to the left of them.
export function prints(spots: Spot3[], people: { x: number; y: number; half: number }[], side: number): Print[] {
  const out: Print[] = [];
  for (const s of spots) {
    let x = s.x;
    // from the right to the left, so that it does not end up on the next one
    for (const p of [...people].sort((a, b) => b.x - a.x)) if (Math.abs(x - p.x) < p.half + side / 2 && Math.abs(s.y - side / 2 - p.y) < (FACES + side) / 2) x = p.x - p.half - side / 2 - 2;
    const near = out.find((o) => Math.abs(o.x - x) < side * 0.8 && Math.abs(o.y - s.y) < side * 0.8);
    if (near) near.ids.push(s.id); else out.push({ ...s, x, ids: [s.id], aside: x - s.x });
  }
  return out;
}
