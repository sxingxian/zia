import { describe, expect, it } from 'vitest';
import type { TextNews } from '@zia/shared/texts';
import { newest, title, toTell } from '../src/texts/news';

const v = (name: TextNews['name'], n: number, now = true): TextNews => ({ name, n, starts: '2027-02-01', now, news: 'New' });

describe('new versions of our texts', () => {
  it('are told once', () => {
    const list = [v('privacy', 3, false), v('privacy', 2), v('terms', 1)];
    const { tell } = toTell(list, { privacy: 1, terms: 1 });
    expect(tell.map((x) => x.n)).toEqual([2, 3]);
    expect(toTell(list, newest(tell, { privacy: 1, terms: 1 })).tell).toEqual([]);
    expect(toTell([v('privacy', 3)], { privacy: 3 }).tell).toEqual([]); // told before its day, not again on it
  });
  it('are no news to someone who has just signed in, but for what is announced', () => {
    expect(toTell([v('privacy', 3, false), v('privacy', 2)], null)).toEqual({ tell: [v('privacy', 3, false)], seen: { privacy: 2 } });
    expect(toTell([], null)).toEqual({ tell: [], seen: {} });
    expect(toTell([v('terms', 1)], {}).tell).toHaveLength(1);
  });
  it('are named', () => {
    expect([title([v('privacy', 2)]), title([v('terms', 2, false)]), title([v('privacy', 2), v('terms', 2)])]).toEqual(['Our privacy policy has changed', 'Our terms are changing', 'Our privacy policy and terms have changed']);
  });
});
