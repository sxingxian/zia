// The locked chat from phone to phone: the app's own engine, the real lock (Rust, built by `pnpm test:lock`) and the real room in Miniflare.
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { idOf } from '@zia/shared';
import { Things } from '../../mobile/src/things/things';
import { chatOf } from '../../mobile/src/things/chat';

const here = new URL('.', import.meta.url).pathname, TALK = join(here, '../../mobile/modules/zia-lock/rust/target/release/examples/talk');
let mf: Miniflare, dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'zia-lock-'));
  const out = await build({
    stdin: { resolveDir: here, contents: `import { durableRooms } from '../src/room'; export { FamilyRoom } from '../src/room';
      export default { async fetch(req, env) {
        const rooms = durableRooms(env.ROOMS), url = new URL(req.url), space = url.pathname;
        if (req.method === 'PUT') { const [what, ...args] = await req.json(); return Response.json((await env.ROOMS.get(env.ROOMS.idFromName(space))[what](...args)) ?? null); }
        if (req.method === 'POST') { await rooms.sync(space, await req.json()); return new Response('ok'); }
        return rooms.connect(space, url.searchParams.get('as'), url.searchParams.get('session'), req);
      } };` },
    bundle: true, write: false, format: 'esm', external: ['cloudflare:workers', 'node:*'],
  });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: out.outputFiles[0]!.text, compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'],
    bindings: { ENVIRONMENT: 'development', DATABASE_URL: 'postgres://u:p@h.neon.tech/x', KEYS_SECRET: '7'.repeat(64) },
    outboundService: () => Response.json({ data: [] }), durableObjects: { ROOMS: { className: 'FamilyRoom', useSQLite: true } },
  }));
  await mf.ready;
}, 60_000);
afterAll(async () => { await mf.dispose(); await rm(dir, { recursive: true, force: true }); });

let rev = 0;
const roles: Record<string, string> = { mum: 'owner', dad: 'guardian', gran: 'adult', kid: 'child' };
const family = (space: string, ...ids: string[]) => mf.dispatchFetch(`http://x${space}`, { method: 'POST', body: JSON.stringify({ rev: ++rev, people: ids.map((id) => ({ id, name: id, role: roles[id], sharing: true, pausedUntil: null, phones: [] })) }) });
const until = async (what: string, f: () => unknown) => { for (let i = 0; i < 300; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error(`never: ${what}`); };

const phones: Phone[] = [];
afterEach(() => { for (const p of phones.splice(0)) p.off(); });
class Phone {
  private talk: ChildProcess;
  private waits: ((text: string) => void)[] = [];
  private socket: WebSocket | null = null;
  sent: string[] = []; got: string[] = [];
  things: Things;
  constructor(readonly user: string, readonly space: string, readonly session: string = randomUUID(), file = join(dir, randomUUID()), readonly disk = new Map<string, string>()) {
    this.talk = spawn(TALK, [file], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.talk.stdout! }).on('line', (l) => this.waits.shift()!(l));
    this.things = new Things({
      load: async (n) => this.disk.get(n) ?? null, save: async (n, v) => void (v === null ? this.disk.delete(n) : this.disk.set(n, v)),
      send: (_, text) => { if (!this.socket) return false; this.sent.push(text); this.socket.send(text); return true; },
      now: Date.now, later: (ms, f) => { const t = setTimeout(f, Math.min(ms, 300)); return () => clearTimeout(t); },
      lock: (q) => this.lock(q),
    });
    this.things.start(user); this.things.spaces([space]);
    phones.push(this);
  }
  lock(q: object) { return new Promise<any>((done) => { this.waits.push((l) => done(JSON.parse(l))); this.talk.stdin!.write(`${JSON.stringify(q)}\n`); }); }
  async on() {
    const res = await mf.dispatchFetch(`http://x${this.space}?as=${this.user}&session=${this.session}`, { headers: { upgrade: 'websocket' } }), ws = res.webSocket! as unknown as WebSocket & { accept(): void };
    ws.addEventListener('message', (e) => { this.got.push(String(e.data)); this.things.heard(this.space, JSON.parse(String(e.data)) as object); });
    ws.accept(); this.socket = ws;
    await this.things.opened(this.space);
    return this;
  }
  away() { this.socket?.close(); this.socket = null; }
  off() { this.away(); this.things.forget(); this.talk.kill(); }
  get chat() { return chatOf(this.things.get(this.space), this.user); }
  get texts() { return this.chat.messages.map((m) => (m.shut ? '?' : m.text)); }
  say(text: string) { const id = randomUUID(); this.things.put(this.space, 'msg', id, { text }); return id; }
  reads(...all: string[]) { return until(`${this.user} reads ${all}, not ${this.texts}`, () => this.texts.join() === all.join() && this.chat.messages.every((m) => m.state === 'sent')).catch(() => { expect([this.user, ...this.texts]).toEqual([this.user, ...all]); throw new Error('not sent'); }); }
}
const inside = (p: Phone) => until(`${p.user} is in`, async () => { const l = [...p.got].reverse().find((g) => g.startsWith('{"lock"')); if (!l) return false; const { lock } = JSON.parse(l); const g = await p.lock({ do: 'phones', space: p.space }); return g && g.turn === lock.turn && !lock.tidy && g.phones.length === lock.stay.length; });

