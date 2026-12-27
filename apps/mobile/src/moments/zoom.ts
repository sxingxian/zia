// The sums of Zoom.tsx. Pure, tested in Node. Everything from the middle of the screen
export type Look = { s: number; x: number; y: number };
export const MOST = 5;

// Never smaller than the screen, and never past an edge
export function held(l: Look, { box, width, height }: { box: { w: number; h: number }; width: number; height: number }): Look {
  const s = Math.min(MOST, Math.max(1, l.s)), side = (v: number, long: number, room: number) => { const most = Math.max(0, (long * s - room) / 2); return Math.min(most, Math.max(-most, v)) || 0; };
  return { s, x: side(l.x, box.w, width), y: side(l.y, box.h, height) };
}
// The middle of one or two fingers, and how far apart they are (0: one)
export function spread(t: { x: number; y: number }[]) {
  const [a, b] = t;
  if (!a) return null;
  return b ? { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 } : { d: 0, cx: a.x, cy: a.y };
}
