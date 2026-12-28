// The family's messages, in the real Durable Object in Miniflare.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { backblaze, type Cloud } from './backblaze';
import { PHOTO } from './photo.fixtures';
import { idOf, isLocked, type LockRow, type LockState, type No, type Rules, type Thing, type ThingsMessage } from '@zia/shared';

type Push = { to: string; title: string; body: string; channelId: string };
let pushed: Push[] = [];
let mf: Miniflare;
const cloud: Cloud = new Map();
const here = new URL('.', import.meta.url).pathname;

beforeAll(async () => {
  const out = await build({
    stdin: {
      resolveDir: here,
      contents: `import { durableRooms } from '../src/room';
        import { FamilyRoom as Real } from '../src/room';
        export class FamilyRoom extends Real { async clock(now) { this.things.tidy(now); await this.things.sweep(); } }
        export default { async fetch(req, env) {
          const bytes = (x) => (x?.b64 ? Uint8Array.from(atob(x.b64), (c) => c.charCodeAt(0)) : x);
          const rooms = durableRooms(env.ROOMS), url = new URL(req.url), space = url.pathname;
          if (req.method === 'PATCH') return Response.json(await rooms.keepFull(space, url.searchParams.get('as'), url.searchParams.get('id'), req.body)); // as the Worker does: the photo runs through
          if (req.method === 'PUT') { const [what, ...args] = await req.json(); let r = rooms[what] ? await rooms[what](space, ...args.map(bytes)) : await env.ROOMS.get(env.ROOMS.idFromName(space))[what](...args); return Response.json(r instanceof Uint8Array ? { size: r.length } : r?.picture ? { ...r, picture: r.picture.length } : r ?? null); }
          if (req.method === 'POST') { await rooms.sync(space, await req.json()); return new Response('ok'); }
          return rooms.connect(space, url.searchParams.get('as'), url.searchParams.get('session'), req);
        } };`,
    },
    bundle: true, write: false, format: 'esm', external: ['cloudflare:workers', 'node:*'],
    plugins: [{ name: 'faster', setup: (b) => b.onLoad({ filter: /api\/src\/things\.ts$/ }, async ({ path }) => {
      const code = (await readFile(path, 'utf8')).replace('PING_GAP = 60_000', 'PING_GAP = 600').replace('PAGE = 100', 'PAGE = 4').replace('BURST = 60', 'BURST = 30').replace('REFILL = 4', 'REFILL = 50').replace('free: 1e9, plus: 5e9', 'free: 2_000, plus: 7_000_000').replace('PICTURES_DAY = 500', 'PICTURES_DAY = 6').replace('=> nextReminder(p, now);', '=> (nextReminder(p, now) === null ? null : now + 400);'); // a reminder comes at once
      if (!['PING_GAP = 600;', 'PAGE = 4;', 'BURST = 30, REFILL = 50;', 'null : now + 400', 'free: 2_000, plus: 7_000_000', 'PICTURES_DAY = 6;'].every((x) => code.includes(x))) throw new Error('things.ts has other numbers now');
      return { contents: code, loader: 'ts' };
    }) }],
  });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: out.outputFiles[0]!.text, compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'],
    bindings: { ENVIRONMENT: 'development', DATABASE_URL: 'postgres://u:p@h.neon.tech/x', KEYS_SECRET: '7'.repeat(64), PHOTOS_KEY: 'id:key' },
    outboundService: async (req: Request) => {
      if (req.url.includes('backblaze')) return backblaze(req, cloud);
      const all = (await req.json()) as Push[];
      pushed.push(...all);
      return Response.json({ data: all.map(() => ({ status: 'ok', id: 'x' })) });
    },
    durableObjects: { ROOMS: { className: 'FamilyRoom', useSQLite: true } },
  }));
  await mf.ready;
}, 60_000);
afterAll(() => mf.dispose());

let n = 0;
type P = Partial<Rules['people'][number]> & { id: string };
const person = (id: string, more: Partial<P> = {}): P => ({ id, name: id[0]!.toUpperCase() + id.slice(1), role: 'adult', ...more });
const mum = person('mum', { role: 'owner' }), dad = person('dad', { role: 'guardian' }), gran = person('gran'), kid = person('kid', { role: 'child' });
const sync = (room: string, rev: number, people: P[], plan?: Rules['plan'], more: { ends?: number } = {}) =>
  mf.dispatchFetch(`http://x${room}`, { method: 'POST', body: JSON.stringify({ rev, plan, ...more, people: people.map((p) => ({ sharing: true, pausedUntil: null, phones: [], ...p })) }) });
const bucket = (id: string) => [...cloud.keys()].map((k) => k.split('/').slice(1).join('/')).filter((k) => k.startsWith(id));
const ask = async (room: string, ...call: unknown[]) => (await mf.dispatchFetch(`http://x${room}`, { method: 'PUT', body: JSON.stringify(call) })).json();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => unknown) => { for (let i = 0; i < 150 && !ok(); i++) await wait(20); expect(ok()).toBeTruthy(); };

// The lock of the app is Rust (apps/mobile/modules/zia-lock) and is tested there. Here is a pretend one: it locks nothing, but
// makes the same promise about what is inside, comes in, and takes others out when the room asks for it
const K = Buffer.alloc(32, 7).toString('base64');
const promise = (id: string, kind: string, by: string, data: string) => createHmac('sha256', Buffer.alloc(32, 7)).update(Buffer.concat([id, kind, by, data].flatMap((p) => { const b = Buffer.from(p), n = Buffer.alloc(4); n.writeUInt32BE(b.length); return [n, b]; }))).digest('base64');
type Prints = { big?: string; full?: string; parts?: string[] };
const lockUp = (id: string, kind: string, by: string, data: unknown, p?: Prints) => ({ s: Buffer.from(JSON.stringify(data)).toString('base64'), c: promise(id, kind, by, JSON.stringify(data)), ...(p && { p }) });
const proofOf = (data: unknown) => ({ data: JSON.stringify(data), k: K });
const nameOf = (session: string) => createHash('md5').update(session).digest('hex');

// A phone: keeps what it hears, by the same rules as the app
async function phone(room: string, user: string, since: number | null = 0, { session = `${user}-${randomUUID()}`, lock = true } = {}) {
  const res = await mf.dispatchFetch(`http://x${room}?as=${user}&session=${session}`, { headers: { upgrade: 'websocket' } });
  const ws = res.webSocket!, me = nameOf(session);
  const s = { things: new Map<string, Thing>(), locks: [] as LockRow[], lock: null as LockState | null, turn: 0, rev: 0, fresh: 0, got: 0, no: [] as No[], ok: [] as string[], closed: 0, wants: [] as { ask: string; id: string; size: string }[], back: false, me, session };
  const say = (v: unknown) => ws.send(JSON.stringify(v));
  ws.addEventListener('close', (e) => { s.closed = e.code; });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data)) as ThingsMessage;
    if ('want' in m) s.wants.push(m.want);
    if ('back' in m) s.back = true;
    if ('no' in m) { s.no.push(...m.no); s.ok.push(...m.ok); }
    if ('lock' in m) {
      s.lock = m.lock; s.turn = m.lock.turn;
      if (lock && !m.lock.stay.some((p) => p.phone === me)) say({ lock: { s: 'aW4=', info: 'aW5mbw==', turn: m.lock.turn, v: m.lock.v, tidy: false } });
      else if (lock && m.lock.tidy) say({ lock: { s: 'b3V0', info: 'aW5mbw==', turn: m.lock.turn, v: m.lock.v, tidy: true } });
    }
    if (!('things' in m)) return;
    s.got++;
    if (m.fresh) { for (const [id, t] of s.things) if (!isLocked(t.kind)) s.things.delete(id); s.fresh++; }
    for (const t of m.things) {
      if (t.kind === 'lock') { s.locks.push(t); s.turn = t.rev; }
      else if (!t.data) for (const id of [...s.things.keys()]) { if (id === t.id || id.startsWith(`${t.id}:`)) s.things.delete(id); }
      else s.things.set(t.id, (isLocked(t.kind) ? { ...t, data: 's' in t.data ? JSON.parse(Buffer.from(t.data.s!, 'base64').toString()) : { text: '(gone)' } } : t) as Thing);
    }
    if (m.rev !== undefined) s.rev = m.rev;
  });
  ws.accept();
  const inside = () => s.lock?.stay.some((p) => p.phone === me);
  const put = (kind: string, id: string, data: unknown, p?: Prints) => say({ put: [{ id, kind, data: data && isLocked(kind) ? lockUp(id, kind, user, data, p) : data }], turn: s.turn });
  if (since !== null) { say({ since, phone: me }); await until(() => s.rev || s.got); await wait(20); if (s.lock && lock) await until(() => inside() && !s.lock!.tidy); }
  return Object.assign(s, { say, put, inside, close: () => ws.close(), write: (text: string, re?: string) => { const id = randomUUID(); put('msg', id, { text, ...(re && { re }) }); return id; }, texts: () => [...s.things.values()].filter((t) => t.kind === 'msg').map((t) => (t.data as { text: string }).text) });
}
async function family(...people: P[]) { const r = `/things-${n++}`; await sync(r, 1, people); return r; }

