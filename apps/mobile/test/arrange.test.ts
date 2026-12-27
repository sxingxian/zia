import { describe, expect, it } from 'vitest';
import { column, fitting } from '../src/map/arrange.ts';

const all = [{ id: 'find', keep: 4 }, { id: 'bus', keep: 5 }, { id: 'in', keep: 3 }, { id: 'out', keep: 3 }, { id: 'north', keep: 2 }, { id: 'home', keep: 1 }];
const at = (card: number, room = 659) => fitting(all, card, true, room).map((b) => b.id).join(' '); // a phone 735 points high

describe('the buttons on the map', () => {
  it('make way one after the other as the card grows, both zoom buttons at once', () => {
    expect([200, 319, 320, 364, 408, 496, 540].map((card) => at(card))).toEqual(['find bus in out north home', 'find bus in out north home', 'find bus in out north', 'find bus in out', 'find bus', 'bus', '']);
  });
  it('never reach above the room there is', () => {
    for (let card = 0; card < 700; card += 7) { const n = fitting(all, card, true, 659).length; if (n) expect(card + column(n, true)).toBeLessThanOrEqual(659); }
  });
  it('have the place of the SOS button too where there is none', () => {
    expect(column(6, true) - column(6, false)).toBe(60);
    expect(column(0, true)).toBe(60);
  });
});
