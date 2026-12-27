import { beforeEach, describe, expect, it } from 'vitest';
import { idOf, type Put, type Thing, type ThingsMessage } from '@zia/shared';
import { chatOf, inShort, lines, mayChat, seenBy } from '../src/things/chat.ts';
import { Things } from '../src/things/things.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S = 's1';
let gone: string[] = [], disk: Map<string, string>, sent: any[], online: boolean, t: number, timers: { at: number; f: () => void }[], x: Things;
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const pass = async (ms: number) => { t += ms; const due = timers.filter((q) => q.at <= t); timers = timers.filter((q) => q.at > t); for (const d of due) d.f(); await settle(); };
const make = () => new Things({
  load: async (n) => disk.get(n) ?? null, save: async (n, v) => void (v === null ? disk.delete(n) : disk.set(n, v)),
  send: (_, text) => { if (online) sent.push(JSON.parse(text)); return online; },
  gone: (id) => void gone.push(id),
  now: () => t, later: (ms, f) => { const q = { at: t + ms, f }; timers.push(q); return () => { timers = timers.filter((y) => y !== q); }; },
});
const msg = (n: number, by: string, text: string, more = {}): Thing => ({ id: ID(n), kind: 'msg', by, at: 1_000 * n, rev: n, data: { text, ...more } });
const hear = async (m: ThingsMessage) => { x.heard(S, m); await settle(); };
const texts = () => chatOf(x.get(S), 'mum').messages.map((m) => m.text);
const puts = () => sent.filter((m) => m.put).map((m) => m.put as Put[]);
async function begin() { online = true; await x.opened(S); await hear({ things: [], fresh: true, rev: 0, end: true }); }

beforeEach(async () => { disk = new Map(); sent = []; online = false; t = 1e9; timers = []; x = make(); x.start('mum'); x.spaces([S]); await settle(); });