describe('messages', () => {
  it('reach everyone, stamped by the server, and count once', async () => {
    const r = await family(mum, gran), [a, b] = [await phone(r, 'mum'), await phone(r, 'gran')];
    const id = a.write('Dinner at 7?');
    await until(() => b.things.get(id) && a.things.get(id));
    expect(b.things.get(id)).toMatchObject({ kind: 'msg', by: 'mum', data: { text: 'Dinner at 7?' } });
    expect(Math.abs(b.things.get(id)!.at - Date.now())).toBeLessThan(5_000);
    expect(b.rev).toBe(a.rev);
    const got = b.got;
    a.put('msg', id, { text: 'Dinner at 7?' }); // sent again after a lost answer
    a.put('msg', id, { text: 'something else' }); // nor does it change what was said: locked again, the same words look different
    await wait(150);
    expect(b.got).toBe(got);
    expect(a.texts()).toEqual(['Dinner at 7?']);
    expect(a.ok).toEqual([id, id, id]); // so the phone stops sending it
    b.put('msg', id, { text: 'I am Mum' });
    await until(() => b.no.length);
    expect(b.no).toEqual([{ id, why: 'no' }]);
    expect(a.texts()).toEqual(['Dinner at 7?']);
  });

  it('bring a phone that was away up to date, with what was deleted', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), b = await phone(r, 'gran');
    const [one, two] = [a.write('one'), a.write('two')];
    await until(() => b.things.size === 2);
    b.close();
    a.put('msg', one, null);
    for (const t of ['three', 'four', 'five', 'six', 'seven']) a.write(t);
    await until(() => a.things.size === 6);
    const c = await phone(r, 'gran', b.rev, { session: b.session });
    await until(() => c.texts().length === 5);
    expect(c.fresh).toBe(0);
    expect(c.texts()).toEqual(['three', 'four', 'five', 'six', 'seven']);
    expect(c.things.has(two)).toBe(false); // it has that one already
    // a new phone could not open what was locked before it came in, so it hears from then on
    const d = await phone(r, 'gran');
    expect(d.texts()).toEqual([]);
    a.write('eight');
    await until(() => d.texts().length);
    expect(d.texts()).toEqual(['eight']);
  });

  it('are deleted by who wrote them or by a guardian, with the answers', async () => {
    const r = await family(mum, dad, gran), [a, b, g] = [await phone(r, 'mum'), await phone(r, 'dad'), await phone(r, 'gran')];
    const [m, x] = [a.write('from mum'), g.write('from gran')];
    await until(() => g.things.size === 2);
    g.put('react', idOf.react(m, 'gran'), { e: '❤️' });
    await until(() => a.things.has(idOf.react(m, 'gran')));
    g.put('msg', m, null);
    await until(() => g.no.length);
    b.put('msg', x, null);
    b.put('msg', m, null);
    await until(() => !g.things.has(m) && !g.things.has(x));
    g.put('react', idOf.react(m, 'gran'), { e: '👍' });
    await until(() => g.no.length === 2);
    expect(g.things.size).toBe(0);
    g.put('msg', m, { text: 'back again' });
    a.put('msg', m, { text: 'from mum' }); // its own phone was late: it stays deleted
    await wait(150);
    expect(b.texts()).toEqual([]);
  });

  it('take only what is theirs to say', async () => {
    const r = await family(mum, gran), [a, g] = [await phone(r, 'mum'), await phone(r, 'gran')];
    const m = a.write('hello');
    await until(() => g.things.has(m));
    g.put('react', idOf.react(m, 'mum'), { e: '❤️' });
    g.put('like', idOf.like(m, 'gran'), { e: '❤️' }); // that is for moments
    g.put('vote', idOf.vote(m, 'mum'), { of: ['rice'] });
    g.put('react', idOf.react(randomUUID(), 'gran'), { e: '❤️' });
    g.put('seen', idOf.seen('mum'), { rev: 1 });
    g.put('quiet', idOf.quiet('mum'), { until: 1e14 });
    g.put('hide', idOf.hide('mum', 'gran'), {});
    g.put('msg', 'not-an-id', { text: 'x' });
    g.say({ put: [{ id: randomUUID(), kind: 'msg', data: { text: 'not locked' } }], turn: g.turn });
    g.put('msg', randomUUID(), { text: 'x'.repeat(20_000) });
    await until(() => g.no.length === 10);
    expect(a.things.size).toBe(1);
    g.say({ put: [{ id: 'x', kind: 'nothing', data: {} }] });
    g.say({ put: Array.from({ length: 21 }, () => ({ id: randomUUID(), kind: 'msg', data: { text: 'x' } })) });
    await wait(100);
    expect(a.things.size).toBe(1);
  });

  it('say who has seen them, and never go back', async () => {
    const r = await family(mum, gran), [a, g] = [await phone(r, 'mum'), await phone(r, 'gran')];
    a.write('one'); const two = a.write('two');
    await until(() => g.things.has(two));
    const rev = g.things.get(two)!.rev;
    g.put('seen', idOf.seen('gran'), { rev });
    await until(() => a.things.get(idOf.seen('gran')));
    g.put('seen', idOf.seen('gran'), { rev: rev - 1 });
    await wait(100);
    expect(a.things.get(idOf.seen('gran'))!.data).toEqual({ rev });
  });

  it('keep what is private to one person from the others', async () => {
    const r = await family(mum, gran), [a, g] = [await phone(r, 'mum'), await phone(r, 'gran')], other = await phone(r, 'gran');
    g.put('hide', idOf.hide('gran', 'mum'), {});
    g.put('quiet', idOf.quiet('gran'), { until: 1e14 });
    await until(() => other.things.size === 2); // their other phone knows
    a.write('x');
    await until(() => a.things.size === 1);
    expect((await phone(r, 'mum', 1)).things.size).toBe(1);
  });

  it('slow someone down who sends too much', async () => {
    const r = await family(mum), a = await phone(r, 'mum');
    for (let i = 0; i < 60; i++) a.write(`m${i}`);
    await until(() => a.no.length);
    expect(a.no.every((x) => x.why === 'slow')).toBe(true);
    expect(a.things.size).toBeGreaterThanOrEqual(30);
  });

  it('leave apps alone that do not know about them', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), old = await phone(r, 'gran', null);
    a.write('x');
    await until(() => a.things.size);
    await wait(100);
    expect(old.got).toBe(0);
  });
});

