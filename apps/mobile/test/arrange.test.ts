import { describe, expect, it } from 'vitest';
import { arrange, SOS_ROOM } from '../src/map/arrange.ts';

describe('the buttons on the map', () => {
  const at = (card: number) => arrange(card, 246, SOS_ROOM, 659); // a phone 735 points high
  it('stand above the SOS button, then beside it, then make way', () => {
    expect([200, 327, 328, 413, 414].map(at)).toEqual(['above', 'above', 'beside', 'beside', 'hidden']);
  });
  it('leave the SOS button alone on the way, where there are no others', () => {
    expect(arrange(600, 0, SOS_ROOM, 200)).toBe('above');
  });
});
