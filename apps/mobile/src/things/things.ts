// This phone's copy of what each family keeps together (packages/shared/src/things.ts). What someone writes is on the
// screen at once and waits here until our server has it: without internet, through a restart, however long that takes.
// Everything it touches comes in through Deps, so it is tested without a phone (test/things.test.ts).
import { MESSAGE_KEEP_MS, PUTS, PUT_LETTERS, type DataOf, type Kind, type No, type Put, type Thing, type ThingsMessage } from '@zia/shared';

export type Waiting = Put & { at: number; failed?: true | 'full'; held?: true }; // failed: our server does not take it, or has no room for its photo. held: its photo has to go first
export type Deps = {
  load(name: string): Promise<string | null>;
  save(name: string, text: string | null): Promise<void>;
  send(space: string, text: string): boolean; // false: no line now
  now(): number;
  later(ms: number, f: () => void): () => void;
  keep?(space: string): number; // how long messages stay, in ms
  gone?(id: string): void; // our server says that this was deleted
};
export type Shelf = {
  things: ReadonlyMap<string, Thing>; // with what waits already in place
  waiting: readonly Waiting[];
  ready: boolean; // the copy on this phone was read, or our server answered
  end: boolean; // there are no older messages
  loading: boolean; // older ones are on their way
};
type State = { held: Map<string, Thing>; rev: number; end: boolean; out: Waiting[]; flying: Set<Waiting>; caught: boolean; ready: boolean; loading: boolean; shown: Shelf | null; read: Promise<void>; saving?: () => void; again?: () => void };
type Saved = { me: string; rev: number; end: boolean; things: Thing[] };

export const LATER = Number.MAX_SAFE_INTEGER; // the rev of what waits: after everything else
const KEEP = 500; // messages in the copy on this phone
const SOON = 400, SLOW = 3_000, FULL = 10 * 60_000;
const EMPTY: Shelf = { things: new Map(), waiting: [], ready: false, end: false, loading: false };

