// Two people changed the same note. Pure, tested in Node.
import { KINDS, type Note } from '@zia/shared';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const CLASH = Symbol();
// Whichever of the two was changed
const one = <T>(was: T, mine: T, theirs: T): T | typeof CLASH => (same(mine, was) || same(mine, theirs) ? theirs : same(theirs, was) ? mine : CLASH);
const sort = (n: Note) => (n.ink ? 'ink' : n.list ? 'list' : 'text');

// Null: they do not fit together, as both wrote other words in the same place
export function merge(was: Note, mine: Note, theirs: Note): Note | null {
  const paper = mine.paper === was.paper ? theirs.paper : mine.paper;
  const [a, b, c] = [was, mine, theirs].map(({ paper: _, last: __, ...rest }) => rest) as [Note, Note, Note];
  const whole = one(a, b, c);
  if (whole !== CLASH) return { ...whole, paper };
  if (sort(was) !== sort(mine) || sort(was) !== sort(theirs)) return null;
  const text = one(was.text, mine.text, theirs.text);
  if (text === CLASH) return null;
  const note: Note = { paper, ...(text && { text }) };
  if (was.ink) {
    const [before, my, their] = [was, mine, theirs].map((n) => new Set(n.ink!.map((s) => JSON.stringify(s)))) as [Set<string>, Set<string>, Set<string>];
    note.ink = [...theirs.ink!.filter((s) => { const k = JSON.stringify(s); return my.has(k) || !before.has(k); }), ...mine.ink!.filter((s) => { const k = JSON.stringify(s); return !before.has(k) && !their.has(k); })];
  } else if (was.list) {
    const [before, my, their] = [was, mine, theirs].map((n) => new Map(n.list!.map((x) => [x.k, x.t]))) as [Map<string, string>, Map<string, string>, Map<string, string>];
    note.list = [];
    for (const { k, t } of theirs.list!) {
      const old = before.get(k), m = my.get(k);
      if (m === undefined) { if (t !== old) note.list.push({ k, t }); continue; } // taken off by me, or new
      const line = one(old, m, t);
      if (line === CLASH) return null;
      note.list.push({ k, t: line! });
    }
    for (const x of mine.list!) if (!their.has(x.k) && x.t !== before.get(x.k)) note.list.push(x);
  }
  return KINDS.note.safeParse(note).success ? note : null;
}
