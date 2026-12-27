import { describe, expect, it } from 'vitest';
import { KINDS, NOTE, type Thing } from '@zia/shared';
import { add, columns, full, notesOf, pathOf, tilt } from '../src/notes/notes.ts';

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
  it('fills its columns evenly, and hangs a note the same way every time', () => {
    expect(columns([3, 1, 1, 1], (x) => x, 2)).toEqual([[3], [1, 1, 1]]);
    expect(tilt(ID(1))).toBe(tilt(ID(1)));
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