describe('who reads the chat', () => {
  it('a child only once a guardian allows it, and no longer when it is turned off', async () => {
    const r = await family(mum, gran, kid), [a, g, k] = [await phone(r, 'mum'), await phone(r, 'gran'), await phone(r, 'kid')];
    const m = a.write('not for kids yet');
    await until(() => g.things.has(m));
    k.write('hi');
    k.put('chat', idOf.chat('kid'), { on: true });
    g.put('chat', idOf.chat('kid'), { on: true });
    await until(() => k.no.length === 2 && g.no.length === 1);
    expect(k.things.size).toBe(0);
    expect(await ask(r, 'message', 'kid', m)).toBeNull();
    expect(k.lock).toBeNull();
    a.put('chat', idOf.chat('kid'), { on: true });
    await until(() => k.inside() && a.turn === k.turn);
    expect(k.things.has(m)).toBe(false); // from before
    const n = a.write('now you can');
    await until(() => k.things.has(n));
    const h = k.write('hi');
    await until(() => a.things.has(h));
    a.put('chat', idOf.chat('kid'), { on: false });
    await until(() => a.lock!.stay.length === 2 && !a.lock!.tidy); // taken out of the lock before anyone writes again
    const got = k.texts().length;
    a.write('secret');
    await until(() => g.texts().includes('secret'));
    expect(k.texts()).toHaveLength(got);
    expect(k.texts()).not.toContain('secret');
  });

  it('someone new reads from the day they came', async () => {
    const r = await family(mum), a = await phone(r, 'mum'), old = a.write('before');
    await until(() => a.things.size);
    await sync(r, 2, [mum, gran]);
    const g = await phone(r, 'gran');
    await until(() => a.turn === g.turn);
    a.write('after');
    await until(() => g.texts().length);
    expect(g.texts()).toEqual(['after']);
    expect(await ask(r, 'message', 'gran', old, proofOf({ text: 'before' }))).toBeNull();
    g.put('react', idOf.react(old, 'gran'), { e: '👍' });
    await until(() => g.no.length);
  });

  it('nothing is left of someone who has gone, and the others see that', async () => {
    const r = await family(mum, dad, gran, kid), [a, d, g] = [await phone(r, 'mum'), await phone(r, 'dad'), await phone(r, 'gran')];
    const mine = a.write('from mum'), theirs = d.write('from dad');
    await until(() => a.things.size === 2);
    g.put('react', idOf.react(theirs, 'gran'), { e: '❤️' });
    d.put('react', idOf.react(mine, 'dad'), { e: '❤️' });
    d.put('seen', idOf.seen('dad'), { rev: 1 });
    g.put('hide', idOf.hide('gran', 'dad'), {});
    d.put('chat', idOf.chat('kid'), { on: true });
    await until(() => a.things.size === 6 && g.things.size === 7);
    await sync(r, 2, [mum, gran, kid]);
    await until(() => a.fresh === 2 && g.fresh === 2);
    for (const p of [a, g]) {
      expect(JSON.stringify([...p.things].filter(([, t]) => !isLocked(t.kind)))).not.toMatch(/\bdad\b/); // as a word: a random id can have these letters in it
      await until(() => p.lock!.people.length === 3); // it comes just after the rest
      expect(p.lock!.people.sort()).toEqual(['gran', 'kid', 'mum']); // so that the phone lets go of the messages too
      await until(() => !p.lock!.tidy && p.lock!.stay.every((x) => x.user !== 'dad'));
      expect(p.things.has(idOf.chat('kid'))).toBe(true); // what was allowed stays allowed
    }
    // a phone that was away hears of it too
    const late = await phone(r, 'gran', 1);
    await until(() => late.fresh);
    expect(late.texts()).toEqual(['from mum']);
  });
});

describe('notifications of messages', () => {
  const to = (id: string) => pushed.filter((p) => p.to.includes(id));
  const phoned = (p: P): P => ({ ...p, phones: [`ExponentPushToken[${p.id}-${n}]`] });
  it('say who, never what, and not one for each message', async () => {
    const r = await family(phoned(mum), phoned(gran), phoned(kid)), key = `-${n - 1}]`, a = await phone(r, 'mum');
    a.write('the secret plan');
    await until(() => to(`gran${key}`).length);
    expect(to(`gran${key}`)[0]).toMatchObject({ title: 'Mum', body: 'New message', channelId: 'chat' });
    a.write('two'); a.write('three');
    await until(() => to(`gran${key}`).length === 2);
    expect(to(`gran${key}`)[1]!.body).toBe('3 new messages');
    expect(to(`mum${key}`)).toHaveLength(0);
    expect(to(`kid${key}`)).toHaveLength(0); // may not use the chat
    expect(JSON.stringify(pushed)).not.toContain('secret');
  });
  it('stay away when someone wants quiet, or has read them, or does not want to read that person', async () => {
    const r = await family(phoned(mum), phoned(gran), phoned(dad), phoned(person('lena'))), key = `-${n - 1}]`;
    const [a, g, d, l] = [await phone(r, 'mum'), await phone(r, 'gran'), await phone(r, 'dad'), await phone(r, 'lena')];
    g.put('quiet', idOf.quiet('gran'), { until: Date.now() + 60_000 });
    l.put('hide', idOf.hide('lena', 'mum'), {});
    await until(() => g.things.size && l.things.size);
    const one = a.write('one');
    await until(() => to(`dad${key}`).length && d.things.has(one));
    a.write('two');
    await until(() => d.texts().length === 2);
    d.put('seen', idOf.seen('dad'), { rev: d.rev });
    await wait(900);
    expect(to(`dad${key}`)).toHaveLength(1);
    expect(to(`gran${key}`)).toHaveLength(0);
    expect(to(`lena${key}`)).toHaveLength(0);
  });
});

