// This phone's copy of what each family keeps together (packages/shared/src/things.ts). What someone writes is on the
// screen at once and waits here until our server has it: without internet, through a restart, however long that takes.
// Messages and their reactions are locked on the way (modules/zia-lock): the lock opens them once and keeps them, so the
// history is there and nowhere else. All that comes in is worked through in its order, one after the other (`next`).
// Everything it touches comes in through Deps, so it is tested without a phone (test/things.test.ts).
import { merge } from '../notes/merge.ts';
import { idOf, isLocked, KINDS, MESSAGE_KEEP_MS, PUTS, PUT_LETTERS, type Card, type DataOf, type Kind, type LockState, type No, type Note, NOTE, type Passed, type Put, type Sealed, type Stamped, type Thing, type ThingsMessage } from '@zia/shared';

export type Waiting = Put & { at: number; way?: Way; failed?: true | 'full'; held?: true; was?: Was }; // failed: our server does not take it, or has no room for its photo. held: its photo has to go first. was: of a note, what it was changed from
export type Was = { rev: number; note: Note };
type Way = Pick<Sealed, 'p' | 'to'>; // what our server has to know of something locked
export type Deps = {
  load(name: string): Promise<string | null>;
  save(name: string, text: string | null): Promise<void>;
  send(space: string, text: string): boolean; // false: no line now
  now(): number;
  id(): string; // a new one
  later(ms: number, f: () => void): () => void;
  keep?(space: string): number; // how long messages stay, in ms
  gone?(id: string): void; // our server says that this was deleted
  lock: ((question: object) => Promise<unknown>) | null; // null: this is no phone, so it has no messages
};
// What only this phone says: a message that it cannot open, and that someone reads on another phone now
type Told = { id: string; by: string; at: number; rev: number } & ({ kind: 'shut'; data: object } | { kind: 'phone'; data: { phone: string } });
export type Here = Thing | Told;
export type Shelf = {
  things: ReadonlyMap<string, Here>; // with what waits already in place
  waiting: readonly Waiting[];
  ready: boolean; // the copy on this phone was read, or our server answered
  end: boolean; // these are all messages there are
  loading: boolean; // older ones are on their way
  phones: readonly Card[]; // that can read, this one too
  lacks: boolean; // this person wrote here before, on another phone, and this one does not have it
};
type Opened = { id: string; kind: string; by: string; at: number; rev: number; data: unknown };
type Change = { s: string; info: string; turn: number; v: number; tidy: boolean };
type State = {
  held: Map<string, Here>; rev: number; bare: boolean; end: boolean; out: Waiting[]; flying: Set<Waiting>; caught: boolean; ready: boolean; loading: boolean; shown: Shelf | null;
  room: LockState | null; turn: number | null; phones: Card[]; trying: Change | null; hurt: boolean; // the lock: as the room says it is, as this phone knows it (turn null: it is not in), and a change of ours on its way
  renewed: number; people: string; lacks?: boolean; page: ((m: { stamps: Stamped[]; end: boolean }) => void) | null; work: Promise<void>; saving?: () => void; again?: () => void; stuck?: () => void;
};
type Saved = { me: string; rev: number; things: Thing[]; renewed?: number; lacks?: boolean };

export const LATER = Number.MAX_SAFE_INTEGER; // the rev of what waits: after everything else
const FIRST = 100, MORE = 60; // messages that are read from this phone at once
const SOON = 400, LATE = 200, SLOW = 3_000, FULL = 10 * 60_000, WEEK = 7 * 86_400_000;
const FRESH = { room: null, turn: null, phones: [] as Card[], trying: null, hurt: false, renewed: 0, people: '', bare: true, page: null };
const EMPTY: Shelf = { things: new Map(), waiting: [], ready: false, end: false, loading: false, phones: [], lacks: false };

export class Things {
  private me: string | null = null;
  private phone: Promise<string | null> = Promise.resolve(null); // its name in the lock
  private all = new Map<string, State>();
  private listeners = new Set<() => void>();

