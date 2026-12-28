// Who a message mentions. It is part of what the message says, so it travels inside the lock: our server never learns of it.
// Pure, tested in Node.
import { ALL, MENTIONS, type Mention } from '@zia/shared';

export type Named = { id: string; name: string };
export type Spot = { i: number; n: number; you: boolean }; // where in the text, and whether it means this person
export const EVERYONE: Named = { id: ALL, name: 'Everyone' };

const LETTER = '[\\p{L}\\p{M}\\p{N}_]', exact = (s: string) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const inLink = (text: string, i: number) => /https?:\/\/\S*$/i.test(text.slice(0, i));

// Every “@Name” of someone who reads here, chosen from the list or typed in full. Two people of one name: both
export function mentionsIn(text: string, people: readonly Named[]): Mention[] {
  if (!text.includes('@')) return [];
  const all = [...people.filter((p) => p.name), EVERYONE], names = [...new Set(all.map((p) => p.name))].sort((a, b) => b.length - a.length); // “Mum Tan” before “Mum”
  const out: Mention[] = [];
  for (const m of text.matchAll(new RegExp(`(?<!${LETTER})@(${names.map(exact).join('|')})(?!${LETTER})`, 'giu'))) {
    if (m[0].length > 100 || inLink(text, m.index)) continue; // no name is that long, and a message with one would not be taken
    const same = (p: Named) => new RegExp(`^${exact(p.name)}$`, 'iu').test(m[1]!);
    for (const p of all) if (same(p) && out.length < MENTIONS) out.push({ who: p.id, i: m.index, n: m[0].length });
  }
  return out;
}

// What came from another phone is only believed where it fits the text
export function spotsOf(text: string, at: readonly Mention[] | undefined, by: string, me: string | null): Spot[] {
  const out: Spot[] = [];
  for (const { who, i, n } of [...(at ?? [])].sort((a, b) => a.i - b.i)) {
    const you = by !== me && (who === ALL || who === me), last = out.at(-1);
    if (last && last.i === i && last.n === n) { last.you ||= you; continue; }
    if (text[i] !== '@' || i + n > text.length || (last && i < last.i + last.n)) continue;
    out.push({ i, n, you });
  }
  return out;
}

// The text in pieces, in their order
export function pieces(text: string, spots: readonly Spot[]): { t: string; spot?: Spot }[] {
  const out: { t: string; spot?: Spot }[] = [];
  let from = 0;
  for (const spot of spots) {
    if (spot.i > from) out.push({ t: text.slice(from, spot.i) });
    out.push({ t: text.slice(spot.i, (from = spot.i + spot.n)), spot });
  }
  if (from < text.length) out.push({ t: text.slice(from) });
  return out;
}

// Whom one may mean while writing: `from` is where the @ stands. Null: nobody is being mentioned here
export function asking(text: string, cursor: number, people: readonly Named[]): { from: number; who: Named[] } | null {
  const m = new RegExp(`(?<!${LETTER})@([^@\\n]{0,40})$`, 'u').exec(text.slice(0, cursor));
  if (!m || inLink(text, m.index)) return null;
  const q = m[1]!.toLowerCase(), fits = (p: Named) => { const name = p.name.toLowerCase(); return name.startsWith(q) || (!!q && name.split(/\s+/).some((w) => w.startsWith(q))); };
  const who = [...people.filter((p) => p.name), ...(people.length > 1 ? [EVERYONE] : [])].filter(fits);
  return who.length ? { from: m.index, who } : null;
}
export function chosen(text: string, cursor: number, from: number, name: string) {
  const start = `${text.slice(0, from)}@${name} `;
  return { text: start + text.slice(cursor).replace(/^ /, ''), cursor: start.length };
}