describe('plans', () => {
  type Phone = Awaited<ReturnType<typeof phone>>;
  const football = { title: 'Football', day: '2027-01-04', from: '17:00', to: '18:30', zone: 'Asia/Singapore', who: ['kid', 'dad'], every: 'week', until: null, remind: 60 };
  const plan = (s: Awaited<ReturnType<typeof phone>>, data: object, id: string = randomUUID()) => { s.put('plan', id, data); return id; };
  it('are for the whole family, also a child without the chat, and only their own can a child change', async () => {
    const r = await family(mum, kid), a = await phone(r, 'mum'), k = await phone(r, 'kid');
    const one = plan(a, { ...football, who: [] }), two = plan(k, { ...football, title: 'Swim', who: ['kid'] });
    await until(() => k.things.size === 2 && a.things.size === 2);
    plan(k, { ...football, title: 'No football' }, one);
    await until(() => k.no.length);
    plan(k, { ...football, title: 'Swimming', who: ['kid'] }, two);
    plan(a, { ...football, from: '18:00', to: null, who: [] }, one);
    await until(() => (a.things.get(two)?.data as { title: string }).title === 'Swimming' && (k.things.get(one)?.data as { from: string }).from === '18:00');
    expect(a.things.get(one)!.by).toBe('mum');
    k.put('plan', one, null);
    await until(() => k.no.length === 2);
    a.put('plan', two, null);
    await until(() => !k.things.has(two));
    plan(k, { ...football, title: 'Swim again', who: ['kid'] }, two); // changed without internet, and deleted by then
    await until(() => k.ok.filter((x) => x === two).length === 3);
    expect(k.things.has(two)).toBe(false);
  });
  it('can be changed by those who were chosen, and only their planner or a guardian chooses', async () => {
    const r = await family(mum, dad, gran, kid), [a, d, g, k] = (await Promise.all(['mum', 'dad', 'gran', 'kid'].map((x) => phone(r, x)))) as [Phone, Phone, Phone, Phone];
    const edit = (id: string) => (a.things.get(id)?.data as { edit?: string[] } | undefined)?.edit, title = (id: string) => (a.things.get(id)?.data as { title: string } | undefined)?.title;
    const id = plan(g, { ...football, who: [], edit: ['kid', 'stranger'] });
    await until(() => [a, d, k].every((p) => p.things.has(id)));
    expect(edit(id)).toEqual(['kid']);
    plan(k, { ...football, who: [], title: 'By the child', edit: ['kid', 'dad'] }, id); // may change it, not who else may
    await until(() => title(id) === 'By the child');
    expect(edit(id)).toEqual(['kid']);
    expect(a.things.get(id)!.by).toBe('gran');
    plan(a, { ...football, who: [], title: 'By a guardian', edit: [] }, id);
    await until(() => title(id) === 'By a guardian' && edit(id)?.length === 0);
    plan(k, { ...football, who: [], title: 'Again' }, id);
    await until(() => k.no.length);
    k.put('plan', id, null);
    await until(() => k.no.length === 2);
    const theirs = plan(a, { ...football, who: ['kid'] }); // nobody chosen: also the child it is for
    await until(() => k.things.has(theirs));
    plan(k, { ...football, who: ['kid'], title: 'Mine' }, theirs);
    await until(() => title(theirs) === 'Mine');
  });
  it('have to make sense', async () => {
    const r = await family(mum, kid), a = await phone(r, 'mum');
    const bad = [{ day: '2027-02-30' }, { from: '25:00' }, { zone: 'Mars/Olympus' }, { title: ' ' }, { remind: -1 }, { every: 'hour' }, { on: [2, 0] }, { step: 0 }, { days: 61 }];
    for (const b of bad) plan(a, { ...football, ...b });
    await until(() => a.no.length === bad.length);
    const id = plan(a, { ...football, who: ['kid', 'stranger'] });
    await until(() => a.things.has(id));
    expect((a.things.get(id)!.data as { who: string[] }).who).toEqual(['kid']);
    const gone = plan(a, { ...football, who: ['stranger'] });
    await until(() => a.things.has(gone));
    expect((a.things.get(gone)!.data as { who: string[] }).who).toEqual(['mum']); // nothing someone wrote is lost
  });
  it('tell those who take part who did it, never what', async () => {
    pushed = [];
    const at = (id: string) => ({ phones: [`ExponentPushToken[${id}]`] });
    const r = await family({ ...mum, ...at('mum') }, { ...dad, ...at('dad') }, { ...gran, ...at('gran') }, { ...kid, ...at('kid') }), a = await phone(r, 'mum');
    const id = plan(a, football);
    await until(() => pushed.length === 2);
    expect(pushed.map((p) => [p.to, p.title, p.body, p.channelId]).sort()).toEqual([['ExponentPushToken[dad]', 'Mum', 'New plan', 'plans'], ['ExponentPushToken[kid]', 'Mum', 'New plan', 'plans']]);
    expect(JSON.stringify(pushed)).not.toContain('Football');
    plan(a, { ...football, who: ['dad'] }, id);
    await until(() => pushed.length === 4);
    expect(pushed.slice(2).map((p) => p.body)).toEqual(['Changed the plans', 'Changed the plans']);
  });
  it('stay with the others when someone leaves', async () => {
    const r = await family(mum, dad, gran), g = await phone(r, 'gran'), a = await phone(r, 'mum');
    const [own, both, all] = [plan(g, { ...football, who: ['gran'] }), plan(g, { ...football, who: ['gran', 'dad'] }), plan(g, { ...football, who: [] })];
    await until(() => a.things.size === 3);
    await sync(r, 2, [mum, dad]);
    await until(() => a.fresh === 2 && a.things.size === 2);
    expect(a.things.has(own)).toBe(false);
    expect(a.things.get(both)).toMatchObject({ by: 'dad', data: { who: ['dad'] } });
    expect(a.things.get(all)).toMatchObject({ by: 'mum', data: { who: [] } });
  });
  it('ring a phone that has not heard of a plan yet, without saying what', async () => {
    pushed = [];
    const at = (id: string) => ({ phones: [`ExponentPushToken[late-${id}]`] });
    const r = await family(mum, { ...dad, ...at('dad') }, { ...kid, ...at('kid') }), a = await phone(r, 'mum');
    await phone(r, 'kid'); // has it on the phone, which reminds by itself
    plan(a, { ...football, who: [] });
    const rung = () => pushed.filter((p) => p.to.includes('late-') && p.body === 'A plan is coming up');
    await until(() => rung().length);
    expect([...new Set(rung().map((p) => `${p.to} ${p.title}`))]).toEqual(['ExponentPushToken[late-dad] Zia']);
    expect(JSON.stringify(pushed)).not.toContain('Football');
    const d = await phone(r, 'dad'); // now it knows, and we are quiet
    await until(() => d.things.size);
    await wait(100);
    const n = rung().length;
    await wait(900);
    expect(rung()).toHaveLength(n);
  });
});