  constructor(private d: Deps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get(space: string): Shelf {
    const s = this.all.get(space);
    if (!s) return EMPTY;
    if (!s.shown) {
      const things = new Map(s.held);
      for (const w of s.out) {
        const is = s.held.get(w.id), other = w.kind === 'note' && is; // who put it up, and when, stays
        if (w.data) things.set(w.id, { id: w.id, kind: w.kind, by: is?.by ?? this.me, at: other ? is.at : w.at, rev: LATER, data: other && is.by !== this.me ? { ...w.data, last: this.me } : w.data } as Thing); else things.delete(w.id);
      }
      s.shown = { things, waiting: s.out, ready: s.ready, end: s.end, loading: s.loading, phones: s.phones, lacks: !!s.lacks };
    }
    return s.shown;
  }
  private tell(s: State) { s.shown = null; for (const f of this.listeners) f(); }

  // --- whose phone it is ---

  start(me: string) {
    if (this.me === me) return;
    this.all.clear(); this.me = me;
    this.phone = this.ask<{ phone: string }>({ do: 'me', user: me }).then((r) => r.phone, () => null);
  }
  myPhone() { return this.phone; }
  private async ask<T>(q: object) {
    if (!this.d.lock) throw new Error('no lock');
    const a = (await this.d.lock(q)) as (T & { fault?: string }) | null;
    if (a?.fault) throw new Error(`${(q as { do: string }).do}: ${a.fault}`);
    return a as T;
  }
  // The families of this person: what is known about another one goes
  spaces(ids: string[]) {
    for (const id of ids) this.open(id);
    for (const id of [...this.all.keys()]) if (!ids.includes(id)) { this.stop(id); void this.d.save(id, null); void this.d.save(`${id}.out`, null); void this.ask({ do: 'drop', space: id }).catch(() => undefined); }
  }
  forget() {
    for (const id of [...this.all.keys()]) this.stop(id);
    this.me = null;
    for (const f of this.listeners) f();
  }
  private stop(id: string) { const s = this.all.get(id); s?.saving?.(); s?.again?.(); s?.stuck?.(); this.all.delete(id); }

  private open(space: string): State {
    const known = this.all.get(space);
    if (known) return known;
    const s: State = { ...FRESH, held: new Map(), rev: 0, end: false, out: [], flying: new Set(), caught: false, ready: false, loading: false, shown: null, work: Promise.resolve() };
    this.all.set(space, s);
    this.next(space, s, async () => {
      const [copy, out] = await Promise.all([this.d.load(space), this.d.load(`${space}.out`)].map((p) => p.then((t) => (t ? JSON.parse(t) : null)).catch(() => null))) as [Saved | null, { me: string; out: Waiting[] } | null];
      if (this.all.get(space) !== s) return;
      if (out?.me === this.me) s.out = [...out!.out, ...s.out];
      if (copy?.me === this.me) { for (const t of copy!.things) if (!isLocked(t.kind)) s.held.set(t.id, t); s.rev = copy!.rev; s.renewed = copy!.renewed ?? 0; s.lacks = copy!.lacks; s.bare = false; }
      if (await this.phone) {
        await this.ask({ do: 'drop', space, before: this.d.now() - this.keeps(space) });
        const r = await this.read(space, s, LATER, FIRST), g = await this.ask<{ phones: Card[]; turn: number } | null>({ do: 'phones', space });
        s.turn = g?.turn ?? null; s.phones = g?.phones ?? [];
        if (s.bare) s.rev = r.rev; // the system cleared the copy of the rest
      }
      s.ready = !s.bare;
    }).then(() => this.tell(s));
    return s;
  }
  // One after the other, in the order in which it came
  private next(space: string, s: State, f: () => unknown) {
    return (s.work = s.work.then(async () => { if (this.all.get(space) === s) await f(); }).catch((e: Error) => console.warn('things:', e.message)));
  }
  private keeps(space: string) { return this.d.keep?.(space) ?? MESSAGE_KEEP_MS.plus; }

  // --- the live line (family/family.ts) ---

  // It is open: ask what is new, then send what waits
  opened(space: string) {
    const s = this.open(space);
    s.caught = false;
    return this.next(space, s, async () => {
      s.flying.clear();
      s.room = null; s.hurt = false;
      if (s.trying) s.trying = { ...s.trying, turn: -1 }; // either it comes back now, or it never arrived
      const phone = await this.phone;
      this.d.send(space, JSON.stringify({ since: s.rev, ...(s.bare && s.rev && { afresh: true }), ...(phone && { phone }) }));
    });
  }

  // False: this was about something else
  heard(space: string, m: ThingsMessage | object) {
    if (!('things' in m || 'no' in m || 'lock' in m || 'door' in m || 'stamps' in m)) return false;
    const s = this.all.get(space);
    if ('stamps' in m) { s?.page?.(m); return true; }
    if (s) void this.next(space, s, async () => {
      if ('things' in m) await this.came(space, s, m);
      else if ('lock' in m) { s.room = m.lock; await this.mend(space, s); }
      else if ('door' in m) await this.enter(space, s, m.door);
      else if ('no' in m) this.answered(space, s, m.ok, m.no);
      this.tell(s); this.saveSoon(space, s);
    });
    return true;
  }
  private async came(space: string, s: State, m: { things: Passed[]; fresh?: true; rev?: number }) {
    const locked: object[] = [], rest: Here[] = [];
    for (const t of m.things) {
      if (t.kind === 'lock' || isLocked(t.kind)) locked.push({ id: t.id, kind: t.kind, by: t.by, at: t.at, rev: t.rev, ...(t.data as object) }); else rest.push(t as Thing);
    }
    if (m.fresh) for (const t of [...s.held.values()]) if (!said(t) && !isLocked(t.kind)) s.held.delete(t.id);
    this.keep(s, rest);
    if (locked.length && !s.hurt && (await this.phone)) {
      s.hurt = true; // when this fails, the same is asked for again next time
      const r = await this.ask<{ things: Opened[]; turn: number | null; phones: Card[] | null }>({ do: 'hear', space, rows: locked });
      s.hurt = false;
      if (r.turn !== s.turn) s.trying = null; // ours is through, or came too late
      s.turn = r.turn; s.phones = r.phones ?? [];
      this.keep(s, r.things.flatMap(here));
    }
    if (m.rev !== undefined && !s.hurt) {
      s.rev = Math.max(m.fresh ? 0 : s.rev, m.rev);
      s.ready = true; s.bare = false;
      if (!s.caught) { s.caught = true; void this.flush(space, s); } // what is locked waits for the room to say how the lock is
    }
  }
  private keep(s: State, things: Here[]) {
    for (const t of things) {
      if (t.data) { if ((s.held.get(t.id)?.rev ?? -1) <= t.rev) s.held.set(t.id, t); }
      else if (t.rev === 0 || (s.held.get(t.id)?.rev ?? 0) <= t.rev) { this.without(s, (x) => x.id === t.id); s.held.delete(t.id); if (t.kind === 'msg' || t.kind === 'hand') this.d.gone?.(t.id); }
    }
  }
  // Messages, with what hangs on them
  private without(s: State, away: (t: Here) => boolean) {
    const ids = new Set<string>();
    for (const t of [...s.held.values()]) if ((said(t) || isLocked(t.kind)) && away(t)) { s.held.delete(t.id); ids.add(t.id); }
    for (const t of [...s.held.values()]) if ((t.kind === 'react' || t.kind === 'vote') && ids.has(t.id.slice(0, 36))) s.held.delete(t.id);
  }
  // Older ones, from this phone
  private async read(space: string, s: State, before: number, n: number) {
    const r = await this.ask<{ things: Opened[]; end: boolean; rev: number }>({ do: 'said', space, before, n });
    this.keep(s, r.things.flatMap(here)); s.end = r.end;
    return r;
  }

  // --- the lock: this phone has to be in, and nobody who may not read may be in any more ---

  private unlocked(s: State) { return !!s.room && s.turn === s.room.turn && !s.room.tidy && !s.trying; }
  private async mend(space: string, s: State) {
    const room = s.room!, phone = await this.phone;
    if (!phone) return;
    if (s.people !== room.people.join()) { // nothing stays of who left
      await this.ask({ do: 'drop', space, people: room.people });
      this.without(s, (t) => !room.people.includes(t.by));
      s.people = room.people.join();
    }
    if (s.trying) {
      if (room.turn === s.trying.turn && (!s.trying.tidy || room.v === s.trying.v)) return this.patient(space, s); // no answer yet
      s.trying = null; // someone was faster
      await this.ask({ do: 'undo', space });
    }
    const may = (p: Card) => room.stay.some((x) => x.phone === p.phone && x.user === p.user);
    if (s.turn !== room.turn || !may({ user: this.me!, phone })) return void this.d.send(space, JSON.stringify({ door: true }));
    s.renewed ||= this.d.now();
    if (room.tidy || s.phones.some((p) => !may(p)) || (this.d.now() - s.renewed > WEEK && s.out.some((w) => this.goes(w)))) { // new keys once a week, too
      await this.change(space, s, { do: 'tidy', space, stay: room.stay }, { turn: room.turn, v: room.v, tidy: true });
      s.renewed = this.d.now();
      return;
    }
    await this.fly(space, s);
    if (s.lacks === undefined && s.end) void this.look(space, s);
  }
  private async enter(space: string, s: State, { info, turn }: { info: string | null; turn: number }) {
    if (s.trying || !(await this.phone)) return;
    const said = { turn, v: s.room?.v ?? 0, tidy: false }, start = { do: 'start', space };
    s.turn = null; s.phones = [];
    if (info) await this.change(space, s, { do: 'join', space, info }, said).catch(() => this.change(space, s, start, said)); // what is there cannot be opened: begin anew, and the others follow
    else await this.change(space, s, start, said);
  }
  private async change(space: string, s: State, q: object, said: { turn: number; v: number; tidy: boolean }) {
    const { s: words, info } = await this.ask<{ s: string; info: string }>(q);
    s.trying = { s: words, info, ...said };
    this.d.send(space, JSON.stringify({ lock: s.trying }));
    this.patient(space, s);
  }
  // --- what was said before this phone was in: brought from another phone or from a backup (things/bring.ts) ---

  // A page of what there is. Null: no answer
  private stamps(space: string, s: State, before: number) {
    return new Promise<{ stamps: Stamped[]; end: boolean } | null>((done) => {
      const off = this.d.later(SLOW, () => { s.page = null; done(null); });
      s.page = (m) => { off(); s.page = null; done(m); };
      if (!this.d.send(space, JSON.stringify({ stamps: before }))) { off(); s.page = null; done(null); }
    });
  }
  private async look(space: string, s: State) {
    s.lacks = false;
    const p = await this.stamps(space, s, LATER);
    s.lacks = p ? p.stamps.some((x) => x.kind === 'msg' && x.by === this.me && x.rev <= s.rev && s.held.get(x.id)?.kind !== 'msg') : undefined;
    this.tell(s); this.saveSoon(space, s);
  }
  // What the lock has loaded, as far as our server still has it, word for word. How many messages came
  async merge(space: string): Promise<number> {
    const s = this.open(space);
    let before = LATER, added = 0, tries = 0;
    for (;;) {
      if (this.all.get(space) !== s) throw new Error('gone');
      const p = await this.stamps(space, s, before);
      if (!p) { if (++tries > 5) throw new Error('Can’t reach Zia. Check your connection.'); continue; }
      tries = 0;
      added += (await this.ask<{ added: number }>({ do: 'merge', space, stamps: p.stamps })).added;
      if (p.end || !p.stamps.length) break;
      before = p.stamps.at(-1)!.rev;
    }
    await this.next(space, s, async () => { s.lacks = false; await this.read(space, s, LATER, FIRST); });
    this.tell(s); this.saveSoon(space, s);
    return added;
  }
  enough(space: string) { const s = this.all.get(space); if (s) { s.lacks = false; this.tell(s); this.saveSoon(space, s); } }

  // Our server was busy: once more
  private patient(space: string, s: State) {
    s.stuck?.();
    const was = s.trying;
    s.stuck = this.d.later(2 * SLOW, () => { s.stuck = undefined; void this.next(space, s, async () => { if (s.trying !== was || !was || !s.room) return; s.trying = { ...was, turn: -1 }; await this.mend(space, s); }); });
  }

  private answered(space: string, s: State, ok: string[], no: No[]) {
    const first = (id: string) => s.out.find((w) => w.id === id && s.flying.has(w));
    const drop = (w: Waiting) => { s.flying.delete(w); s.out = s.out.filter((x) => x !== w); };
    for (const id of ok) { const w = first(id); if (w) drop(w); }
    let wait = 0;
    for (const { id, why } of no) {
      const w = first(id);
      if (!w) continue;
      if (why === 'no') {
        // a message stays, so that nothing someone wrote disappears without a word; anything else goes back to what it was
        if ((w.kind === 'msg' || w.kind === 'moment' || w.kind === 'note') && w.data) { s.flying.delete(w); s.out = s.out.map((x) => (x === w ? { ...w, failed: true } : x)); } else drop(w);
      } else { s.flying.delete(w); wait = Math.max(wait, why === 'old' ? 0 : why === 'late' ? LATE : why === 'slow' ? SLOW : FULL); }
    }
    this.saveOut(space, s);
    if (wait) { s.again?.(); s.again = this.d.later(wait, () => void this.flush(space, s)); } else void this.flush(space, s);
  }

  private goes(w: Waiting) { return !w.failed && !w.held; }
  private flush(space: string, s: State) { return this.next(space, s, () => this.fly(space, s)); }
  // Notes that someone else changed or took down in the meantime: both changes go together on one note. Where they do not fit
  // together, this one is put up as a note of its own, so that nothing is lost.
  private together(space: string, s: State) {
    const before = s.out;
    for (const w of before) {
      if (w.kind !== 'note' || !w.data || !w.was || !this.goes(w) || before.find((o) => o.id === w.id) !== w) continue;
      const is = s.held.get(w.id), now = is?.kind === 'note' ? is.data : null;
      if (now && is!.rev === w.was.rev) continue;
      const both = now && merge(w.was.note, w.data, now);
      if (both) { s.out = s.out.map((o) => (o === w ? { ...w, data: both, was: { rev: is!.rev, note: now } } : o)); continue; }
      const id = this.d.id(), at = this.d.now(), hung = s.held.get(idOf.spot(w.id)), { was, ...rest } = w;
      s.out = s.out.flatMap((o): Waiting[] => (o !== w ? [o] : [{ ...rest, id, at }, ...(hung?.kind === 'spot' && hung.data ? [{ id: idOf.spot(id), kind: 'spot' as const, at, data: { x: Math.max(0, hung.data.x - 60), y: Math.min(NOTE.deep, hung.data.y + 90) } }] : [])]));
    }
    if (s.out !== before) { this.saveOut(space, s); this.tell(s); }
  }
  private async fly(space: string, s: State) {
    if (!s.caught || s.flying.size) return; // one batch after the other keeps the order
    this.together(space, s);
    const open = this.unlocked(s), batch: Waiting[] = [], put: object[] = [];
    let turn: number | undefined, letters = 0;
    for (const w of s.out) {
      if (batch.length >= PUTS) break;
      if (w.kind === 'note' && w.was && batch.some((b) => b.id === w.id)) continue; // made from the one before it
      if (!this.goes(w) || (isLocked(w.kind) && w.data && !open)) continue; // the rest need not wait for the lock
      let data: unknown = w.data;
      if (isLocked(w.kind) && w.data) {
        const x = await this.ask<{ s: string; c: string; turn: number }>({ do: 'seal', space, id: w.id, kind: w.kind, data: JSON.stringify(w.data) });
        turn = x.turn; data = { s: x.s, c: x.c, ...w.way };
      }
      const one = { id: w.id, kind: w.kind, data, ...(w.data && w.was && { was: w.was.rev }) };
      if ((letters += JSON.stringify(one).length) > PUT_LETTERS && batch.length) break; // drawings are long
      batch.push(w); put.push(one);
    }
    const now = batch.filter((w) => s.out.includes(w)); // changed or taken back in the meantime
    if (!now.length) return void (batch.length && this.flush(space, s));
    for (const w of now) s.flying.add(w);
    if (!this.d.send(space, JSON.stringify({ put: put.filter((_, i) => now.includes(batch[i]!)), ...(turn !== undefined && { turn }) }))) s.flying.clear();
  }

  // --- what people do ---

  put<K extends Kind>(space: string, kind: K, id: string, data: DataOf<K> | null, held = false, way?: Way, was?: Was) {
    const s = this.open(space);
    // changed again before it was sent: only the last one counts
    const before = s.out.find((w) => w.id === id && !s.flying.has(w));
    const never = !!before && !s.held.has(id) && !s.out.some((w) => w.id === id && s.flying.has(w)); // our server has not heard of it at all
    const w = { id, kind, data, at: (kind !== 'spot' && before?.at) || this.d.now(), ...(data && (held || before?.held) && { held: true }), ...(way && { way }), ...(data && (before ? before.was : was) && { was: before ? before.was : was }) } as Waiting;
    if (before && data === null && never) s.out = s.out.filter((x) => x !== before);
    else s.out = before ? s.out.map((x) => (x === before ? w : x)) : [...s.out, w];
    this.saveOut(space, s);
    this.tell(s);
    void this.flush(space, s);
  }
  // Its photo has arrived, or never will
  release(space: string, id: string, ok: boolean, full = false) {
    const s = this.all.get(space);
    if (!s) return;
    s.out = s.out.map((w) => (w.id === id && w.held ? (({ held, ...rest }) => (ok ? rest : { ...rest, held, failed: full ? 'full' : true }) as Waiting)(w) : w));
    this.saveOut(space, s); this.tell(s); void this.flush(space, s);
  }
  again(space: string, id: string) {
    const s = this.all.get(space);
    if (!s) return;
    s.out = s.out.map((w) => (w.id === id && w.failed ? (({ failed, ...rest }) => rest as Waiting)(w) : w));
    this.saveOut(space, s); this.tell(s); void this.flush(space, s);
  }
  older(space: string) {
    const s = this.all.get(space);
    if (!s || s.end || s.loading || !s.ready) return;
    s.loading = true; this.tell(s);
    void this.next(space, s, async () => {
      const first = Math.min(LATER, ...[...s.held.values()].filter(said).map((t) => t.rev));
      try { await this.read(space, s, first, MORE); } finally { s.loading = false; this.tell(s); }
    });
  }

  // --- the copy on this phone ---

  private saveOut(space: string, s: State) { void this.d.save(`${space}.out`, s.out.length ? JSON.stringify({ me: this.me, out: s.out }) : null).catch(() => undefined); }
  private saveSoon(space: string, s: State) {
    s.saving ??= this.d.later(SOON, () => {
      s.saving = undefined;
      const things = [...s.held.values()].filter((t): t is Thing => !said(t) && !isLocked(t.kind)); // the lock keeps those
      const copy: Saved = { me: this.me!, rev: s.rev, things, ...(s.renewed && { renewed: s.renewed }), ...(s.lacks !== undefined && { lacks: s.lacks }) };
      void this.d.save(space, JSON.stringify(copy)).catch(() => undefined);
    });
  }
}

const said = (t: Here) => t.kind === 'msg' || t.kind === 'shut' || t.kind === 'phone';
// What the lock has opened comes from another phone, so it is looked at as closely as our server looks at the rest
function here(t: Opened): Here[] {
  const { id, by, at, rev } = t, kind = t.kind as Kind | 'phone';
  if (kind === 'phone') return [{ id, kind, by, at, rev, data: t.data as { phone: string } }];
  if (t.data === null) return [{ id, kind, by, at, rev, data: null } as Thing];
  const d = (kind === 'msg' || kind === 'react' || kind === 'vote' || kind === 'hand') && KINDS[kind].safeParse(t.data);
  if (d && d.success && ((kind !== 'react' && kind !== 'vote') || id === idOf[kind](id.slice(0, 36), by))) return [{ id, kind, by, at, rev, data: d.data } as Thing];
  return kind === 'msg' ? [{ id, kind: 'shut', by, at, rev, data: {} }] : [];
}