describe('what waits on this phone', () => {
  it('is shown at once, and sent when the internet is back, in order and once', async () => {
    x.put(S, 'msg', ID(1), { text: 'one' });
    x.put(S, 'msg', ID(2), { text: 'two' });
    expect(chatOf(x.get(S), 'mum').messages.map((m) => [m.text, m.state])).toEqual([['one', 'waiting'], ['two', 'waiting']]);
    expect(sent).toEqual([]);
    await begin();
    expect(sent[0]).toEqual({ since: 0 });
    expect(puts()).toEqual([[{ id: ID(1), kind: 'msg', data: { text: 'one' } }, { id: ID(2), kind: 'msg', data: { text: 'two' } }]]);
    await hear({ things: [msg(1, 'mum', 'one'), msg(2, 'mum', 'two')], rev: 2 });
    await hear({ ok: [ID(1), ID(2)], no: [] });
    expect(chatOf(x.get(S), 'mum').messages.every((m) => m.state === 'sent')).toBe(true);
    expect(disk.has('s1.out')).toBe(false);
    await x.opened(S);
    await hear({ things: [], rev: 2 });
    expect(puts()).toHaveLength(1);
  });

  it('survives a restart, and a line that broke before the answer came', async () => {
    x.put(S, 'msg', ID(1), { text: 'one' });
    await settle();
    x = make(); x.start('mum'); x.spaces([S]); await settle();
    expect(texts()).toEqual(['one']);
    await begin();
    online = false; await x.opened(S);
    online = true; await x.opened(S);
    await hear({ things: [msg(1, 'mum', 'one')], rev: 1 }); // it had arrived
    expect(puts()).toHaveLength(2); // sent again: the server counts it once
    await hear({ ok: [ID(1)], no: [] });
    expect(texts()).toEqual(['one']);
  });

  it('is not anyone else’s, and goes with the family', async () => {
    x.put(S, 'msg', ID(1), { text: 'one' });
    await hear({ things: [msg(5, 'dad', 'hi')], fresh: true, rev: 5 });
    await pass(1_000);
    expect([...disk.keys()].sort()).toEqual(['s1', 's1.out']);
    const y = make(); y.start('dad'); y.spaces([S]); await settle();
    expect(y.get(S).things.size).toBe(0);
    x.spaces([]);
    await settle();
    expect(disk.size).toBe(0);
  });

  it('is one change when changed again, and nothing when taken back', async () => {
    x.put(S, 'msg', ID(1), { text: 'oops' });
    x.put(S, 'msg', ID(1), null);
    x.put(S, 'quiet', idOf.quiet('mum'), { until: 5 });
    x.put(S, 'quiet', idOf.quiet('mum'), { until: 9 });
    await begin();
    expect(puts()).toEqual([[{ id: 'quiet:mum', kind: 'quiet', data: { until: 9 } }]]);
    x.put(S, 'quiet', idOf.quiet('mum'), { until: 11 }); // while the other is on its way
    expect(puts()).toHaveLength(1);
    await hear({ ok: ['quiet:mum'], no: [] });
    expect(puts()[1]).toEqual([{ id: 'quiet:mum', kind: 'quiet', data: { until: 11 } }]);
  });

  it('keeps a photo back until it is there, and says when there is no room for it', async () => {
    await begin();
    x.put(S, 'msg', ID(1), { text: '', pic: { w: 3, h: 4, print: 'x' } }, true);
    x.put(S, 'msg', ID(2), { text: 'two' });
    expect(puts()).toEqual([[{ id: ID(2), kind: 'msg', data: { text: 'two' } }]]);
    x.release(S, ID(1), false, true);
    const one = () => chatOf(x.get(S), 'mum').messages.find((m) => m.id === ID(1))!;
    expect([one().state, inShort(one())]).toEqual(['full', 'Photo']);
    x.again(S, ID(1)); // it goes with its photo, not before
    expect(one().state).toBe('waiting');
    expect(x.get(S).waiting.find((w) => w.id === ID(1))!.held).toBe(true);
    await hear({ ok: [ID(2)], no: [] });
    x.release(S, ID(1), true);
    expect(puts()[1]).toEqual([{ id: ID(1), kind: 'msg', data: { text: '', pic: { w: 3, h: 4, print: 'x' } } }]);
  });

  it('waits when told to slow down, and says so when it is refused', async () => {
    await begin();
    x.put(S, 'msg', ID(1), { text: 'one' });
    await hear({ ok: [], no: [{ id: ID(1), why: 'slow' }] });
    expect(puts()).toHaveLength(1);
    await pass(3_000);
    expect(puts()).toHaveLength(2);
    await hear({ ok: [], no: [{ id: ID(1), why: 'no' }] });
    expect(chatOf(x.get(S), 'mum').messages[0]!.state).toBe('failed');
    await pass(60_000);
    expect(puts()).toHaveLength(2);
    x.again(S, ID(1));
    expect(puts()).toHaveLength(3);
    x.put(S, 'react', idOf.react(ID(9), 'mum'), { e: '👍' });
    await hear({ ok: [ID(1)], no: [] });
    await hear({ ok: [], no: [{ id: idOf.react(ID(9), 'mum'), why: 'no' }] });
    expect(x.get(S).waiting).toEqual([]);
  });

  it('waits for its photo, which has to go first', async () => {
    await begin();
    const photo = { at: null, taken: 5, w: 3, h: 4 };
    x.put(S, 'moment', ID(1), photo, true);
    expect(puts()).toEqual([]);
    x.again(S, ID(1)); // still not without the photo
    expect(puts()).toEqual([]);
    x.release(S, ID(1), true);
    expect(puts()).toEqual([[{ id: ID(1), kind: 'moment', data: photo }]]);
    x.put(S, 'moment', ID(2), photo, true);
    x.release(S, ID(2), false); // the photo was refused
    expect(x.get(S).waiting.find((w) => w.id === ID(2))).toMatchObject({ failed: true, held: true });
    x.put(S, 'moment', ID(2), null);
    expect(x.get(S).waiting.map((w) => w.id)).toEqual([ID(1)]);
  });

  it('goes in batches of twenty', async () => {
    for (let i = 1; i <= 45; i++) x.put(S, 'msg', ID(i), { text: `${i}` });
    await begin();
    for (let k = 0; k < 3; k++) await hear({ ok: puts().at(-1)!.map((p) => p.id), no: [] });
    expect(puts().map((p) => p.length)).toEqual([20, 20, 5]);
  });
});

describe('the copy on this phone', () => {
  it('is there without internet, and only what is new is fetched', async () => {
    await begin();
    await hear({ things: [msg(1, 'dad', 'one'), msg(2, 'dad', 'two')], rev: 2 });
    await pass(1_000);
    x = make(); x.start('mum'); x.spaces([S]); await settle();
    expect(texts()).toEqual(['one', 'two']);
    expect(x.get(S).ready).toBe(true);
    online = true; await x.opened(S);
    expect(sent.at(-1)).toEqual({ since: 2 });
    await hear({ things: [{ ...msg(1, 'dad', ''), data: null, rev: 3 }, msg(4, 'dad', 'four')], rev: 4 });
    expect(texts()).toEqual(['two', 'four']);
    await hear({ things: [msg(4, 'dad', 'four')], fresh: true, rev: 5, end: true }); // someone left
    expect(texts()).toEqual(['four']);
  });

  it('fetches older messages once, and keeps the last 500', async () => {
    await begin();
    await hear({ things: Array.from({ length: 600 }, (_, i) => msg(i + 100, 'dad', `${i}`)), fresh: true, rev: 700, end: false });
    x.older(S); x.older(S);
    expect(sent.filter((m) => m.older)).toEqual([{ older: 100 }]);
    await hear({ older: [msg(50, 'dad', 'old')], end: true });
    x.older(S);
    expect(sent.filter((m) => m.older)).toHaveLength(1);
    expect(texts()).toHaveLength(601);
    await pass(1_000);
    const copy = JSON.parse(disk.get(S)!);
    expect(copy.things).toHaveLength(500);
    expect(copy.end).toBe(false);
  });
});