describe('moments', () => {
  const beach = { text: 'First goal!', at: { lon: 103.85, lat: 1.29 }, taken: 1_798_000_000_000, w: 1600, h: 1200 };
  const pic = (n: number) => ({ b64: btoa('x'.repeat(n)) });
  const send = (r: string, who: string, id: string, small = 10, big = 300) => ask(r, 'keepPicture', who, id, pic(small), pic(big));
  it('come only after their picture, which only the family can open', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), g = await phone(r, 'gran'), id = randomUUID();
    a.put('moment', id, beach);
    await until(() => a.no.length); // there is no picture
    expect(await send(r, 'mum', id)).toBe('ok');
    expect(await send(r, 'mum', id)).toBe('ok'); // again, after a lost answer
    expect(await send(r, 'gran', id)).toBe('no'); // it is Mum's
    expect(await send(r, 'stranger', randomUUID())).toBe('no');
    expect(await ask(r, 'picture', 'gran', id, 'big')).toBeNull(); // not shown yet
    a.put('moment', id, beach);
    await until(() => g.things.has(id));
    expect(g.things.get(id)).toMatchObject({ kind: 'moment', by: 'mum', data: beach });
    expect([await ask(r, 'picture', 'gran', id, 'small'), await ask(r, 'picture', 'gran', id, 'big'), await ask(r, 'picture', 'stranger', id, 'big')]).toEqual([{ size: 10 }, { size: 300 }, null]);
    g.put('like', idOf.like(id, 'gran'), { e: '❤️' });
    await until(() => a.things.has(idOf.like(id, 'gran')));
    g.put('moment', id, { ...beach, text: 'mine' }); // nobody changes another's words
    await until(() => g.no.length);
    expect(await ask(r, 'message', 'gran', id)).toMatchObject({ by: 'mum', text: 'First goal!', picture: 300 }); // for a report
    a.put('moment', id, null);
    await until(() => !g.things.has(id));
    expect(await ask(r, 'picture', 'gran', id, 'big')).toBeNull();
    expect(await send(r, 'mum', id)).toBe('no'); // deleted stays deleted
  });
  it('go with who leaves, and a child needs a guardian’s yes', async () => {
    const r = await family(mum, dad, kid), d = await phone(r, 'dad'), k = await phone(r, 'kid'), a = await phone(r, 'mum'), id = randomUUID();
    await send(r, 'dad', id); d.put('moment', id, beach);
    await until(() => a.things.has(id));
    expect(await send(r, 'kid', randomUUID())).toBe('no');
    expect(await ask(r, 'picture', 'kid', id, 'big')).toBeNull();
    expect(k.things.has(id)).toBe(false);
    a.put('chat', 'chat:kid', { on: true });
    await until(() => k.things.has(id));
    expect(await ask(r, 'picture', 'kid', id, 'big')).toEqual({ size: 300 });
    await sync(r, 2, [mum, kid]);
    await until(() => a.fresh === 2);
    expect(a.things.has(id)).toBe(false);
    expect(await ask(r, 'picture', 'mum', id, 'big')).toBeNull();
  });
  it('leave room for messages, and tell others that there is a photo, not which', async () => {
    pushed = [];
    const r = await family(mum, { ...gran, phones: ['ExponentPushToken[photo-gran]'] }), a = await phone(r, 'mum'), id = randomUUID();
    await send(r, 'mum', id); a.put('moment', id, beach);
    await until(() => pushed.some((p) => p.to.includes('photo-')));
    expect(pushed.filter((p) => p.to.includes('photo-')).map((p) => [p.title, p.body, p.channelId])).toEqual([['Mum', 'New photo', 'moments']]);
    expect(JSON.stringify(pushed)).not.toContain('First goal');
    expect(await send(r, 'mum', randomUUID(), 10, 1_800)).toBe('full');
    for (let i = 0; i < 5; i++) expect(await send(r, 'mum', randomUUID(), 1, 1)).toBe('ok');
    expect(await send(r, 'mum', randomUUID(), 1, 1)).toBe('slow'); // enough of them for a day
  });
  it('are kept as large as the plan allows, and stay when Zia Plus ends', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), id = randomUUID(), now = Date.now(), HOUR = 3_600_000;
    await send(r, 'mum', id); a.put('moment', id, beach);
    await until(() => a.things.has(id));
    const large = async (who: string, body = Buffer.from(PHOTO, 'base64')) => (await mf.dispatchFetch(`http://x${r}?as=${who}&id=${id}`, { method: 'PATCH', body })).json();
    expect(await large('mum')).toBe('full'); // 2,000 bytes in all here, and one may have 3,000,000
    await sync(r, 2, [mum, gran], { plus: now + HOUR, keep: now + 2 * HOUR, full: false });
    expect(await large('gran')).toBe('no'); // it is Mum's
    expect(await large('mum', Buffer.from('<svg/>'))).toBe('bad');
    expect(await ask(r, 'picture', 'gran', id, 'full')).toBeNull();
    expect(await large('mum')).toBe('ok');
    expect(await large('mum', Buffer.from('again'))).toBe('ok'); // it came before
    const { size } = (await ask(r, 'picture', 'gran', id, 'full')) as { size: number }, all = Buffer.from(PHOTO, 'base64').length;
    expect(size).toBeGreaterThan(all * 0.9); expect(size).toBeLessThan(all); // without what was hidden in it
    await sync(r, 3, [mum, gran], { plus: null, keep: null, full: false });
    await ask(r, 'clock', now + 400 * 24 * HOUR);
    expect(await ask(r, 'picture', 'gran', id, 'big')).toEqual({ size: 300 });
    expect(await send(r, 'mum', randomUUID())).toBe('full'); // over the room of the free plan: nothing goes, nothing new comes
  });
});

it('how full the bucket is, is counted once a day', async () => {
  const stored = () => ask('storage', 'stored') as Promise<{ bytes: number; at: number } | null>;
  cloud.set('x/y/big', [{ version: 'v', data: new Uint8Array(1_234) }]);
  expect(await stored()).toBeNull();
  let first: { bytes: number; at: number } | null = null;
  for (let i = 0; i < 100 && !(first = await stored()); i++) await wait(20);
  expect(first!.bytes).toBeGreaterThanOrEqual(1_234);
  cloud.delete('x/y/big');
  expect(await stored()).toEqual(first);
});

