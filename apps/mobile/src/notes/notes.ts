// The notes on the family's fridge door. Pure, tested in Node.
import { NOTE, type Note } from '@zia/shared';
import type { Shelf } from '../things/things.ts';

export type Put1 = { id: string; by: string; at: number; state: 'sent' | 'waiting' | 'failed'; note: Note; done: Set<string>; rev: number; last: string; spot: { x: number; y: number } | null; up: number }; // done: the lines that are ticked. last: who changed it last. up: when it was put on top
export type Notes = { ready: boolean; all: Put1[] }; // the newest first
export type Ink = NonNullable<Note['ink']>;

export function notesOf(shelf: Shelf): Notes {
  const waits = new Map(shelf.waiting.map((w) => [w.id, w.failed ? 'failed' : 'waiting'] as const)), hidden = new Set<string>(), done = new Map<string, Set<string>>(), spots = new Map<string, { at: number; data: { x: number; y: number } }>(), all: Put1[] = [];
  const things = [...shelf.things.values()];
  for (const t of things) {
    if (t.kind === 'hide' && t.data) hidden.add(t.id.slice(t.id.lastIndexOf(':') + 1));
    if (t.kind === 'spot' && t.data) spots.set(t.id.slice(0, 36), { at: t.at, data: t.data });
    if (t.kind === 'tick' && t.data?.on) { const id = t.id.slice(0, 36); done.set(id, (done.get(id) ?? new Set()).add(t.id.slice(37))); }
  }
  for (const t of things) if (t.kind === 'note' && t.data && !hidden.has(t.by) && !hidden.has(t.data.last ?? t.by)) all.push({ id: t.id, by: t.by, at: t.at, state: waits.get(t.id) ?? 'sent', note: t.data, done: done.get(t.id) ?? new Set(), rev: t.rev, last: t.data.last ?? t.by, spot: spots.get(t.id)?.data ?? null, up: spots.get(t.id)?.at ?? t.at });
  return { ready: shelf.ready, all: all.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1)) };
}

// A note hangs a little crooked, and always in the same way
const number = (id: string) => { let n = 0; for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 997; return n; };
export function tilt(id: string) { const n = number(id); return (n % 2 ? 1 : -1) * (1 + (n % 5) * 0.3); }

// --- where notes hang. The door is NOTE.wide on every phone, and all of this is measured in that ---

export const SIDE = 440, LINES = 6; // of a note, and how much of a list is shown on the door
export const MOST = { x: NOTE.wide - SIDE - 45, y: NOTE.deep } as const; // the handle stays free
const FIRST = 60, STEP = 40, COLUMNS = [18, 488] as const, OVER = 0.12; // so much of a new note may lie over another one
export type Hung = Put1 & { x: number; y: number; h: number };

// About how high it is: its words are laid out by the phone
export function highOf(n: Note) {
  const rows = n.ink ? 0 : n.list ? (n.text ? 1.25 : 0) + Math.min(LINES, n.list.length) : Math.min(LINES + 1, (n.text ?? '').split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / 14)), 0));
  return Math.max(SIDE, Math.round(110 + 74 * rows));
}
export function freeSpot(taken: readonly { x: number; y: number; h: number }[], h: number, id = ''): { x: number; y: number } {
  const n = number(id), within = (a: number, al: number, b: number, bl: number) => Math.max(0, Math.min(a + al, b + bl) - Math.max(a, b));
  for (let y = FIRST; ; y += STEP) for (const [i, x] of COLUMNS.entries()) {
    if (y >= MOST.y || taken.every((t) => within(x, SIDE, t.x, SIDE) * within(y, h, t.y, t.h) <= OVER * SIDE * h)) return { x: x + (i ? -1 : 1) * (n % 14), y: Math.min(MOST.y, y + (n % 11)) };
  }
}
// All of them, the lowest first. What nobody has given a place yet finds one by itself, the same on every phone
export function hang(all: readonly Put1[]): Hung[] {
  const out: Hung[] = [];
  for (const x of all) if (x.spot) out.push({ ...x, x: Math.min(MOST.x, x.spot.x), y: x.spot.y, h: highOf(x.note) });
  for (const x of [...all].reverse()) if (!x.spot) { const h = highOf(x.note); out.push({ ...x, ...freeSpot(out, h, x.id), h }); }
  return out.sort((a, b) => a.up - b.up || (a.id < b.id ? -1 : 1));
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
