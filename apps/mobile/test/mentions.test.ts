import { describe, expect, it } from 'vitest';
import { ALL, KINDS } from '@zia/shared';
import { chatOf, meant } from '../src/things/chat.ts';
import { asking, chosen, mentionsIn, pieces, spotsOf } from '../src/things/mentions.ts';

const people = [{ id: 'mum', name: 'Mum' }, { id: 'tan', name: 'Mum Tan' }, { id: 'lim', name: 'Uncle (Lim) +1' }, { id: 'zoe', name: 'Zoë' }, { id: 'none', name: '' }];
const who = (text: string) => mentionsIn(text, people).map((m) => `${m.who} ${text.slice(m.i, m.i + m.n)}`);

describe('whom a message mentions', () => {
  it('finds names chosen or typed, the longest first', () => {
    expect(who('@Mum Tan and @mum, see @Uncle (Lim) +1!')).toEqual(['tan @Mum Tan', 'mum @mum', 'lim @Uncle (Lim) +1']);
    expect(who('hi @ZOË’s dad')).toEqual(['zoe @ZOË']);
    expect(who('@everyone dinner')).toEqual([`${ALL} @everyone`]);
  });
  it('leaves other words alone', () => {
    for (const t of ['me@mum.com', '@Mummy', '@Mum2', 'https://x.com/@Mum', '@', 'Mum', '@Zo']) expect(who(t)).toEqual([]);
  });
  it('means both when two share a name', () => {
    const two = [{ id: 'a', name: 'Mei' }, { id: 'b', name: 'mei' }], at = mentionsIn('@Mei hi', two);
    expect(at.map((m) => m.who)).toEqual(['a', 'b']);
    expect(spotsOf('@Mei hi', at, 'x', 'b')).toEqual([{ i: 0, n: 4, you: true }]);
  });
  it('never makes a message that is not taken', () => {
    const text = Array(60).fill('@Mum').join(' ');
    expect(KINDS.msg.safeParse({ text, names: mentionsIn(text, people) }).success).toBe(true);
    expect(mentionsIn(`@${'a'.repeat(120)}`, [{ id: 'x', name: 'a'.repeat(120) }])).toEqual([]);
  });
});

describe('what is shown', () => {
  it('believes another phone only where it fits', () => {
    const t = 'hi @Mum ok';
    expect(spotsOf(t, [{ who: 'mum', i: 0, n: 4 }, { who: 'mum', i: 3, n: 99 }, { who: 'mum', i: 3, n: 4 }, { who: 'dad', i: 3, n: 5 }], 'dad', 'mum')).toEqual([{ i: 3, n: 4, you: true }]);
    expect(spotsOf('@Everyone hi', [{ who: ALL, i: 0, n: 9 }], 'mum', 'mum')).toEqual([{ i: 0, n: 9, you: false }]);
  });
  it('loses no letter', () => {
    const t = '😀 @Mum, @Everyone', p = pieces(t, spotsOf(t, mentionsIn(t, people), 'x', 'mum'));
    expect(p.map((x) => x.t)).toEqual(['😀 ', '@Mum', ', ', '@Everyone']);
    expect(pieces('plain', [])).toEqual([{ t: 'plain' }]);
  });
});

describe('the list while writing', () => {
  const names = (t: string, at = t.length) => asking(t, at, people)?.who.map((p) => p.name);
  it('comes with @ and follows what is typed', () => {
    expect(names('@')).toEqual(['Mum', 'Mum Tan', 'Uncle (Lim) +1', 'Zoë', 'Everyone']);
    expect(names('so @ta')).toEqual(['Mum Tan']);
    expect(names('@mum t')).toEqual(['Mum Tan']);
    expect(names('@Mum hello')).toBeUndefined();
    expect(names('me@m')).toBeUndefined();
    expect(names('hi')).toBeUndefined();
    expect(asking('@', 1, [people[0]!])?.who.map((p) => p.name)).toEqual(['Mum']);
  });
  it('puts the name where the @ was', () => {
    expect(chosen('hi @mu ok', 6, 3, 'Mum')).toEqual({ text: 'hi @Mum ok', cursor: 8 });
    expect(chosen('@', 1, 0, 'Mum')).toEqual({ text: '@Mum ', cursor: 5 });
  });
});

it('a message carries its mentions into the chat, and a broken one does not lose its words', () => {
  const data = (names: unknown) => KINDS.msg.parse({ text: '@Mum hi', names });
  const chat = (d: object, me: string) => chatOf({ things: new Map([['m', { id: 'm', kind: 'msg', by: 'dad', at: 1, rev: 1, data: d }]]), waiting: [], ready: true, end: true, loading: false, phones: [], lacks: false } as never, me).messages[0]!;
  expect(meant(chat(data([{ who: 'mum', i: 0, n: 4 }]), 'mum'))).toBe(true);
  expect(meant(chat(data([{ who: 'mum', i: 0, n: 4 }]), 'lena'))).toBe(false);
  expect(chat(data([{ who: 'mum', i: 5, n: 4 }]), 'mum')).toMatchObject({ text: '@Mum hi' });
});