describe('the locked chat', () => {
  it('goes from phone to phone, and our server never has a word of it', async () => {
    const space = '/one'; await family(space, 'mum', 'dad', 'gran');
    const [mum, dad, gran] = await Promise.all(['mum', 'dad', 'gran'].map((u) => new Phone(u, space).on())) as [Phone, Phone, Phone]; // all at once
    await Promise.all([mum, dad, gran].map(inside));
    const id = mum.say('Dinner at seven'); await dad.reads('Dinner at seven'); await gran.reads('Dinner at seven');
    dad.things.put(space, 'react', idOf.react(id, 'dad'), { e: '👍' });
    await until('a thumb', () => mum.chat.messages[0]!.reactions[0]?.by[0] === 'dad');
    for (const p of [mum, dad, gran]) p.say(`I am ${p.user}`);
    await until('all of them', () => [mum, dad, gran].every((p) => p.texts.length === 4 && p.chat.messages.every((m) => m.state === 'sent')));
    expect(new Set([mum, dad, gran].map((p) => p.texts.join())).size).toBe(1);
    for (const p of [mum, dad, gran]) expect([...p.sent, ...p.got, ...p.disk.values()].join()).not.toMatch(/Dinner|I am|👍/);
    const ask = randomUUID(); mum.things.put(space, 'msg', ask, { text: 'Friday?', poll: { of: [{ k: 'rice', t: 'Rice' }, { k: 'soup', t: 'Soup' }], many: false } });
    const poll = (p: Phone) => p.chat.messages.find((m) => m.id === ask)?.poll; await until('the question', () => poll(dad) && poll(gran));
    dad.things.put(space, 'vote', idOf.vote(ask, 'dad'), { of: ['rice'] }); gran.things.put(space, 'vote', idOf.vote(ask, 'gran'), { of: ['rice'] });
    await until('two votes', () => [mum, dad, gran].every((p) => poll(p)!.of[0]!.by.length === 2)); mum.things.put(space, 'msg', ask, null); await until('no question', () => !poll(gran) && !poll(dad));
    expect(await gran.lock({ do: 'said', space, before: 1e15, n: 50 }).then((r) => JSON.stringify(r))).not.toMatch(/rice/);
    mum.things.put(space, 'msg', id, null); await until('gone', () => gran.texts.length === 3 && dad.texts.length === 3);
  }, 30_000);

  it('works after a time without internet, and through a restart', async () => {
    const space = '/two'; await family(space, 'mum', 'dad');
    const file = join(dir, 'dad'), mum = await new Phone('mum', space).on(), dad = await new Phone('dad', space, 'd', file).on();
    await inside(mum); await inside(dad);
    mum.say('one'); await dad.reads('one');
    dad.away(); dad.say('two'); mum.say('three'); await mum.reads('one', 'three');
    await new Promise((r) => setTimeout(r, 400)); dad.off();
    const bare = new Phone('dad', space, 'd', file); // the phone has cleared all but the lock
    await until('history', () => bare.texts.join() === 'one'); bare.off();
    const third = new Phone('dad', space, 'd', file, dad.disk);
    await until('what waits', () => third.texts.join() === 'one,two');
    await third.on(); await mum.reads('one', 'three', 'two'); await third.reads('one', 'three', 'two');
  }, 30_000);

  it('is closed for who left, at once, and nothing of them stays', async () => {
    const space = '/three'; await family(space, 'mum', 'dad', 'gran');
    const [mum, dad, gran] = [await new Phone('mum', space).on(), await new Phone('dad', space).on(), await new Phone('gran', space).on()];
    for (const p of [mum, dad, gran]) await inside(p);
    gran.say('hello from gran'); await mum.reads('hello from gran');
    const before = gran.got.length; await family(space, 'mum', 'dad');
    mum.say('only us'); await dad.reads('only us'); await mum.reads('only us');
    expect(gran.got.slice(before).some((g) => g.includes('"msg"'))).toBe(false);
    const { phones: left } = await mum.lock({ do: 'phones', space });
    expect(left.map((p: { user: string }) => p.user).sort()).toEqual(['dad', 'mum']);
  }, 30_000);

  it('tells the others about a new phone, which starts with what comes from then on', async () => {
    const space = '/four'; await family(space, 'mum', 'dad');
    const mum = await new Phone('mum', space).on(), dad = await new Phone('dad', space, 'old').on(); await inside(mum); await inside(dad);
    dad.say('from the old one'); await mum.reads('from the old one'); dad.away();
    const next = await new Phone('dad', space, 'new').on(); await inside(next);
    await until('a line about it', () => mum.chat.moved.length === 1);
    mum.say('welcome'); await next.reads('welcome'); await dad.on(); await dad.reads('from the old one', 'welcome');
    await mf.dispatchFetch(`http://x${space}`, { method: 'PUT', body: JSON.stringify(['end', 'old']) }); // the old one is signed out
    mum.say('and now'); await next.reads('welcome', 'and now');
    expect((await mum.lock({ do: 'phones', space })).phones).toHaveLength(2);
    expect(dad.texts).toEqual(['from the old one', 'welcome']);
  }, 30_000);

  it('brings the chat to a new phone, but not what was deleted, or from before someone was in the family', async () => {
    const space = '/move'; await family(space, 'mum', 'dad');
    const mum = await new Phone('mum', space).on(), dad = await new Phone('dad', space, 'lost').on(); await inside(mum); await inside(dad);
    const first = mum.say('one'); await dad.reads('one'); const two = dad.say('two'); await mum.reads('one', 'two'); mum.things.put(space, 'react', idOf.react(two, 'mum'), { e: '👍' });
    dad.off(); await family(space, 'mum', 'dad', 'gran');
    const gran = await new Phone('gran', space).on(), next = await new Phone('dad', space).on(); await inside(gran); await inside(next);
    await until('it knows that something is missing', () => next.things.get(space).lacks); expect(gran.things.get(space).lacks).toBe(false);
    const phone = (await next.things.myPhone())!, code = (p: Phone) => p.lock({ do: 'code', space, phone });
    await until('the others are told', () => mum.chat.moved.some((m) => m.phone === phone));
    expect(await code(mum)).toEqual(await code(next));
    const file = join(dir, 'chat'), key = Buffer.alloc(32, 1).toString('base64'), inner = Buffer.alloc(32, 2).toString('base64'), id = randomUUID();
    const { bytes } = await mum.lock({ do: 'save', to: file, space, key: inner });
    mum.things.put(space, 'hand', id, { to: phone, key, inner, bytes }, false, { to: phone, p: { parts: ['0'.repeat(64)] } });
    await until('it is there', () => next.things.get(space).things.get(id)?.kind === 'hand');
    expect(gran.got.some((g) => g.includes(id))).toBe(false); // for nobody else
    mum.things.put(space, 'msg', first, null);
    await until('deleted', () => !mum.texts.includes('one'));
    for (const p of [next, gran]) { await p.lock({ do: 'load', from: file, key: inner }); expect(await p.things.merge(space)).toBe(p === next ? 1 : 0); }
    expect([next.texts, next.chat.messages[0]!.reactions, gran.texts]).toEqual([['two'], [{ e: '👍', by: ['mum'] }], []]);
    next.things.put(space, 'hand', id, null); await until('taken away', () => !mum.things.get(space).things.has(id));
  }, 30_000);

  it('proves a report, and only with the words that were sent', async () => {
    const space = '/five'; await family(space, 'mum', 'dad');
    const mum = await new Phone('mum', space).on(), dad = await new Phone('dad', space).on(); await inside(mum); await inside(dad);
    const id = dad.say('something bad'); await mum.reads('something bad');
    const proof = await mum.lock({ do: 'proof', space, id }), report = async (p: unknown) => (await mf.dispatchFetch(`http://x${space}`, { method: 'PUT', body: JSON.stringify(['message', 'mum', id, p]) })).json();
    expect(await report(proof)).toMatchObject({ by: 'dad', text: 'something bad' });
    expect(await report({ ...proof, data: '{"text":"worse"}' })).toBe('unproven');
  }, 30_000);

  it('locks files piece by piece', async () => {
    const p = new Phone('mum', '/six'), [a, b, c] = ['a', 'b', 'c'].map((n) => join(dir, n)) as [string, string, string], key = Buffer.alloc(32, 7).toString('base64');
    await writeFile(a, 'hello pdf');
    expect(await p.lock({ do: 'pack', from: a, to: b, key, n: 1, at: 6, most: 3 })).toEqual({ print: expect.stringMatching(/^[0-9a-f]{64}$/) });
    await p.lock({ do: 'unpack', from: b, to: c, key, n: 1, at: 0 });
    expect(await readFile(c, 'utf8')).toBe('pdf');
  });
});
