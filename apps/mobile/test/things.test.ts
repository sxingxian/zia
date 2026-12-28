import { beforeEach, describe, expect, it } from 'vitest';
import { idOf, isLocked, KINDS, type LockState, type Passed, type Put, type Thing, type ThingsMessage } from '@zia/shared';
import { choose, chatOf, inShort, lines, mayChat, seenBy } from '../src/things/chat.ts';
import { Things } from '../src/things/things.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S = 's1', PIC = { w: 3, h: 4, print: '0'.repeat(64), key: `${'A'.repeat(43)}=` };
// A lock that locks nothing, but keeps what it opened as the real one does (modules/zia-lock)
const PHONE = 'a'.repeat(32);
let kept: Map<string, Thing>, turn: number | null, trying: string | null, asked: any[], info: number;
const list = () => [...kept.values()];
async function lock(question: object): Promise<any> {
  const q = question as any;
  asked.push(q);
  const cards = [{ user: 'mum', phone: PHONE }];
  switch (q.do) {
    case 'me': return { phone: PHONE };
    case 'phones': return turn === null ? null : { phones: cards, turn };
    case 'start': case 'join': case 'tidy': trying = `s${++info}`; return { s: trying, info: 'i' };
    case 'undo': trying = null; return {};
    case 'seal': return turn === null ? { fault: 'outside' } : { s: q.data, c: 'c', turn };
    case 'drop': for (const t of list()) if ((q.before && t.at < q.before) || (q.people && !q.people.includes(t.by)) || (!q.before && !q.people)) kept.delete(t.id); return {};
    case 'said': { const all = list().filter((t) => t.kind === 'msg' && t.rev < q.before).sort((a, b) => a.rev - b.rev), some = all.slice(-q.n); return { things: [...some, ...list().filter((t) => t.kind === 'react')], end: some.length === all.length, rev: Math.max(0, ...list().map((t) => t.rev)) }; }
    case 'merge': return { added: 1 };
    case 'hear': {
      const things = [];
      for (const w of q.rows) {
        if (w.kind === 'lock') { turn = w.s === trying || turn !== null ? w.rev : null; if (w.s === trying) trying = null; continue; }
        const x = { id: w.id, kind: w.kind, by: w.by, at: w.at, rev: w.rev, data: w.s ? (turn === null ? { shut: true } : JSON.parse(w.s)) : null } as Thing;
        if (x.data) kept.set(x.id, x); else kept.delete(x.id);
        things.push(x);
      }
      return { things, turn, phones: turn === null ? null : cards };
    }
  }
}
const onWay = (q: Thing): Passed => (isLocked(q.kind) ? { ...q, data: q.data && { s: JSON.stringify(q.data), c: 'c' } } : q) as Passed;
const room = (more: Partial<LockState> = {}): LockState => ({ turn: turn ?? 0, v: 0, tidy: false, stay: [{ user: 'mum', phone: PHONE }], people: ['mum', 'dad', 'gran', 'kid'], ...more });
let gone: string[] = [], disk: Map<string, string>, sent: any[], online: boolean, t: number, timers: { at: number; f: () => void }[], x: Things;
const settle = async () => { for (let i = 0; i < 400; i++) await Promise.resolve(); };
const pass = async (ms: number) => { t += ms; const due = timers.filter((q) => q.at <= t); timers = timers.filter((q) => q.at > t); for (const d of due) d.f(); await settle(); };
let ids = 900;
const make = () => new Things({
  id: () => ID(++ids),
  load: async (n) => disk.get(n) ?? null, save: async (n, v) => void (v === null ? disk.delete(n) : disk.set(n, v)),
  send: (_, text) => { if (online) sent.push(JSON.parse(text)); return online; },
  gone: (id) => void gone.push(id), lock,
  now: () => t, later: (ms, f) => { const q = { at: t + ms, f }; timers.push(q); return () => { timers = timers.filter((y) => y !== q); }; },
});
const msg = (n: number, by: string, text: string, more = {}): Thing => ({ id: ID(n), kind: 'msg', by, at: 1_000 * n, rev: n, data: { text, ...more } });
const hear = async (m: { things: Thing[]; fresh?: true; rev?: number } | Exclude<ThingsMessage, { things: unknown }>) => { x.heard(S, 'things' in m ? { ...m, things: m.things.map(onWay) } : m); await settle(); };
const texts = () => chatOf(x.get(S), 'mum').messages.map((m) => m.text);
const puts = () => sent.filter((m) => m.put).map((m) => (m.put as any[]).map((p) => (isLocked(p.kind) && p.data ? { ...p, data: JSON.parse(p.data.s), ...(p.data.p && { p: p.data.p }) } : p)) as Put[]);
async function begin() { online = true; await x.opened(S); await hear({ things: [], fresh: true, rev: 0 }); await hear({ lock: room() }); }

