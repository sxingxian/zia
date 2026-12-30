import { describe, expect, it } from 'vitest';
import { FAR, pulled, sideways } from '../src/things/pull.ts';

describe('pulling a message to answer it', () => {
  it('begins only when it goes clearly to the left', () => {
    expect(sideways(-14, 3)).toBe(true);
    expect(sideways(-14, 10)).toBe(false); // the list scrolls
    expect(sideways(-6, 0)).toBe(false); // a tap that shook
    expect(sideways(30, 0)).toBe(false);
  });
  it('follows the finger, and never goes far beyond the point where it answers', () => {
    expect(pulled(-30)).toBe(-30);
    expect(pulled(20)).toBe(0);
    expect(pulled(-FAR)).toBe(-FAR);
    expect(pulled(-80)).toBeLessThan(-FAR);
    expect(pulled(-500)).toBeGreaterThan(-73);
  });
});