describe('photos in the chat', () => {
  const HOUR = 3_600_000, b64 = (s: string) => ({ b64: btoa(s) }), print = (s: string) => createHash('sha256').update(s).digest('hex');
  const pic = (big: string) => ({ w: 1600, h: 1200, print: print(`open ${big}`), key: K }), of = (big: string, full?: string) => ({ big: print(big), ...(full && { full: print(full) }) }); // of: as they travel, locked
  type Ph = Awaited<ReturnType<typeof phone>>;
  const asked = (p: Ph) => p.wants.at(-1)!;
  const give = (r: string, who: string, id: string, w: { ask: string }, s: string) => ask(r, 'give', who, id, w.ask, b64(s));
  it('go from the phone that has one to the others, and are written down nowhere', async () => {
    const r = await family(mum, gran, dad), a = await phone(r, 'mum'), g = await phone(r, 'gran'), id = randomUUID();
    a.put('msg', id, { text: '', pic: pic('the photo') }, of('the photo'));
    await until(() => g.things.has(id));
    const [one, two] = [ask(r, 'picture', 'gran', id, 'big'), ask(r, 'picture', 'dad', id, 'big')]; // two who wait get it from one
    await until(() => a.wants.length);
    expect(asked(a)).toMatchObject({ id, size: 'big' });
    a.say({ have: asked(a).ask });
    expect(await give(r, 'mum', id, asked(a), 'the photo')).toBe(true);
    expect(await one).toEqual({ size: 9 });
    expect(await two).toEqual({ size: 9 });
    expect(a.wants).toHaveLength(1);
    expect(g.wants).toHaveLength(0);
    expect([...cloud.keys()].some((k) => k.includes(id))).toBe(false);
    expect(await give(r, 'mum', id, asked(a), 'the photo')).toBe(false); // nobody waits any more
  });
  it('come from anyone who has them, and only the very same ones', async () => {
    const r = await family(mum, gran, dad), a = await phone(r, 'mum'), g = await phone(r, 'gran'), id = randomUUID();
    a.put('msg', id, { text: 'x', pic: pic('the photo') }, of('the photo'));
    await until(() => g.things.has(id));
    const d = ask(r, 'picture', 'dad', id, 'big');
    await until(() => a.wants.length);
    expect(await give(r, 'dad', id, asked(a), 'the photo')).toBe(false); // was not asked
    a.say({ lack: asked(a).ask }); // a new phone of Mum
    await until(() => g.wants.length);
    expect(await give(r, 'gran', id, asked(g), 'another one')).toBe(false);
    expect(await d).toBe('later'); // nobody else is there
    const again = ask(r, 'picture', 'dad', id, 'big');
    await until(() => a.wants.length === 2);
    a.say({ lack: asked(a).ask });
    await until(() => g.wants.length === 2);
    g.say({ have: asked(g).ask });
    expect(await give(r, 'gran', id, asked(g), 'the photo')).toBe(true);
    expect(await again).toEqual({ size: 9 });
  });
  it('are for those who read the chat, and wait while nobody has them', async () => {
    const r = await family(mum, gran, kid), a = await phone(r, 'mum'), k = await phone(r, 'kid'), id = randomUUID();
    a.put('msg', id, { text: '', pic: pic('the photo') }, of('the photo'));
    await until(() => a.things.has(id));
    expect(await ask(r, 'picture', 'kid', id, 'big')).toBeNull();
    expect(await ask(r, 'picture', 'stranger', id, 'big')).toBeNull();
    a.close(); await wait(100);
    expect(await ask(r, 'picture', 'gran', id, 'big')).toBe('later');
    expect(k.wants).toHaveLength(0); // a child who may not read it is not asked either
    const g = await phone(r, 'gran');
    await phone(r, 'mum');
    await until(() => g.back); // so that Gran's phone asks again
    expect(await ask(r, 'message', 'gran', id, proofOf({ text: '', pic: pic('the photo') }))).toMatchObject({ by: 'mum', picture: null, print: print('open the photo') });
    g.put('msg', id, null); // not hers
    const m = await phone(r, 'mum'); m.put('msg', id, null);
    await until(() => m.ok.includes(id)); // a new phone, so it never had the message itself
    expect(await ask(r, 'picture', 'gran', id, 'big')).toBeNull();
  });
  it('wake the closed phone of whoever sent it, which hands it on and hears of nothing else', async () => {
    const mine = () => pushed.filter((p) => p.to === 'ExponentPushToken[sleepy]'); // rooms of other tests ring too
    const r = await family({ ...mum, phones: ['ExponentPushToken[sleepy]'] } as P, gran, dad), a = await phone(r, 'mum'), id = randomUUID();
    a.put('msg', id, { text: 'Beach', pic: pic('the photo') }, of('the photo'));
    await until(() => a.things.has(id));
    const g = await phone(r, 'gran');
    a.say({ lack: 'nothing' });
    expect(mine()).toHaveLength(0);
    a.close(); await wait(100);
    expect(await ask(r, 'picture', 'gran', id, 'big')).toBe('later');
    await until(() => mine().length);
    expect(mine()[0]).toEqual({ to: 'ExponentPushToken[sleepy]', data: { photos: r }, contentAvailable: true, priority: 'normal', ttl: 900 });
    expect(await ask(r, 'picture', 'dad', id, 'big')).toBe('later');
    await wait(100); expect(mine()).toHaveLength(1); // not again so soon
    g.back = false;
    const w = await phone(r, 'mum', null); w.say({ awake: true });
    await until(() => g.back);
    const got = ask(r, 'picture', 'gran', id, 'big');
    await until(() => w.wants.length);
    w.say({ have: asked(w).ask });
    expect(await give(r, 'mum', id, asked(w), 'the photo')).toBe(true);
    expect(await got).toEqual({ size: 9 });
    g.write('Lovely'); await until(() => g.texts().includes('Lovely'));
    expect(w.got).toBe(0);
  });
  it('are in full size only while the owner has Zia Plus and allows it', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), id = randomUUID(), now = Date.now();
    a.put('msg', id, { text: '', pic: pic('the photo') }, of('the photo', 'the large photo'));
    await until(() => a.things.has(id));
    expect(await ask(r, 'picture', 'gran', id, 'full')).toBeNull();
    await sync(r, 2, [mum, gran], { plus: now + HOUR, keep: now + 2 * HOUR, full: false });
    expect(await ask(r, 'picture', 'gran', id, 'full')).toBeNull();
    await sync(r, 3, [mum, gran], { plus: now + HOUR, keep: now + 2 * HOUR, full: true });
    const g = ask(r, 'picture', 'gran', id, 'full');
    await until(() => a.wants.length);
    expect(asked(a).size).toBe('full');
    a.say({ have: asked(a).ask });
    expect(await give(r, 'mum', id, asked(a), 'the large photo')).toBe(true);
    expect(await g).toEqual({ size: 15 });
  });
  it('files go the same way, piece by piece, and as large as the plan allows', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), g = await phone(r, 'gran'), id = randomUUID();
    const parts = (n: number) => ({ parts: Array.from({ length: n }, (_, i) => print(`piece ${i}`)) }), form = { text: '', file: { name: 'Trip form.pdf', bytes: 5_000_000, key: K } };
    const refused = async (p: object) => { const x = randomUUID(); a.put('msg', x, form, p as Prints); await until(() => a.no.some((n) => n.id === x)); };
    await refused(parts(6)); await refused(parts(0)); await refused({ ...parts(2), full: print('x') }); // 20 MB is five pieces
    a.put('msg', id, form, parts(2));
    await until(() => g.things.has(id));
    expect(await ask(r, 'picture', 'gran', id, 'big')).toBeNull();
    expect(await ask(r, 'picture', 'gran', id, 'p2')).toBeNull();
    const two = ask(r, 'picture', 'gran', id, 'p1');
    await until(() => a.wants.length);
    expect(asked(a)).toMatchObject({ id, size: 'p1' });
    a.say({ have: asked(a).ask });
    expect(await give(r, 'mum', id, asked(a), 'piece 1')).toBe(true);
    expect(await two).toEqual({ size: 7 });
    expect(await ask(r, 'message', 'gran', id, proofOf(form))).toMatchObject({ text: 'File: Trip form.pdf', picture: null, print: null });
    expect([...cloud.keys()].some((k) => k.includes(id))).toBe(false);
  });
  it('a video brings its first picture along, and may be 100 MB for everyone', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), g = await phone(r, 'gran'), id = randomUUID();
    const film = { text: '', pic: pic('first'), video: { ms: 6_000, bytes: 90_000_000, key: K } }, p = (n: number) => ({ big: print('first'), parts: Array.from({ length: n }, (_, i) => print(`piece ${i}`)) });
    a.put('msg', id, film, p(22));
    await until(() => g.things.has(id));
    const large = randomUUID(); a.put('msg', large, film, p(27)); await until(() => a.no.some((n) => n.id === large));
    const one = ask(r, 'picture', 'gran', id, 'p21');
    await until(() => a.wants.length);
    expect(asked(a)).toMatchObject({ id, size: 'p21' });
    a.say({ have: asked(a).ask });
    expect(await give(r, 'mum', id, asked(a), 'piece 21')).toBe(true);
    expect(await one).toEqual({ size: 8 });
    expect(await ask(r, 'message', 'gran', id, proofOf(film))).toMatchObject({ text: 'A video. This is its first picture', print: film.pic.print });
    expect([...cloud.keys()].some((k) => k.includes(id))).toBe(false);
  });
  it('and the words with them stay for 6 months, or 2 years with Zia Plus', async () => {
    const DAY = 24 * HOUR, now = Date.now(), r = await family(mum, gran), a = await phone(r, 'mum'), id = randomUUID();
    a.put('msg', id, { text: 'First goal!', pic: pic('the photo') }, of('the photo'));
    await until(() => a.things.has(id));
    const there = async () => { const p = await phone(r, 'gran', 1, { lock: false }); const has = p.things.has(id); p.close(); return has; };
    const far = now + 10_000 * DAY;
    await sync(r, 2, [mum, gran], { plus: far, keep: far, full: true });
    await ask(r, 'clock', now + 700 * DAY);
    expect(await there()).toBe(true);
    await ask(r, 'clock', now + 732 * DAY);
    expect(await there()).toBe(false);
    const free = await family(mum, gran), b = await phone(free, 'mum'), one = b.write('hello');
    await until(() => b.things.has(one));
    await ask(free, 'clock', now + 182 * DAY);
    expect((await phone(free, 'gran', 1, { lock: false })).things.has(one)).toBe(true);
    await ask(free, 'clock', now + 184 * DAY);
    expect((await phone(free, 'gran', 1, { lock: false })).things.has(one)).toBe(false);
  });
});