export class Things {
  private me: string | null = null;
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
        if (w.data) things.set(w.id, { id: w.id, kind: w.kind, by: this.me, at: w.at, rev: LATER, data: w.data } as Thing); else things.delete(w.id);
      }
      s.shown = { things, waiting: s.out, ready: s.ready, end: s.end, loading: s.loading };
    }
    return s.shown;
  }
  private tell(s: State) { s.shown = null; for (const f of this.listeners) f(); }

  // --- whose phone it is ---

  start(me: string) { if (this.me !== me) { this.all.clear(); this.me = me; } }
  // The families of this person: what is known about another one goes
  spaces(ids: string[]) {
    for (const id of ids) this.open(id);
    for (const id of [...this.all.keys()]) if (!ids.includes(id)) { this.stop(id); void this.d.save(id, null); void this.d.save(`${id}.out`, null); }
  }
  forget() {
    for (const id of [...this.all.keys()]) this.stop(id);
    this.me = null;
    for (const f of this.listeners) f();
  }
  private stop(id: string) { const s = this.all.get(id); s?.saving?.(); s?.again?.(); this.all.delete(id); }

  private open(space: string): State {
    const known = this.all.get(space);
    if (known) return known;
    const s: State = { held: new Map(), rev: 0, end: false, out: [], flying: new Set(), caught: false, ready: false, loading: false, shown: null, read: Promise.resolve() };
    this.all.set(space, s);
    s.read = (async () => {
      const [copy, out] = await Promise.all([this.d.load(space), this.d.load(`${space}.out`)].map((p) => p.then((t) => (t ? JSON.parse(t) : null)).catch(() => null))) as [Saved | null, { me: string; out: Waiting[] } | null];
      if (this.all.get(space) !== s) return;
      if (copy?.me === this.me) { s.held = new Map(copy!.things.map((t) => [t.id, t])); s.rev = copy!.rev; s.end = copy!.end; s.ready = true; }
      if (out?.me === this.me) s.out = [...out!.out, ...s.out];
      this.tell(s);
    })();
    return s;
  }

  // --- the live line (family/family.ts) ---

  // It is open: ask what is new, then send what waits
  async opened(space: string) {
    const s = this.open(space);
    s.caught = false;
    s.flying.clear();
    s.loading = false;
    await s.read;
    if (this.all.get(space) === s) this.d.send(space, JSON.stringify({ since: s.rev }));
  }

  // False: this was about something else
  heard(space: string, m: ThingsMessage | object) {
    const s = this.all.get(space);
    if ('things' in m) {
      if (!s) return true;
      if (m.fresh) { s.held.clear(); s.end = false; } // it comes in parts: until the last one, some are missing
      this.keep(s, m.things);
      if (m.end !== undefined) s.end = m.end;
      if (m.rev !== undefined) {
        s.rev = Math.max(m.fresh ? 0 : s.rev, m.rev);
        s.ready = true;
        if (!s.caught) { s.caught = true; this.flush(space, s); }
      }
    } else if ('older' in m) {
      if (!s) return true;
      this.keep(s, m.older);
      s.end = m.end;
      s.loading = false;
    } else if ('no' in m) {
      if (s) this.answered(space, s, m.ok, m.no);
    } else return false;
    if (s) { this.tell(s); this.saveSoon(space, s); }
    return true;
  }
  private keep(s: State, things: Thing[]) {
    for (const t of things) {
      if (t.data) { if ((s.held.get(t.id)?.rev ?? -1) <= t.rev) s.held.set(t.id, t); } else if (t.rev === 0 || (s.held.get(t.id)?.rev ?? 0) <= t.rev) { s.held.delete(t.id); if (t.kind === 'msg') this.d.gone?.(t.id); }
    }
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
      } else { s.flying.delete(w); wait = Math.max(wait, why === 'slow' ? SLOW : FULL); }
    }
    this.saveOut(space, s);
    if (wait) { s.again?.(); s.again = this.d.later(wait, () => this.flush(space, s)); } else this.flush(space, s);
  }

  private flush(space: string, s: State) {
    if (!s.caught || s.flying.size || this.all.get(space) !== s) return; // one batch after the other keeps the order
    const batch = s.out.filter((w) => !w.failed && !w.held).slice(0, PUTS);
    for (let n = 0, i = 0; i < batch.length; i++) if ((n += JSON.stringify(batch[i]).length) > PUT_LETTERS && i) batch.length = i; // drawings are long
    if (!batch.length) return;
    for (const w of batch) s.flying.add(w);
    if (!this.d.send(space, JSON.stringify({ put: batch.map(({ id, kind, data }) => ({ id, kind, data })) }))) s.flying.clear();
  }

  // --- what people do ---

  put<K extends Kind>(space: string, kind: K, id: string, data: DataOf<K> | null, held = false) {
    const s = this.open(space);
    // changed again before it was sent: only the last one counts
    const before = s.out.find((w) => w.id === id && !s.flying.has(w));
    const never = !!before && !s.held.has(id) && !s.out.some((w) => w.id === id && s.flying.has(w)); // our server has not heard of it at all
    const w = { id, kind, data, at: before?.at ?? this.d.now(), ...(data && (held || before?.held) && { held: true }) } as Waiting;
    if (before && data === null && never) s.out = s.out.filter((x) => x !== before);
    else s.out = before ? s.out.map((x) => (x === before ? w : x)) : [...s.out, w];
    this.saveOut(space, s);
    this.tell(s);
    this.flush(space, s);
  }
  // Its photo has arrived, or never will
  release(space: string, id: string, ok: boolean, full = false) {
    const s = this.all.get(space);
    if (!s) return;
    s.out = s.out.map((w) => (w.id === id && w.held ? (({ held, ...rest }) => (ok ? rest : { ...rest, held, failed: full ? 'full' : true }) as Waiting)(w) : w));
    this.saveOut(space, s); this.tell(s); this.flush(space, s);
  }
  again(space: string, id: string) {
    const s = this.all.get(space);
    if (!s) return;
    s.out = s.out.map((w) => (w.id === id && w.failed ? (({ failed, ...rest }) => rest as Waiting)(w) : w));
    this.saveOut(space, s); this.tell(s); this.flush(space, s);
  }
  older(space: string) {
    const s = this.all.get(space);
    if (!s || s.end || s.loading || !s.caught) return;
    const first = Math.min(...[...s.held.values()].filter((t) => t.kind === 'msg').map((t) => t.rev));
    if (first === Infinity) return;
    if (this.d.send(space, JSON.stringify({ older: first }))) { s.loading = true; this.tell(s); }
  }

  // --- the copy on this phone ---

  private saveOut(space: string, s: State) { void this.d.save(`${space}.out`, s.out.length ? JSON.stringify({ me: this.me, out: s.out }) : null).catch(() => undefined); }
  private saveSoon(space: string, s: State) {
    s.saving ??= this.d.later(SOON, () => {
      s.saving = undefined;
      const old = this.d.now() - (this.d.keep?.(space) ?? MESSAGE_KEEP_MS.plus);
      const messages = [...s.held.values()].filter((t) => t.kind === 'msg').sort((a, b) => a.rev - b.rev);
      for (const m of messages) if (m.at < old) s.held.delete(m.id);
      const kept = messages.filter((m) => m.at >= old).slice(-KEEP), first = kept[0]?.rev ?? 0;
      const things = [...s.held.values()].filter((t) => (t.kind !== 'msg' && t.kind !== 'react') || t.rev >= first);
      const copy: Saved = { me: this.me!, rev: s.rev, end: s.end && kept.length === messages.length, things };
      void this.d.save(space, JSON.stringify(copy)).catch(() => undefined);
    });
  }
}
