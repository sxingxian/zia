// The notes on the family's fridge door. Pure, tested in Node.
import { NOTE, type Note } from '@zia/shared';
import type { Shelf } from '../things/things.ts';

export type Put1 = { id: string; by: string; at: number; state: 'sent' | 'waiting' | 'failed'; note: Note; done: Set<string> }; // done: the lines that are ticked
export type Notes = { ready: boolean; all: Put1[] }; // the newest first
export type Ink = NonNullable<Note['ink']>;

export function notesOf(shelf: Shelf): Notes {
  const waits = new Map(shelf.waiting.map((w) => [w.id, w.failed ? 'failed' : 'waiting'] as const)), hidden = new Set<string>(), done = new Map<string, Set<string>>(), all: Put1[] = [];
  const things = [...shelf.things.values()];
  for (const t of things) {
    if (t.kind === 'hide' && t.data) hidden.add(t.id.slice(t.id.lastIndexOf(':') + 1));
    if (t.kind === 'tick' && t.data?.on) { const id = t.id.slice(0, 36); done.set(id, (done.get(id) ?? new Set()).add(t.id.slice(37))); }
  }
  for (const t of things) if (t.kind === 'note' && t.data && !hidden.has(t.by)) all.push({ id: t.id, by: t.by, at: t.at, state: waits.get(t.id) ?? 'sent', note: t.data, done: done.get(t.id) ?? new Set() });
  return { ready: shelf.ready, all: all.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1)) };
}

// A note hangs a little crooked, and always in the same way
export function tilt(id: string) { let n = 0; for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 997; return (n % 2 ? 1 : -1) * (1 + (n % 5) * 0.3); }

// Side by side in two columns, each as full as the other
export function columns<T>(all: T[], height: (x: T) => number, n: number): T[][] {
  const out: T[][] = Array.from({ length: n }, () => []), full = Array<number>(n).fill(0);
  for (const x of all) { const i = full.indexOf(Math.min(...full)); out[i]!.push(x); full[i]! += height(x); }
  return out;
}

// --- drawing ---

const NEAR = 5; // of a thousand: a finger that rests does not add to a line
export function add(p: number[], x: number, y: number): number[] {
  const [a, b] = [x, y].map((v) => Math.round(Math.max(0, Math.min(NOTE.side, v)))) as [number, number];
  const n = p.length;
  return n && Math.hypot(p[n - 2]! - a, p[n - 1]! - b) < NEAR ? p : [...p, a, b];
}
export const full = (ink: Ink) => ink.length >= NOTE.strokes || ink.reduce((s, x) => s + x.p.length, 0) >= 2 * NOTE.points;
// A smooth line through the points; one point is a dot
export function pathOf(p: readonly number[]): string {
  const at = (i: number) => `${p[2 * i]} ${p[2 * i + 1]}`, n = p.length / 2;
  if (n < 3) return `M${at(0)}L${n < 2 ? `${p[0]! + 0.1} ${p[1]}` : at(1)}`;
  let d = `M${at(0)}`;
  for (let i = 1; i < n - 1; i++) d += `Q${at(i)} ${(p[2 * i]! + p[2 * i + 2]!) / 2} ${(p[2 * i + 1]! + p[2 * i + 3]!) / 2}`;
  return `${d}L${at(n - 1)}`;
}
// What it says, for people who cannot see it
export const inWords = (n: Note) => (n.ink ? 'A drawing' : [n.text, ...(n.list ?? []).map((x) => x.t)].filter(Boolean).join(', '));