beforeEach(async () => { kept = new Map(); turn = 0; trying = null; asked = []; info = 0; disk = new Map(); sent = []; online = false; t = 1e9; timers = []; x = make(); x.start('mum'); x.spaces([S]); await settle(); });

describe('what waits on this phone', () => {
  it('is shown at once, and sent when the internet is back, in order and once', async () => {
    x.put(S, 'msg', ID(1), { text: 'one' });
    await settle();
    x.put(S, 'msg', ID(2), { text: 'two' });
    await settle();
    expect(chatOf(x.get(S), 'mum').messages.map((m) => [m.text, m.state])).toEqual([['one', 'waiting'], ['two', 'waiting']]);
    expect(sent).toEqual([]);
    await begin();
    expect(sent[0]).toEqual({ since: 0, phone: PHONE });
    expect(puts()).toEqual([[{ id: ID(1), kind: 'msg', data: { text: 'one' } }, { id: ID(2), kind: 'msg', data: { text: 'two' } }]]);
    await hear({ things: [msg(1, 'mum', 'one'), msg(2, 'mum', 'two')], rev: 2 });
    await hear({ ok: [ID(1), ID(2)], no: [] });
    expect(chatOf(x.get(S), 'mum').messages.every((m) => m.state === 'sent')).toBe(true);
    expect(disk.has('s1.out')).toBe(false);
    await x.opened(S);
    await hear({ things: [], rev: 2 }); await hear({ lock: room() });
    expect(puts()).toHaveLength(1);
  });

  it('survives a restart, and a line that broke before the answer came', async () => {
    x.put(S, 'msg', ID(1), { text: 'one' });
    await settle();
    await settle();
    x = make(); x.start('mum'); x.spaces([S]); await settle();
    expect(texts()).toEqual(['one']);
    await begin();
    online = false; await x.opened(S);
    online = true; await x.opened(S);
    await hear({ things: [msg(1, 'mum', 'one')], rev: 1 }); await hear({ lock: room() }); // it had arrived
    expect(puts()).toHaveLength(2); // sent again: the server counts it once
    await hear({ ok: [ID(1)], no: [] });
    expect(texts()).toEqual(['one']);
  });

  it('is not anyone else’s, and goes with the family', async () => {
    x.put(S, 'msg', ID(1), { text: 'one' });
    await settle();
    await hear({ things: [msg(5, 'dad', 'hi')], fresh: true, rev: 5 });
    await pass(1_000);
    expect([...disk.keys()].sort()).toEqual(['s1', 's1.out']);
    kept.clear(); const y = make(); y.start('dad'); y.spaces([S]); await settle();
    expect(y.get(S).things.size).toBe(0);
    x.spaces([]);
    await settle();
    expect(disk.size).toBe(0);
  });

  it('is one change when changed again, and nothing when taken back', async () => {
    x.put(S, 'msg', ID(1), { text: 'oops' });
    await settle();
    x.put(S, 'msg', ID(1), null);
    await settle();
    x.put(S, 'quiet', idOf.quiet('mum'), { until: 5 });
    await settle();
    x.put(S, 'quiet', idOf.quiet('mum'), { until: 9 });
    await settle();
    await begin();
    expect(puts()).toEqual([[{ id: 'quiet:mum', kind: 'quiet', data: { until: 9 } }]]);
    x.put(S, 'quiet', idOf.quiet('mum'), { until: 11 }); // while the other is on its way
    await settle();
    expect(puts()).toHaveLength(1);
    await hear({ ok: ['quiet:mum'], no: [] });
    expect(puts()[1]).toEqual([{ id: 'quiet:mum', kind: 'quiet', data: { until: 11 } }]);
  });

  it('keeps a photo back until it is there, and says when there is no room for it', async () => {
    await begin();
    x.put(S, 'msg', ID(1), { text: '', pic: PIC }, true);
    await settle();
    x.put(S, 'msg', ID(2), { text: 'two' });
    await settle();
    expect(puts()).toEqual([[{ id: ID(2), kind: 'msg', data: { text: 'two' } }]]);
    x.release(S, ID(1), false, true);
    await settle();
    const one = () => chatOf(x.get(S), 'mum').messages.find((m) => m.id === ID(1))!;
    expect([one().state, inShort(one())]).toEqual(['full', 'Photo']);
    x.again(S, ID(1)); // it goes with its photo, not before
    await settle();
    expect(one().state).toBe('waiting');
    expect(x.get(S).waiting.find((w) => w.id === ID(1))!.held).toBe(true);
    await hear({ ok: [ID(2)], no: [] });
    x.release(S, ID(1), true);
    await settle();
    expect(puts()[1]).toEqual([{ id: ID(1), kind: 'msg', data: { text: '', pic: PIC } }]);
  });

  it('waits when told to slow down, and says so when it is refused', async () => {
    await begin();
    x.put(S, 'msg', ID(1), { text: 'one' });
    await settle();
    await hear({ ok: [], no: [{ id: ID(1), why: 'slow' }] });
    expect(puts()).toHaveLength(1);
    await pass(3_000);
    expect(puts()).toHaveLength(2);
    await hear({ ok: [], no: [{ id: ID(1), why: 'no' }] });
    expect(chatOf(x.get(S), 'mum').messages[0]!.state).toBe('failed');
    await pass(60_000);
    expect(puts()).toHaveLength(2);
    x.again(S, ID(1));
    await settle();
    expect(puts()).toHaveLength(3);
    x.put(S, 'react', idOf.react(ID(9), 'mum'), { e: '👍' });
    await settle();
    await hear({ ok: [ID(1)], no: [] });
    await hear({ ok: [], no: [{ id: idOf.react(ID(9), 'mum'), why: 'no' }] });
    expect(x.get(S).waiting).toEqual([]);
  });

  it('waits for its photo, which has to go first', async () => {
    await begin();
    const photo = { at: null, taken: 5, w: 3, h: 4 };
    x.put(S, 'moment', ID(1), photo, true);
    await settle();
    expect(puts()).toEqual([]);
    x.again(S, ID(1)); // still not without the photo
    await settle();
    expect(puts()).toEqual([]);
    x.release(S, ID(1), true);
    await settle();
    expect(puts()).toEqual([[{ id: ID(1), kind: 'moment', data: photo }]]);
    x.put(S, 'moment', ID(2), photo, true);
    await settle();
    x.release(S, ID(2), false); // the photo was refused
    await settle();
    expect(x.get(S).waiting.find((w) => w.id === ID(2))).toMatchObject({ failed: true, held: true });
    x.put(S, 'moment', ID(2), null);
    await settle();
    expect(x.get(S).waiting.map((w) => w.id)).toEqual([ID(1)]);
  });

  it('goes in batches of twenty', async () => {
    for (let i = 1; i <= 45; i++) x.put(S, 'msg', ID(i), { text: `${i}` });
    await settle();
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
    expect(sent.at(-1)).toEqual({ since: 2, phone: PHONE });
    await hear({ things: [{ ...msg(1, 'dad', ''), data: null, rev: 3 }, msg(4, 'dad', 'four')], rev: 4 });
    expect(texts()).toEqual(['two', 'four']);
    await hear({ things: [msg(4, 'dad', 'four')], fresh: true, rev: 5 }); // someone left
    expect(texts()).toEqual(['two', 'four']); // messages are only on the phones, so those stay
  });

  it('reads older messages from the lock, a page at a time', async () => {
    await begin();
    await hear({ things: Array.from({ length: 200 }, (_, i) => msg(i + 1, 'dad', `${i + 1}`)), rev: 200 });
    await pass(1_000);
    expect(JSON.parse(disk.get(S)!).things).toEqual([]); // no message lies anywhere else
    x = make(); x.start('mum'); x.spaces([S]); await settle();
    expect([texts().length, x.get(S).end]).toEqual([100, false]);
    x.older(S); x.older(S);
    expect(x.get(S).loading).toBe(true);
    await settle();
    expect([texts().length, x.get(S).end, x.get(S).loading]).toEqual([160, false, false]);
    x.older(S); await settle();
    expect([texts()[0], texts().length, x.get(S).end]).toEqual(['1', 200, true]);
    x.older(S); await settle();
    expect(asked.filter((q) => q.do === 'said')).toHaveLength(4);
  });

  it('asks for the rest again when the phone has cleared it, but not for the messages', async () => {
    await begin();
    await hear({ things: [msg(7, 'dad', 'hi')], rev: 7 });
    disk.clear();
    x = make(); x.start('mum'); x.spaces([S]); await settle();
    expect([texts(), x.get(S).ready]).toEqual([['hi'], false]);
    online = true; await x.opened(S);
    expect(sent.at(-1)).toEqual({ since: 7, afresh: true, phone: PHONE });
  });
});

