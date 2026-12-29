// How a bus moves on the map from one answer of its service to the next: along its road, evenly, and never beyond where it was last
// seen. So it is always up to 20 seconds behind, and never guessed. In metres. Pure, tested in Node.
export type XY = { x: number; y: number };
export type Driven = { id: string; x: number; y: number; road: XY[] }; // x, y: where it was seen; road: the way it takes, from well behind it

const TAKES = 20_000; // ms between two answers
export const BEHIND = 100; // metres: a bus that is new on the map drives in from here
const OFF = 80; // metres from its road at most
const JUMP = 2_000; // so far at once nobody drives
const NOISE = 150; // metres back: it did not turn round, its place was only not exact

const long = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);
// How far along the road is nearest to a place, and how far from it that is
export function onto(road: XY[], p: XY): { s: number; off: number } {
  let best = { s: 0, off: road[0] ? long(road[0], p) : Infinity }, s = 0;
  for (let i = 1; i < road.length; i++) {
    const [a, b] = [road[i - 1]!, road[i]!], l = long(a, b);
    if (!l) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l)));
    const off = Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
    if (off < best.off - 0.01) best = { s: s + t * l, off };
    s += l;
  }
  return best;
}
export function spotAt(road: XY[], s: number): XY {
  for (let i = 1; i < road.length; i++) {
    const [a, b] = [road[i - 1]!, road[i]!], l = long(a, b);
    if (s <= l && l) return { x: a.x + ((b.x - a.x) * Math.max(0, s)) / l, y: a.y + ((b.y - a.y) * Math.max(0, s)) / l };
    s -= l;
  }
  return road.at(-1)!;
}
// The road from there on
export function from(road: XY[], s: number): XY[] {
  let at = 0;
  const i = road.findIndex((p, n) => n > 0 && (at += long(road[n - 1]!, p)) > s);
  return i < 0 ? road.slice(-1) : [spotAt(road, s), ...road.slice(i)];
}

type One<T> = { it: T; road: XY[]; s0: number; s1: number; t0: number };
export class Fleet<T extends Driven> {
  still = false; // for who asked their phone for less motion: each stands where it was seen
  private all: One<T>[] = [];

  set(list: T[], now: number) {
    const old = new Map(this.all.map((o) => [o.it.id, o]));
    this.all = list.map((it) => {
      const o = old.get(it.id);
      if (o && o.it.x === it.x && o.it.y === it.y && o.it.road.length > 1) { o.it = it; return o; } // nothing new was heard
      const on = onto(it.road, it), is = o && this.at(o, now);
      const near = on.off < OFF; // else it is where it is, beside the road
      if (!is) return { it, road: near ? it.road : [it, ...it.road.slice(-1)], s0: near ? Math.max(0, on.s - BEHIND) : 0, s1: near ? on.s : 0, t0: now };
      const was = onto(it.road, is);
      if (near && was.off < OFF && was.s > 0 && was.s < on.s + NOISE && on.s - was.s < JUMP) return { it, road: it.road, s0: was.s, s1: Math.max(was.s, on.s), t0: now };
      const far = long(is, it), rest = near ? from(it.road, on.s) : it.road.slice(-1);
      return { it, road: [far < JUMP ? is : it, it, ...rest], s0: 0, s1: far < JUMP ? far : 0, t0: now };
    });
    if (this.still) for (const o of this.all) o.s0 = o.s1;
  }
  private along(o: One<T>, now: number) { return o.s0 + (o.s1 - o.s0) * Math.max(0, Math.min(1, (now - o.t0) / TAKES)); }
  private at(o: One<T>, now: number) { return spotAt(o.road, this.along(o, now)); }
  // Where each is, and which way it faces
  spots(now: number): { it: T; x: number; y: number; dx: number; dy: number }[] {
    return this.all.map((o) => {
      const s = this.along(o, now), [a, b] = [spotAt(o.road, s - 6), spotAt(o.road, s + 6)], l = long(a, b) || 1;
      return { it: o.it, ...spotAt(o.road, s), dx: (b.x - a.x) / l, dy: (b.y - a.y) / l };
    });
  }
  moving(now: number) { return this.all.some((o) => o.s1 > o.s0 && now - o.t0 < TAKES); }
}