describe('the lock', () => {
  const name = (c: string) => c.repeat(32), lock = (p: { turn: number; lock: LockState | null }, more: object = {}) => ({ lock: { s: 'eA==', info: 'aW5mbw==', turn: p.turn, v: p.lock!.v, tidy: false, ...more } });
  it('takes changes in one order, and a message only from who knows the last one', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), g = await phone(r, 'gran');
    await until(() => a.turn === g.turn);
    const old = a.turn;
    a.say(lock(a)); g.say(lock(a)); // both renew their keys at once: the first counts
    await until(() => a.turn > old && a.turn === g.turn && a.lock!.turn === a.turn);
    await wait(100);
    expect(a.locks.filter((l) => l.rev > old)).toHaveLength(1);
    const id = randomUUID();
    a.say({ put: [{ id, kind: 'msg', data: lockUp(id, 'msg', 'mum', { text: 'x' }) }], turn: old });
    await until(() => a.no.length);
    expect(a.no).toEqual([{ id, why: 'late' }]);
    expect(g.things.size).toBe(0);
    a.put('msg', id, { text: 'x' }); // locked again
    await until(() => g.things.has(id));
    a.say({ door: true }); // what a new phone needs
    await wait(50);
  });
  it('lets nobody in as someone else, and nobody without the chat', async () => {
    const r = await family(mum, gran, kid), a = await phone(r, 'mum'), g = await phone(r, 'gran', 0, { lock: false }), k = await phone(r, 'kid');
    const before = a.turn;
    g.say({ since: 0, phone: a.me }); await wait(50); g.say(lock(a)); // with the name of Mum's phone
    k.say({ lock: { s: 'eA==', info: 'eA==', turn: before, v: a.lock!.v, tidy: false } });
    const id = randomUUID();
    g.say({ put: [{ id, kind: 'msg', data: lockUp(id, 'msg', 'gran', { text: 'x' }) }], turn: a.turn });
    await until(() => g.no.length);
    expect(g.no[0]!.why).toBe('late');
    expect([a.turn, k.lock, a.lock!.stay]).toEqual([before, null, [{ user: 'mum', phone: a.me }]]);
    expect(name('a')).toHaveLength(32);
  });
  it('has to be tidied after a sign-in ended, before anyone writes', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), lost = await phone(r, 'mum'), g = await phone(r, 'gran', 0, { lock: false });
    await until(() => a.turn === lost.turn);
    g.say(lock(g)); await until(() => g.inside() && a.turn === g.turn);
    a.close(); await wait(50);
    await ask(r, 'end', lost.session);
    await until(() => lost.closed === 4000 && g.lock!.tidy);
    expect(g.lock!.stay.map((p) => p.phone).sort()).toEqual([a.me, g.me].sort());
    const id = g.write('not yet');
    await until(() => g.no.length);
    expect(g.no).toEqual([{ id, why: 'late' }]);
    g.say(lock(g, { tidy: true, v: g.lock!.v - 1 })); // by an older list
    await wait(80); expect(g.lock!.tidy).toBe(true);
    g.say(lock(g, { tidy: true }));
    await until(() => !g.lock!.tidy);
    const b = await phone(r, 'mum', a.rev, { session: a.session });
    expect(b.locks.length).toBeGreaterThan(0); // hears what it missed
    g.write('now'); await until(() => b.texts().includes('now'));
  });
  it('forgets the words after 30 days, but not what proves a report', async () => {
    const DAY = 86_400_000, now = Date.now(), r = await family(mum, gran), a = await phone(r, 'mum'), id = a.write('something bad');
    await until(() => a.things.has(id));
    expect(await ask(r, 'message', 'gran', id)).toBe('unproven');
    expect(await ask(r, 'message', 'gran', id, proofOf({ text: 'something worse' }))).toBe('unproven');
    expect(await ask(r, 'message', 'mum', id, proofOf({ text: 'something bad' }))).toBeNull(); // her own
    await ask(r, 'clock', now + 29 * DAY);
    expect((await phone(r, 'gran', 1, { lock: false })).texts()).toEqual(['something bad']);
    await ask(r, 'clock', now + 31 * DAY);
    const g = await phone(r, 'gran', 1, { lock: false });
    expect(g.texts()).toEqual(['(gone)']);
    expect(g.lock!.stay).toEqual([]); // away for too long: in anew
    expect(await ask(r, 'message', 'gran', id, proofOf({ text: 'something bad' }))).toMatchObject({ by: 'mum', text: 'something bad' });
  });
  it('makes the same promise as the phone', () => {
    expect(createHmac('sha256', Buffer.alloc(32, 7)).digest('base64')).toHaveLength(44);
    expect(promise('a', 'msg', 'dad', '{"text":"é"}')).toBe('jg+U/4tUuxxQKyXwOOWc9W+MNP1Wg/1VoHXIZlwLXBs='); // src/test.rs
  });
});

describe('notes on the fridge door', () => {
  const list = { paper: 'yellow', text: 'Shopping', list: [{ k: 'milk', t: 'milk' }, { k: 'bread', t: 'bread' }] };
  it('are changed by anyone, taken down by who put them up, and nothing is written over', async () => {
    const r = await family(mum, gran, kid), a = await phone(r, 'mum'), g = await phone(r, 'gran'), k = await phone(r, 'kid'), id = randomUUID();
    a.put('note', id, list);
    await until(() => g.things.has(id));
    const { rev, at } = g.things.get(id)!, change = (p: typeof a, text: string, was: number) => p.say({ put: [{ id, kind: 'note', data: { ...list, text, last: 'dad' }, was }] });
    change(g, 'From Gran', rev);
    await until(() => (a.things.get(id)?.data as { text: string }).text === 'From Gran');
    expect(a.things.get(id)).toMatchObject({ by: 'mum', at, data: { last: 'gran' } }); // our server says who, not the phone
    change(a, 'From Mum', rev); // made from the note as it was before
    await until(() => a.no.length === 1);
    expect(a.no[0]).toEqual({ id, why: 'old' });
    change(g, 'From Gran', rev); // its answer got lost, so it comes again
    await until(() => g.ok.length === 2);
    expect(await ask(r, 'message', 'gran', id)).toBeNull(); // her own words now
    expect(await ask(r, 'message', 'mum', id)).toMatchObject({ by: 'gran', text: expect.stringContaining('Someone else put this note up') });
    g.put('note', id, null);
    await until(() => g.no.length === 1);
    change(k, 'From Kid', a.things.get(id)!.rev); // no chat yet
    await until(() => k.no.length === 1);
    expect(k.no[0]!.why).toBe('no'); expect(k.things.has(id)).toBe(false);
    a.put('note', id, null);
    await until(() => !g.things.has(id));
    change(g, 'Too late', rev);
    await until(() => g.no.length === 2);
    expect(g.no[1]!.why).toBe('old'); expect(g.things.has(id)).toBe(false);
  });
  it('hang where anyone put them, also after that person left', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), g = await phone(r, 'gran'), id = randomUUID(), spot = idOf.spot(id);
    g.put('spot', spot, { x: 1, y: 1 });
    await until(() => g.no.length === 1); // no such note
    a.put('note', id, list);
    await until(() => g.things.has(id));
    g.put('spot', spot, { x: 10, y: 20 }); g.put('spot', spot, { x: 10, y: -1 }); g.put('note', id, { ...list, text: 'Gran was here' });
    await until(() => a.things.has(spot) && (a.things.get(id)!.data as { last?: string }).last === 'gran' && g.no.length === 2);
    await sync(r, 2, [mum]);
    const n = await phone(r, 'mum');
    expect(n.things.get(spot)).toMatchObject({ by: 'mum', data: { x: 10, y: 20 } });
    expect(n.things.get(id)!.data).toEqual({ ...list, text: 'Gran was here' });
    n.put('note', id, null);
    await until(() => !n.things.has(id));
    expect((await phone(r, 'mum')).things.has(spot)).toBe(false);
  });
  it('are ticked by anyone, and only what is there', async () => {
    const r = await family(mum, gran), a = await phone(r, 'mum'), g = await phone(r, 'gran'), id = randomUUID();
    a.put('note', id, list);
    await until(() => g.things.has(id));
    g.put('tick', idOf.tick(id, 'milk'), { on: true });
    a.put('tick', idOf.tick(id, 'bread'), { on: true }); // at the same time: both count
    await until(() => a.things.has(idOf.tick(id, 'milk')) && g.things.has(idOf.tick(id, 'bread')));
    g.put('tick', idOf.tick(id, 'gold'), { on: true });
    await until(() => g.no.length === 1);
    expect(await ask(r, 'message', 'gran', id)).toMatchObject({ by: 'mum', text: 'Shopping\n- milk\n- bread', drawing: null });
    const at = g.things.get(id)!.at;
    a.put('note', id, { ...list, text: 'Shop' });
    await until(() => (g.things.get(id)?.data as { text: string }).text === 'Shop');
    expect(g.things.get(id)!.at).toBe(at); // it keeps its place on the door
    a.put('note', id, null);
    await until(() => !g.things.has(id));
    const n = await phone(r, 'gran');
    expect([...n.things.keys()].some((k) => k.startsWith(id))).toBe(false);
  });
  it('can be drawn, are never empty, and wait for a guardian’s yes', async () => {
    const r = await family(mum, kid), a = await phone(r, 'mum'), k = await phone(r, 'kid'), id = randomUUID();
    const ink = [{ c: 2, p: [0, 0, 500, 1000] }];
    for (const bad of [{ paper: 'blue' }, { paper: 'blue', ink: [{ c: 1, p: [1, 2, 3] }] }, { paper: 'blue', ink, text: 'both' }, { paper: 'blue', ink: [{ c: 1, p: [0, 1001] }] }]) a.put('note', randomUUID(), bad as never);
    await until(() => a.no.length === 4);
    a.put('note', id, { paper: 'blue', ink });
    await until(() => a.things.has(id));
    expect(k.things.has(id)).toBe(false);
    k.put('note', randomUUID(), { paper: 'blue', ink });
    await until(() => k.no.length);
    a.put('chat', 'chat:kid', { on: true });
    await until(() => k.things.has(id));
    expect(await ask(r, 'message', 'kid', id)).toMatchObject({ text: '', drawing: JSON.stringify(ink) });
  });
});