describe('the chat', () => {
  const shelf = (...things: Thing[]) => ({ things: new Map(things.map((q) => [q.id, q])), waiting: [], ready: true, end: true, loading: false, phones: [], lacks: false });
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
  it('takes a video only with its first picture', () => {
    const pic = { w: 640, h: 360, print: 'a'.repeat(64), key: btoa('b'.repeat(32)) }, video = { ms: 6_000, bytes: 25_000, key: pic.key, round: true };
    const of = (data: object) => KINDS.msg.safeParse({ text: '', ...data }).success;
    expect([of({ pic, video }), of({ video }), of({ pic, video: { ...video, bytes: 200_000_000 } }), of({ pic, video, file: { name: 'a.pdf', bytes: 1, key: pic.key } })]).toEqual([true, false, false, false]);
    const m = chatOf(shelf(msg(1, 'dad', '', { pic, video }), msg(2, 'mum', 'Nice', { re: ID(1) })), 'mum').messages;
    expect([m[0]!.video, inShort(m[0]!)]).toEqual([video, 'Video note']);
  });
  it('carries a plan with its words, and nothing else beside it', () => {
    const plan = { id: '00000000-0000-4000-8000-000000000001', day: '2027-01-02' }, ok = (d: object) => KINDS.msg.safeParse(d).success;
    expect([ok({ text: 'Camping', plan }), ok({ text: '', plan }), ok({ text: 'Camping', plan: { ...plan, day: 'monday' } }), ok({ text: 'Camping', plan, poll: { of: [{ k: 'rice', t: 'Rice' }, { k: 'soup', t: 'Soup' }], many: false } })]).toEqual([true, false, false, false]);
    expect(chatOf(shelf({ id: ID(1), kind: 'msg', by: 'dad', at: 1, rev: 1, data: { text: 'Camping', plan } }), 'mum').messages[0]).toMatchObject({ text: 'Camping', plan });
  });
  it('counts votes: one each unless more are allowed, only answers that are there, and closed only by who asked', () => {
    const vote = (by: string, of: string[], rev: number, over?: true): Thing => ({ id: idOf.vote(ID(1), by), kind: 'vote', by, at: 0, rev, data: { of, ...(over && { over }) } });
    const poll = (many: boolean, ...votes: Thing[]) => chatOf(shelf({ id: ID(1), kind: 'msg', by: 'dad', at: 1, rev: 1, data: { text: 'Dinner?', poll: { of: [{ k: 'rice', t: 'Rice' }, { k: 'soup', t: 'Soup' }], many } } }, ...votes), 'mum').messages[0]!.poll!;
    const one = poll(false, vote('gran', ['rice', 'soup'], 2), vote('mum', ['soup'], 3), vote('kid', ['nothing'], 4, true));
    expect(one).toMatchObject({ over: false, voted: 2, mine: ['soup'], of: [{ by: ['gran'] }, { by: ['mum'] }] });
    expect([choose(one, 'rice'), choose(one, 'soup')]).toEqual([['rice'], []]);
    const two = poll(true, vote('mum', ['soup'], 3), vote('gran', ['rice', 'soup'], 5), vote('dad', [], 6, true));
    expect(two).toMatchObject({ over: true, voted: 2, of: [{ by: ['gran'] }, { by: ['mum', 'gran'] }] });
    expect(choose(two, 'rice')).toEqual(['soup', 'rice']);
  });
  it('is for children only when allowed', () => {
    const c = chatOf(shelf({ id: 'chat:kid', kind: 'chat', by: 'mum', at: 0, rev: 1, data: { on: true } }), 'kid');
    expect([mayChat('child', c, 'kid'), mayChat('child', c, 'other'), mayChat('adult', c, 'other')]).toEqual([true, false, true]);
  });
  it('stands together by day and person', () => {
    const day = 86_400_000, c = chatOf(shelf({ ...msg(1, 'dad', 'a'), at: day }, { ...msg(2, 'dad', 'b'), at: day + 1_000 }, { ...msg(3, 'mum', 'c'), at: day + 2_000 }, { ...msg(4, 'dad', 'd'), at: 3 * day }), 'mum');
    expect(lines(c.messages, 'mum').map((l) => ('day' in l ? 'day' : 'note' in l ? l.note : [l.m.text, l.name, l.face, l.foot]))).toEqual(['day', ['a', true, false, false], ['b', false, true, true], ['c', false, false, true], 'day', ['d', true, true, true]]);
  });
  it('names a day once, also when a message was written before the ones above it', () => {
    const day = 86_400_000, c = chatOf(shelf({ ...msg(1, 'dad', 'a'), at: day }, { ...msg(2, 'dad', 'b'), at: 2 * day }, { ...msg(3, 'mum', 'late'), at: day + 9_000 }, { ...msg(4, 'dad', 'c'), at: 2 * day + 9_000 }, { ...msg(5, 'dad', 'd'), at: 3 * day }), 'mum');
    expect(lines(c.messages, 'mum').map((l) => ('day' in l ? new Date(l.day).getDate() - new Date(day).getDate() : 'm' in l && l.m.text))).toEqual([0, 'a', 1, 'b', 'late', 'c', 2, 'd']);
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
    await hear({ things: [msg(4, 'dad', 'c')], fresh: true }); // someone left: the messages of the others stay
    await hear({ things: [], rev: 4 });
    expect(texts()).toEqual(['b', 'c']);
    expect(gone).toEqual([ID(1)]);
  });
});

