import { describe, expect, it } from 'vitest';
import { KINDS, NOTE, type Thing } from '@zia/shared';
import { merge } from '../src/notes/merge.ts';
import { add, freeSpot, full, hang, highOf, MOST, notesOf, pathOf, SIDE, tilt } from '../src/notes/notes.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const note = (n: number, by: string, at: number): Thing => ({ id: ID(n), kind: 'note', by, at, rev: n, data: { paper: 'pink', text: 'Hi', list: [{ k: 'milk', t: 'milk' }] } });
const tick = (n: number, by: string, on: boolean): Thing => ({ id: `${ID(n)}:milk`, kind: 'tick', by, at: 0, rev: 50, data: { on } });
const shelf = (things: Thing[]) => ({ things: new Map(things.map((t) => [t.id, t])), waiting: [{ id: ID(2) }], ready: true }) as never;

describe('the fridge door', () => {
  it('has the newest note first, with what is ticked', () => {
    const { all } = notesOf(shelf([note(1, 'dad', 1), note(2, 'mum', 2), tick(1, 'mum', true), tick(2, 'mum', false)]));
    expect(all.map((n) => [n.id, n.state, [...n.done]])).toEqual([[ID(2), 'waiting', []], [ID(1), 'sent', ['milk']]]);
  });
  it('leaves out whom someone hides', () => {
    expect(notesOf(shelf([note(1, 'dad', 1), { id: 'hide:mum:dad', kind: 'hide', by: 'mum', at: 0, rev: 3, data: {} } as never])).all).toEqual([]);
  });
  it('leaves out what someone hidden wrote on another’s note', () => {
    const x = note(1, 'dad', 1), changed = { ...x, data: { ...(x.data as object), last: 'gran' } } as Thing;
    expect(notesOf(shelf([changed])).all[0]).toMatchObject({ by: 'dad', last: 'gran' });
    expect(notesOf(shelf([changed, { id: 'hide:mum:gran', kind: 'hide', by: 'mum', at: 0, rev: 3, data: {} } as never])).all).toEqual([]);
  });
  it('hangs notes where they were put, the one moved last on top, and finds room for the others', () => {
    const spot = (n: number, at: number, x: number, y: number): Thing => ({ id: `${ID(n)}:@`, kind: 'spot', by: 'mum', at, rev: 60, data: { x, y } });
    const all = hang(notesOf(shelf([note(1, 'dad', 1), note(2, 'mum', 2), note(3, 'mum', 3), spot(1, 9, 100, 100), spot(2, 5, 120, 110)])).all);
    expect(all.map((n) => n.id)).toEqual([ID(3), ID(2), ID(1)]);
    expect(all[2]).toMatchObject({ x: 100, y: 100 });
    expect(all[0]!.x).toBeGreaterThan(470); expect(all[0]!.y).toBeGreaterThan(200); // beside them, only a little over them
  });
  it('has room for a full door, and always beside the handle', () => {
    const taken: { x: number; y: number; h: number }[] = [];
    for (let i = 0; i < NOTE.each; i++) taken.push({ ...freeSpot(taken, 660, ID(i)), h: 660 });
    for (const t of taken) { expect(KINDS.spot.safeParse({ x: t.x, y: t.y }).success).toBe(true); expect(t.x).toBeLessThanOrEqual(MOST.x); }
    expect(Math.max(...taken.map((t) => t.y))).toBeLessThan(MOST.y);
    expect(highOf({ paper: 'pink', text: 'Hi' })).toBe(SIDE);
  });
  it('hangs a note the same way every time', () => {
    expect(tilt(ID(1))).toBe(tilt(ID(1)));
  });
});
describe('two people who change one note', () => {
  const was = { paper: 'yellow' as const, text: 'Shopping', list: [{ k: 'milk', t: 'milk' }, { k: 'eggs', t: 'eggs' }] };
  it('both have their lines on it', () => {
    expect(merge(was, { ...was, list: [{ k: 'eggs', t: 'ten eggs' }, { k: 'mine', t: 'tea' }] }, { ...was, paper: 'pink', last: 'gran', list: [...was.list, { k: 'hers', t: 'rice' }] }))
      .toEqual({ paper: 'pink', text: 'Shopping', list: [{ k: 'eggs', t: 'ten eggs' }, { k: 'hers', t: 'rice' }, { k: 'mine', t: 'tea' }] });
  });
  it('take off what one of them took off, but not what the other wrote on', () => {
    expect(merge(was, { ...was, list: [was.list[1]!] }, { ...was, list: [{ k: 'milk', t: 'oat milk' }] })).toEqual({ ...was, list: [{ k: 'milk', t: 'oat milk' }] });
  });
  it('draw together, also when one takes a line back', () => {
    const [a, b, c] = [1, 2, 3].map((n) => ({ c: 0, p: [n, n] })) as { c: number; p: number[] }[];
    expect(merge({ paper: 'blue', ink: [a!] }, { paper: 'blue', ink: [b!] }, { paper: 'blue', ink: [a!, c!] })).toEqual({ paper: 'blue', ink: [c, b] });
  });
  it('do not get mixed up where both wrote other words', () => {
    expect(merge({ paper: 'blue', text: 'a' }, { paper: 'blue', text: 'b' }, { paper: 'blue', text: 'c' })).toBeNull();
    expect(merge(was, { ...was, list: [{ k: 'milk', t: 'x' }] }, { ...was, list: [{ k: 'milk', t: 'y' }] })).toBeNull();
    expect(merge(was, { paper: 'yellow', text: 'Hi' }, { ...was, text: 'Food' })).toBeNull();
    expect(merge(was, was, { paper: 'yellow', text: 'Hi' })).toEqual({ paper: 'yellow', text: 'Hi' });
  });
  it('never make a note that is too full', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ k: `${n}x${String(i).padStart(3, '0')}`, t: 'x' }));
    expect(merge(was, { ...was, list: [...was.list, ...many(20)] }, { ...was, list: [...was.list, ...many(19)] })).toBeNull();
  });
});
describe('drawing', () => {
  it('keeps to the paper, in whole numbers, without a resting finger', () => {
    let p = add([], -5.4, 1_200);
    p = add(p, 2, 999);
    expect(p).toEqual([0, 1000]);
    expect(add(p, 40.6, 900)).toEqual([0, 1000, 41, 900]);
  });
  it('makes a dot, a line and a curve', () => {
    expect(pathOf([5, 6])).toBe('M5 6L5.1 6');
    expect(pathOf([0, 0, 10, 10])).toBe('M0 0L10 10');
    expect(pathOf([0, 0, 10, 10, 20, 0])).toBe('M0 0Q10 10 15 5L20 0');
  });
  it('stops before the server would refuse it', () => {
    const stroke = { c: 0, p: Array<number>(3_990).fill(1) }, ink = [stroke, stroke, stroke];
    expect(full(ink)).toBe(false);
    expect(full([...ink, stroke])).toBe(true);
    expect(KINDS.note.safeParse({ paper: 'pink', ink }).success).toBe(true);
    expect(NOTE.points).toBe(6_000);
  });
});