describe('the chat', () => {
  const shelf = (...things: Thing[]) => ({ things: new Map(things.map((q) => [q.id, q])), waiting: [], ready: true, end: true, loading: false });
  it('counts what is new, and says who has seen what', () => {
    const c = chatOf(shelf(msg(1, 'dad', 'a'), msg(2, 'mum', 'b'), msg(3, 'dad', 'c'), { id: 'seen:mum', kind: 'seen', by: 'mum', at: 0, rev: 4, data: { rev: 2 } }, { id: 'seen:dad', kind: 'seen', by: 'dad', at: 0, rev: 5, data: { rev: 2 } }), 'mum');
    expect(c.unread).toBe(1);
    expect(seenBy(c.messages[1]!, c, ['mum', 'dad', 'gran'])).toEqual(['dad']);
    expect(c.last?.text).toBe('c');
  });
  it('puts reactions and answers together, without people who are hidden', () => {
    const like = (n: number, by: string, e: '👍' | '❤️', rev: number): Thing => ({ id: idOf.react(ID(n), by), kind: 'react', by, at: 0, rev, data: { e } });
    const all = [msg(1, 'dad', 'a'), msg(2, 'gran', 'b', { re: ID(1) }), msg(3, 'gran', 'c', { re: ID(77) }), like(1, 'gran', '👍', 5), like(1, 'mum', '👍', 6), like(1, 'dad', '❤️', 7)];
    const c = chatOf(shelf(...all), 'mum');
    expect(c.messages[0]!.reactions).toEqual([{ e: '👍', by: ['gran', 'mum'] }, { e: '❤️', by: ['dad'] }]);
    expect(c.messages[1]!.re).toEqual({ id: ID(1), by: 'dad', text: 'a' });
    expect(c.messages[2]!.re!.by).toBeNull();
    const h = chatOf(shelf(...all, { id: idOf.hide('mum', 'dad'), kind: 'hide', by: 'mum', at: 0, rev: 8, data: {} }), 'mum');
    expect(h.messages.map((m) => m.by)).toEqual(['gran', 'gran']);
    expect(h.messages[0]!.re).toEqual({ id: ID(1), by: null, text: '' });
  });
  it('is for children only when allowed', () => {
    const c = chatOf(shelf({ id: 'chat:kid', kind: 'chat', by: 'mum', at: 0, rev: 1, data: { on: true } }), 'kid');
    expect([mayChat('child', c, 'kid'), mayChat('child', c, 'other'), mayChat('adult', c, 'other')]).toEqual([true, false, true]);
  });
  it('stands together by day and person', () => {
    const day = 86_400_000, c = chatOf(shelf({ ...msg(1, 'dad', 'a'), at: day }, { ...msg(2, 'dad', 'b'), at: day + 1_000 }, { ...msg(3, 'mum', 'c'), at: day + 2_000 }, { ...msg(4, 'dad', 'd'), at: 3 * day }), 'mum');
    expect(lines(c.messages, 'mum').map((l) => ('day' in l ? 'day' : [l.m.text, l.name, l.face, l.foot]))).toEqual(['day', ['a', true, false, false], ['b', false, true, true], ['c', false, false, true], 'day', ['d', true, true, true]]);
  });
});

describe('photos that only phones have', () => {
  it('go when our server says so, and not while the messages are still coming in', async () => {
    gone = [];
    await begin();
    await hear({ things: [msg(1, 'dad', 'a'), msg(2, 'dad', 'b')], rev: 2 });
    expect(x.get(S).end).toBe(true);
    await hear({ things: [{ ...msg(1, 'dad', ''), rev: 3, data: null } as Thing], rev: 3 });
    expect(gone).toEqual([ID(1)]);
    await hear({ things: [msg(4, 'dad', 'c')], fresh: true }); // the first part of all
    expect(x.get(S).end).toBe(false);
    await hear({ things: [msg(2, 'dad', 'b')], rev: 4, end: true });
    expect(x.get(S).end).toBe(true);
    expect(gone).toEqual([ID(1)]);
  });
});