describe('the lock', () => {
  const said = (what: 'door' | 'lock') => sent.filter((m) => m[what]);
  it('is entered before anything is written, and what needs no lock does not wait for that', async () => {
    turn = null;
    x = make(); x.start('mum'); x.spaces([S]); await settle();
    x.put(S, 'msg', ID(1), { text: 'one' });
    x.put(S, 'quiet', idOf.quiet('mum'), { until: 5 });
    online = true; await x.opened(S);
    await hear({ things: [], fresh: true, rev: 3 }); await hear({ lock: room({ turn: 2, stay: [] }) });
    expect(puts().map((p) => p.map((q) => q.kind))).toEqual([['quiet']]);
    expect(said('door')).toEqual([{ door: true }]);
    await hear({ door: { info: 'x', turn: 2 } });
    expect(said('lock')[0]).toEqual({ lock: { s: 's1', info: 'i', turn: 2, v: 0, tidy: false } });
    await hear({ ok: ['quiet:mum'], no: [] });
    expect(puts()).toHaveLength(1);
    x.heard(S, { things: [{ id: 'lock:4', kind: 'lock', by: 'mum', at: 1, rev: 4, data: { s: 's1', phone: PHONE } }], rev: 4 });
    await hear({ lock: room({ turn: 4 }) });
    expect(sent.find((m) => m.put && m.turn)).toMatchObject({ put: [{ id: ID(1) }], turn: 4 });
  });
  it('tries again when someone was faster, and begins the lock when nobody is in', async () => {
    turn = null;
    x = make(); x.start('mum'); x.spaces([S]); await settle();
    online = true; await x.opened(S);
    await hear({ things: [], fresh: true, rev: 0 }); await hear({ lock: room({ turn: 0, stay: [] }) });
    await hear({ door: { info: null, turn: 0 } });
    expect(asked.at(-1).do).toBe('start');
    await hear({ lock: room({ turn: 1, stay: [{ user: 'dad', phone: 'b'.repeat(32) }] }) });
    expect(asked.at(-1).do).toBe('undo');
    await hear({ door: { info: 'x', turn: 1 } });
    expect(asked.at(-1)).toEqual({ do: 'join', space: S, info: 'x' });
    expect(said('lock').map((m) => m.lock.turn)).toEqual([0, 1]);
    await hear({ lock: room({ turn: 1, stay: [] }) }); // our server was busy
    expect(said('door')).toHaveLength(2);
    await pass(6_000);
    expect(said('door')).toHaveLength(3);
  });
  it('takes out who may not read any more before it writes, and keeps nothing of them', async () => {
    await begin();
    await hear({ things: [msg(1, 'dad', 'a'), msg(2, 'gran', 'b')], rev: 2 });
    await hear({ lock: room({ v: 1, tidy: true, people: ['mum', 'dad'] }) });
    expect(texts()).toEqual(['a']);
    expect(said('lock')[0].lock).toMatchObject({ turn: 0, v: 1, tidy: true });
    x.put(S, 'msg', ID(3), { text: 'c' }); await settle();
    expect(puts()).toEqual([]);
    x.heard(S, { things: [{ id: 'lock:5', kind: 'lock', by: 'mum', at: 1, rev: 5, data: { s: 's1', phone: PHONE } }], rev: 5 });
    await hear({ lock: room({ turn: 5, v: 2, people: ['mum', 'dad'] }) });
    expect(sent.at(-1)).toMatchObject({ put: [{ id: ID(3) }], turn: 5 });
    await hear({ ok: [], no: [{ id: ID(3), why: 'late' }] });
    await pass(200);
    expect(puts()).toHaveLength(2);
  });
  it('says what this phone cannot open in one line, and does not count it', () => {
    const shut = (n: number) => ({ id: ID(n), kind: 'shut' as const, by: 'dad', at: 86_400_000, rev: n, data: {} });
    const c = chatOf({ things: new Map([shut(1), shut(2), { ...msg(3, 'dad', 'c'), at: 86_400_000 }, { id: 'lock:4', kind: 'phone' as const, by: 'dad', at: 0, rev: 4, data: { phone: PHONE } }].map((q) => [q.id, q])), waiting: [], ready: true, end: true, loading: false, phones: [], lacks: false }, 'mum');
    expect(c.unread).toBe(1);
    expect(lines(c.messages, 'mum', c.moved).slice(1)).toMatchObject([{ shut: 2 }, { m: { text: 'c' } }, { note: 'lock:4', by: 'dad' }]);
  });
  it('notices what a new phone lacks, and takes it in page by page', async () => {
    const stamp = (n: number) => ({ id: ID(n), kind: 'msg' as const, by: 'mum', at: n, rev: n, c: 'c' });
    await begin(); // it has nothing
    expect(sent.at(-1)).toEqual({ stamps: Number.MAX_SAFE_INTEGER });
    await hear({ things: [msg(9, 'dad', 'new')], rev: 9 });
    await hear({ stamps: [stamp(9), stamp(8)], end: false });
    expect(x.get(S).lacks).toBe(true);
    const done = x.merge(S); await settle();
    await hear({ stamps: [stamp(9), stamp(8)], end: false });
    expect(sent.at(-1)).toEqual({ stamps: 8 });
    kept.set(ID(7), msg(7, 'dad', 'old'));
    await hear({ stamps: [stamp(7)], end: true });
    expect([await done, texts(), x.get(S).lacks]).toEqual([2, ['old', 'new'], false]);
  });
});

