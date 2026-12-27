import { describe, expect, it } from 'vitest';
import { slots } from '../src/tabs';

describe('the bottom bar', () => {
  it('fills its width, whichever tab is open', () => {
    for (const on of [0, 2, 4]) {
      const { open, small, at } = slots(340, on, 5, 120);
      expect([open, small]).toEqual([120, 55]);
      expect(at[4]! + (on === 4 ? open : small)).toBe(340);
      at.slice(1).forEach((x, i) => expect(x - at[i]!).toBe(i === on ? open : small));
    }
  });
  it('leaves room for a finger on a narrow phone with large letters', () => expect(slots(270, 1, 5, 150)).toMatchObject({ open: 110, small: 40 }));
});