describe('decided in the admin portal', () => {
  it('a reported message goes from every phone, and a closed account goes out', async () => {
    const r = await family(mum, gran, kid), a = await phone(r, 'mum'), b = await phone(r, 'gran');
    const [bad, good] = [b.write('bad'), b.write('good')];
    await until(() => a.things.size === 2);
    await ask(r, 'removeThing', bad);
    await ask(r, 'removeThing', bad); // twice is once
    await ask(r, 'removeThing', randomUUID());
    await until(() => !b.things.has(bad) && !a.things.has(bad));
    expect(a.texts()).toEqual(['good']);
    expect(a.things.has(good)).toBe(true);
    expect(await ask(r, 'grant', 'gran', 's', 'pass', Date.now() + 60_000)).toBe(true);
    await ask(r, 'signOut', 'gran');
    await until(() => b.closed === 4000);
    expect(await ask(r, 'report', 'pass', { lon: 1, lat: 1, acc: 1, moving: false, battery: null })).toBeNull();
    a.write('still here');
    await until(() => a.texts().includes('still here'));
  });
});

describe('events', () => {
  const place = { lon: 103.85, lat: 1.29, acc: 12, moving: true, battery: 62 };
  const live = async (r: string) => (await ask(r, 'live')) as { id: string; place: object | null }[];
  const soon = (ms = 1_500) => Date.now() + ms;
  it('are a chat and a map for the guests, and only a map for a child', async () => {
    const r = `/event-${n++}`;
    await sync(r, 1, [mum, gran, kid], undefined, { ends: soon(60_000) });
    const [m, g, k] = await Promise.all([phone(r, 'mum'), phone(r, 'gran'), phone(r, 'kid')]);
    const id = m.write('Welcome');
    await until(() => g.things.has(id));
    m.put('chat', 'chat:kid', { on: true }); // no guardian can open it here
    k.write('Hello'); k.put('plan', randomUUID(), { title: 'Football', day: '2027-01-04', from: '17:00', to: '18:30', zone: 'Asia/Singapore', who: ['kid'], every: 'week', until: null, remind: 60 });
    k.put('quiet', 'quiet:kid', { until: 0 });
    await until(() => m.no.length === 1 && k.no.length === 2 && k.ok.length === 1);
    expect([...k.things.keys()]).toEqual(['quiet:kid']);
    k.say(place); await wait(60);
    expect((await live(r)).find((p) => p.id === 'kid')?.place).toBeTruthy();
    expect(await ask(r, 'sos', 'mum', { do: 'start', id: randomUUID(), practice: false, place })).toBe(false);
  });
  it('stop showing anybody when they end, and keep what was said to read', async () => {
    const r = `/event-${n++}`, ends = soon();
    await sync(r, 1, [mum, gran], undefined, { ends });
    const m = await phone(r, 'mum'), was = await phone(r, 'gran'), before = was.rev; was.close(); // away while it is said
    m.say(place); const id = m.write('Bye all'); await until(() => m.things.has(id));
    expect(await ask(r, 'grant', 'mum', 's', 'p1', Date.now() + 60_000)).toBe(true);
    expect((await live(r)).find((p) => p.id === 'mum')?.place).toBeTruthy();
    await wait(ends - Date.now() + 100);
    expect((await live(r)).every((p) => p.place === null)).toBe(true);
    m.say(place); const late = m.write('Too late'); await until(() => m.no.some((x) => x.id === late));
    expect(await ask(r, 'report', 'p1', place)).toBeNull();
    expect(await ask(r, 'grant', 'mum', 's', 'p2', Date.now() + 60_000)).toBe(false);
    expect(await ask(r, 'keepPicture', 'mum', randomUUID(), { b64: btoa('x') }, { b64: btoa('y') })).toBe('no');
    const g = await phone(r, 'gran', before, { session: was.session }); await until(() => g.texts().length); expect(g.texts()).toEqual(['Bye all']);
    m.put('msg', id, null); await until(() => !g.things.has(id)); // one may still take back what one said
    expect((await live(r)).every((p) => p.place === null)).toBe(true);
  });
  it('take their photos with them, out of the bucket too', async () => {
    const r = `/event-${n++}`, id = randomUUID(), pic = (x: string) => ({ b64: btoa(x) });
    await sync(r, 1, [mum, gran], undefined, { ends: soon(60_000) });
    const m = await phone(r, 'mum');
    expect(await ask(r, 'keepPicture', 'mum', id, pic('small'), pic('large'))).toBe('ok');
    m.put('moment', id, { text: 'Fireworks', at: null, taken: 1_798_000_000_000, w: 1600, h: 1200 }); await until(() => m.things.has(id));
    expect(bucket(id)).toHaveLength(1);
    await sync(r, 2, [mum, gran], undefined, { ends: soon(-8 * 24 * 3_600_000) });
    for (let i = 0; i < 100 && bucket(id).length; i++) await wait(20);
    expect(bucket(id)).toEqual([]);
  });
  it('are empty afterwards; a family never is', async () => {
    const r = `/event-${n++}`, f = await family(mum);
    await sync(r, 1, [mum, gran], undefined, { ends: soon(-8 * 24 * 3_600_000) });
    const gone = async () => ((await live(r)) ?? []).length === 0;
    for (let i = 0; i < 100 && !(await gone()); i++) await wait(20); // its own alarm
    expect(await gone()).toBe(true);
    const one = await phone(f, 'mum'); one.write('Dinner'); await until(() => one.texts().length);
    await ask(f, 'clear'); await wait(50);
    const two = await phone(f, 'mum', 1, { session: one.session }); await until(() => two.texts().length); expect(two.texts()).toEqual(['Dinner']);
  });
});
