// New versions of the privacy policy and the terms: what this phone has not shown yet. Pure, tested in Node.
import type { TextName, TextNews } from '@zia/shared/texts';

export type Seen = Partial<Record<TextName, number>>; // the newest version of each that was shown

/** Nothing kept (null): someone has just signed in and with that agreed to what is in force, so only what is announced is new. */
export function toTell(list: TextNews[], seen: Seen | null): { tell: TextNews[]; seen: Seen } {
  const known = seen ?? newest(list.filter((x) => x.now), {});
  return { tell: list.filter((x) => x.n > (known[x.name] ?? 0)).sort((a, b) => a.name.localeCompare(b.name) || a.n - b.n), seen: known };
}
export const newest = (list: TextNews[], seen: Seen): Seen => list.reduce((s, x) => ({ ...s, [x.name]: Math.max(s[x.name] ?? 0, x.n) }), seen);

const SAYS = { privacy: 'privacy policy', terms: 'terms' } as const;
export function title(tell: TextNews[]) {
  const names = [...new Set(tell.map((x) => x.name))];
  return `Our ${names.map((n) => SAYS[n]).join(' and ')} ${tell.some((x) => !x.now) ? (names.length > 1 || names[0] === 'terms' ? 'are changing' : 'is changing') : names.length > 1 || names[0] === 'terms' ? 'have changed' : 'has changed'}`;
}