describe('a note that others change too', () => {
  const list = (...t: string[]) => ({ paper: 'yellow' as const, list: t.map((x) => ({ k: x.padEnd(4, '0'), t: x })) });
  const note = (rev: number, data: object | null): Thing => ({ id: ID(1), kind: 'note', by: 'dad', at: 5, rev, data }) as Thing;
  const last = () => puts().at(-1)! as (Put & { was?: number })[];
  it('stays whose it is, and says what it was made from', async () => {
    await begin(); await hear({ things: [note(3, list('milk'))], rev: 3 });
    x.put(S, 'note', ID(1), list('milk', 'eggs'), false, undefined, { rev: 3, note: list('milk') });
    expect(x.get(S).things.get(ID(1))).toMatchObject({ by: 'dad', at: 5, data: { last: 'mum' } });
    await settle();
    expect(last()).toEqual([{ id: ID(1), kind: 'note', data: list('milk', 'eggs'), was: 3 }]);
  });
  it('gets both changes when someone was faster', async () => {
    await begin(); await hear({ things: [note(3, list('milk'))], rev: 3 });
    x.put(S, 'note', ID(1), list('milk', 'eggs'), false, undefined, { rev: 3, note: list('milk') });
    await settle();
    await hear({ things: [note(4, { ...list('milk', 'rice'), last: 'gran' })], rev: 4 }); await hear({ ok: [], no: [{ id: ID(1), why: 'old' }] });
    expect(last()).toEqual([{ id: ID(1), kind: 'note', data: list('milk', 'rice', 'eggs'), was: 4 }]);
    await hear({ things: [note(5, { ...list('milk', 'rice', 'eggs'), last: 'mum' })], rev: 5 }); await hear({ ok: [ID(1)], no: [] });
    expect(x.get(S).waiting).toEqual([]);
  });
  it('is put together after a time without internet, and changed twice in that time', async () => {
    await begin(); await hear({ things: [note(3, list('milk'))], rev: 3 });
    online = false;
    x.put(S, 'note', ID(1), list('milk', 'eggs'), false, undefined, { rev: 3, note: list('milk') });
    x.put(S, 'note', ID(1), list('milk', 'eggs', 'tea'), false, undefined, { rev: 9e15, note: list('milk', 'eggs') });
    await settle();
    x = make(); x.start('mum'); x.spaces([S]); await settle(); online = true;
    await x.opened(S); await hear({ things: [note(8, list('milk', 'rice'))], rev: 8 }); await hear({ lock: room() });
    expect(last()).toEqual([{ id: ID(1), kind: 'note', data: list('milk', 'rice', 'eggs', 'tea'), was: 8 }]);
  });
  it('becomes a note of its own when it was taken down, or when both wrote other words', async () => {
    await begin(); await hear({ things: [note(3, list('milk')), { id: idOf.spot(ID(1)), kind: 'spot', by: 'dad', at: 5, rev: 4, data: { x: 100, y: 100 } }], rev: 4 });
    online = false;
    x.put(S, 'note', ID(1), { paper: 'pink', text: 'Mine' }, false, undefined, { rev: 3, note: list('milk') });
    await settle(); online = true;
    await x.opened(S); await hear({ things: [note(8, { paper: 'pink', text: 'Theirs' })], rev: 8 }); await hear({ lock: room() });
    const [a, b] = last();
    expect(a).toEqual({ id: expect.not.stringMatching(ID(1)), kind: 'note', data: { paper: 'pink', text: 'Mine' } });
    expect(b).toEqual({ id: idOf.spot(a!.id), kind: 'spot', data: { x: 40, y: 190 } });
    expect(x.get(S).things.get(ID(1))!.data).toMatchObject({ text: 'Theirs' });
  });
  it('waits for a change of this phone that is still on its way', async () => {
    await begin();
    x.put(S, 'note', ID(1), list('milk')); await settle();
    x.put(S, 'note', ID(1), list('milk', 'eggs'), false, undefined, { rev: 9e15, note: list('milk') });
    await x.opened(S); await hear({ things: [], rev: 0 }); await hear({ lock: room() }); // the line broke before the answer came
    expect(last()).toEqual([{ id: ID(1), kind: 'note', data: list('milk') }]);
    await hear({ things: [{ ...note(6, list('milk')), by: 'mum' } as Thing], rev: 6 }); await hear({ ok: [ID(1)], no: [] });
    expect(last()).toEqual([{ id: ID(1), kind: 'note', data: list('milk', 'eggs'), was: 6 }]);
  });
});
