// What a family keeps together (packages/shared/src/things.ts), inside its live room (room.ts). It is here and not in
// the database so that a message arrives at once and also while the database sleeps, and so that no family's words lie
// beside another's. Every change gets the next number (rev); a phone that was away asks for what came after its last.
// What each person may read or change is decided here, on every message. Nothing here is ever logged.
// Messages and their reactions come locked: only the phones of the family can read them (door.ts).
import { FILE, HAND_KEEP_MS, idOf, isLocked, isOver, KINDS, LOCK_KEEP_MS, mayEdit, MESSAGE_KEEP_MS, MOMENT, MOMENTS, nextReminder, NOTE, ownsPlan, PLAN_KEEP_MS, PUTS, partOf, piecesOf, sealed, STAMPS, thingsSaid, type Kind, type Locked, type Moment, type No, type Note, type Passed, type Plan, type Put as Open, type Rules, type Sealed, type Stamped, type ThingsMessage, type Want } from '@zia/shared';
import { promiseOf } from './crypto';
import { Door } from './door';
import { plainWithin } from './jpeg';
import { push } from './push';

const DAY = 24 * 3_600_000;
const PAGE = 100; // things in one message to a phone
const GONE_MS = 60 * DAY; // a phone that was away for longer starts afresh
const BURST = 60, REFILL = 4; // changes of one person: at once, and then in a second
const PER_DAY = 10_000; // changes of one family. The free plan has 100,000 written rows a day for everyone
const BYTES = 400e6; // of one family. The free plan has 5 GB for all families together, and then nothing can be written, not even an SOS
const PING_GAP = 60_000; // between two notifications for one person
const WAKE_GAP = 15 * 60_000;
const CHAT: readonly Row['kind'][] = ['msg', 'react', 'vote', 'hand', 'lock', 'seen', 'moment', 'like', 'note', 'tick', 'spot']; // for a child only once a guardian allows it
const SAID: readonly Row['kind'][] = ['msg', 'moment']; // someone who joins later does not get what was there before
const ONCE: readonly Row['kind'][] = ['msg', 'hand', 'plan', 'moment', 'note']; // each has an id of its own, and stays deleted
const OWN: readonly Row['kind'][] = ['quiet', 'hide']; // seen by nobody else

type Row = { id: string; kind: Kind | 'lock'; by: string; at: number; rev: number; data: string | null; gone: number | null };
type Put = (Exclude<Open, { kind: Locked }> | { id: string; kind: Locked; data: Sealed | null }) & { was?: number };
type Who = { id: string; name: string | null; role: string; phones: string }; // the table is kept by sos.ts
const PICTURES = { free: 1e9, plus: 5e9 } as const; // bytes of the moments of one family
const PICTURES_DAY = 500; // of one family: a picture whose message never comes does not count in PER_DAY
const AT_ONCE = 15; // photos deleted in one go: two questions each, and the free plan has 50
const SWEEP_GAP = 10 * 60_000; // when photos could not be deleted, try again then
const NEWS = { plan: 'New plan', changed: 'Changed the plans', moment: 'New photo', note: 'New note' } as const; // said about who did it, never what
type News = keyof typeof NEWS;
type Send = (m: ThingsMessage) => void;
export type Phone = { user: string; phone?: string; session: string; send: Send }; // phone: its name in the lock
// Where the photos of this family's moments are, but for the small ones: in a private bucket (bucket.ts)
export type Bin = { put(of: string, data: Uint8Array): Promise<unknown>; get(of: string): Promise<Uint8Array | null>; drop(id: string): Promise<unknown> };
type Size = 'small' | 'big' | 'full';
type Pic = { id: string; by: string; bytes: number; ready: number; full: number };

export class Things {
  private woken = new Map<string, number>(); // when a phone was last asked to hand photos on
  private spent = new Map<string, { left: number; at: number }>();
  private swept = 0;
  door!: Door;

  constructor(private sql: SqlStorage, private bin: Bin, private token?: string) { this.tables(); }
  tables() {
    this.sql.exec(`create table if not exists things (id text primary key, kind text not null, by text not null, at int not null, rev int not null, data text, gone int) without rowid;
      create unique index if not exists things_rev on things (rev);
      create index if not exists things_gone on things (gone) where gone is not null;
      create table if not exists things_count (one int primary key check (one = 1), rev int not null, floor int not null, day int not null, day_rev int not null);
      insert or ignore into things_count values (1, 0, 0, 0, 0);
      create table if not exists things_since (person text primary key, rev int not null) without rowid;
      create table if not exists pings (person text primary key, by text not null, n int not null, last int not null, due int) without rowid;
      create table if not exists news (person text, topic text, by text not null, what text not null, due int not null, primary key (person, topic)) without rowid;
      drop table if exists pictures;
      create table if not exists pics (id text primary key, by text not null, at int not null, bytes int not null, small blob not null, ready int not null, full int not null);
      create table if not exists drops (name text primary key) without rowid;
      create table if not exists plan (one int primary key check (one = 1), plus int not null, keep int not null, full int not null);
      insert or ignore into plan values (1, 0, 0, 0);
      create table if not exists bells (plan text, person text, due int not null, primary key (plan, person)) without rowid;`);
    this.door = new Door(this.sql, (user) => this.mayChat(user));
  }

  // over: an event that has ended. What was said can be read for a while, and nothing new comes
  private stage(): 'family' | 'event' | 'over' { const e = this.sql.exec<{ ends: number }>('select ends from event').toArray()[0]; return !e ? 'family' : e.ends > Date.now() ? 'event' : 'over'; }
  // A child at an event is on the map and nowhere else: whoever else is there, no guardian chose them
  private onlyMap(user: string) { return this.who(user)?.role === 'child' && this.stage() !== 'family'; }

  private count() { return this.sql.exec<{ rev: number; floor: number; day: number; day_rev: number }>('select * from things_count').one(); }
  private next() { return this.sql.exec<{ rev: number }>('update things_count set rev = rev + 1 returning rev').one().rev; }
  private rows(where: string, ...args: (string | number)[]) { return this.sql.exec<Row>(`select * from things where ${where}`, ...args).toArray(); }
  private who(id: string) { return this.sql.exec<Who>('select * from who where id = ?', id).toArray()[0]; }

  // The people as the database has them. True: someone left, so everything of theirs is gone and phones start afresh.
  know(people: { id: string }[], plan?: Rules['plan']) {
    if (plan) this.sql.exec('update plan set plus = ?, keep = ?, full = ?', plan.plus ?? 0, plan.keep ?? 0, plan.full ? 1 : 0);
    const here = new Set(people.map((p) => p.id)), known = this.sql.exec<{ person: string }>('select person from things_since').toArray().map((r) => r.person);
    let left = false;
    for (const id of known) {
      if (here.has(id)) continue;
      left = true;
      for (const { id: message } of this.rows(`by = ? and kind in ('msg', 'moment', 'note')`, id)) this.around(message);
      this.sql.exec(`update things set by = substr(id, 6) where kind = 'chat' and by = ?`, id); // what a guardian allowed stays allowed
      this.partOf(id);
      this.sql.exec(`update things set data = json_remove(data, '$.last') where kind = 'note' and json_extract(data, '$.last') = ?`, id);
      this.sql.exec(`update things set by = coalesce((select n.by from things n where n.id = substr(things.id, 1, 36)), by) where kind = 'spot' and by = ?`, id); // the notes of others hang where they hung
      this.sql.exec(`delete from things where (by = ?1 and kind <> 'lock') or id = ?2 or id in (select id from things where kind = 'hide' and substr(id, -length(?1)) = ?1)`, id, idOf.chat(id)); // the others still need the changes of the lock
      this.sql.exec('delete from things_since where person = ?', id);
      this.sql.exec('delete from pings where person = ?1 or by = ?1', id);
      this.sql.exec('delete from news where person = ?1 or by = ?1', id);
      this.sql.exec('delete from bells where person = ?', id);
      this.forget('by = ?', id);
    }
    const rev = this.count().rev;
    for (const id of here) if (!known.includes(id)) this.sql.exec('insert into things_since values (?, ?)', id, rev); // reads from here on, not what was said before
    if (left) this.sql.exec('update things_count set floor = ?', this.next());
    this.door.check();
    return left;
  }

  // Someone who leaves takes along the plans that were only theirs. What others take part in stays with those others.
  private partOf(id: string) {
    const rest = this.sql.exec<Who>('select * from who').toArray().filter((w) => w.id !== id), heir = rest.find((w) => w.role !== 'child') ?? rest[0];
    for (const r of this.rows(`kind = 'plan' and data is not null`)) {
      const p = JSON.parse(r.data!) as Plan, stay = (x: string) => x !== id && rest.some((w) => w.id === x), who = p.who.filter(stay), edit = p.edit?.filter(stay);
      if ((p.who.length && !who.length) || (!who.length && !heir)) { if (r.by === id || p.who.length) this.sql.exec('delete from things where id = ?', r.id); continue; }
      if (r.by === id || who.length < p.who.length || edit?.length !== p.edit?.length) this.sql.exec('update things set by = ?, data = ? where id = ?', r.by === id ? who[0] ?? heir!.id : r.by, JSON.stringify({ ...p, who, edit }), r.id);
    }
  }

  // The answers to a message, or the ticks of a note
  private around(id: string) { this.sql.exec('delete from things where id > ? and id < ?', `${id}:`, `${id};`); }

  // What the owner of this space pays for. It ends by the clock, also when nobody tells us
  private plan(now = Date.now()) {
    const p = this.sql.exec<{ plus: number; keep: number; full: number }>('select plus, keep, full from plan').one(), plus = p.plus > now;
    return { plus, full: plus && !!p.full, keep: MESSAGE_KEEP_MS[Math.max(p.plus, p.keep) > now ? 'plus' : 'free'] };
  }

  // --- who may what ---

  mayChat(user: string) {
    const who = this.who(user);
    if (!who) return false;
    if (who.role !== 'child') return true;
    if (this.onlyMap(user)) return false;
    const said = this.rows('id = ?', idOf.chat(user))[0]?.data;
    return !!said && (JSON.parse(said) as { on: boolean }).on;
  }
  // For one person: which rows they may have
  private sees(user: string) {
    const chat = this.mayChat(user), map = this.onlyMap(user), since = this.sql.exec<{ rev: number }>('select rev from things_since where person = ?', user).toArray()[0]?.rev ?? Infinity;
    return (r: Row) => (OWN.includes(r.kind) ? r.by === user : !map && (!CHAT.includes(r.kind) || (chat && (!SAID.includes(r.kind) || r.rev > since) && (r.kind !== 'hand' || !r.data || r.by === user || this.door.whose((JSON.parse(r.data) as Sealed).to!) === user))));
  }
  private may(user: string, p: Put, is: Row | undefined) {
    const guardian = (id: string) => ['owner', 'guardian'].includes(this.who(id)?.role ?? '');
    const other = p.id.slice(p.id.lastIndexOf(':') + 1);
    switch (p.kind) {
      case 'msg': return this.mayChat(user) && /^[0-9a-f-]{36}$/.test(p.id) && (p.data ? !is && !!p.data.s && (p.data.p?.parts?.length ?? 0) <= piecesOf(FILE[p.data.p?.big || this.plan().plus ? 'plus' : 'free']) : !is || is.by === user || guardian(user));
      // the chat so far, for a phone that is in the lock. Whoever it is for takes it away again
      case 'hand': return this.mayChat(user) && /^[0-9a-f-]{36}$/.test(p.id) && (p.data ? !is && !!p.data.s && !!p.data.p?.parts && !!p.data.to && !!this.door.whose(p.data.to) : !is || this.sees(user)(is));
      case 'plan': return !this.onlyMap(user) && /^[0-9a-f-]{36}$/.test(p.id) && !is?.gone && (!is || (!!is.data && mayEdit(JSON.parse(is.data) as Plan, is.by, user, this.who(user)?.role)));
      case 'moment': return this.mayChat(user) && /^[0-9a-f-]{36}$/.test(p.id) && !is?.gone && (p.data ? (is ? is.by === user : !!this.picture(p.id, user)?.ready) : !is || is.by === user || guardian(user));
      case 'note': return this.mayChat(user) && /^[0-9a-f-]{36}$/.test(p.id) && !is?.gone && (!!p.data || !is || is.by === user || guardian(user)); // anyone may change it, as on a real door
      case 'spot': return this.mayChat(user) && !!p.data && p.id === idOf.spot(p.id.slice(0, 36)) && this.rows(`id = ? and kind = 'note' and data is not null`, p.id.slice(0, 36)).length > 0;
      case 'tick': { // anyone may tick a line that is there
        const note = this.rows(`id = ? and kind = 'note' and data is not null`, p.id.slice(0, 36))[0];
        return this.mayChat(user) && !!p.data && !!note && !!(JSON.parse(note.data!) as Note).list?.some((x) => p.id === idOf.tick(note.id, x.k));
      }
      case 'react': case 'vote': case 'like': {
        const to = this.rows('id = ?', p.id.slice(0, 36))[0];
        return this.mayChat(user) && p.id === idOf[p.kind](p.id.slice(0, 36), user) && to?.kind === (p.kind === 'like' ? 'moment' : 'msg') && to.data !== null && this.sees(user)(to) && (p.kind === 'like' || !p.data || !!p.data.s);
      }
      case 'seen': return this.mayChat(user) && p.id === idOf.seen(user) && !!p.data;
      case 'quiet': return p.id === idOf.quiet(user);
      case 'hide': return p.id === idOf.hide(user, other) && other !== user && !!this.who(other);
      case 'chat': return this.stage() === 'family' && p.id === idOf.chat(other) && this.who(other)?.role === 'child' && guardian(user) && !!p.data;
    }
  }

  // --- from a phone ---

  // False: this was not about things. `all`: every phone of the family that asked for them
  hear(json: unknown, me: Phone, all: () => Phone[]) {
    const said = thingsSaid.safeParse(json);
    if (!said.success) return false;
    if ('since' in said.data) {
      if (me.phone && this.mayChat(me.user)) this.door.seen(me.user, me.phone, me.session);
      this.catchUp(me, said.data.since, said.data.afresh);
    } else if ('put' in said.data) this.take(said.data.put as Put[], said.data.turn, me, all);
    else if ('stamps' in said.data) { if (this.mayChat(me.user) && !this.limit(me.user, Date.now(), true)) this.stamps(me, said.data.stamps); }
    else if ('door' in said.data) { if (this.mayChat(me.user)) me.send({ door: this.door.forIn() }); }
    else if ('lock' in said.data) this.lock(said.data.lock, me, all);
    else return false; // about a photo of the chat (post.ts)
    return true;
  }

  // A phone comes into the lock, or takes out those who may not read any more. When someone was faster it hears how things are
  private lock({ s, ...said }: { s: string; info: string; turn: number; v: number; tidy: boolean }, me: Phone, all: () => Phone[]) {
    const now = Date.now(), rev = me.phone && this.mayChat(me.user) && !this.limit(me.user, now, false) ? this.door.take(me.user, me.phone, me.session, said, () => this.next()) : null;
    if (rev === null) return this.tellDoor([me], true);
    const row: Row = { id: `lock:${rev}`, kind: 'lock', by: me.user, at: now, rev, data: JSON.stringify({ s, phone: me.phone }), gone: null };
    this.sql.exec('insert into things values (?, ?, ?, ?, ?, ?, ?)', row.id, row.kind, row.by, row.at, row.rev, row.data, row.gone);
    this.spread([row], all());
    this.tellDoor(all());
  }
  // What a phone brings from another one or from a backup counts only when it is still here, and word for word as it was sent (`c`)
  private stamps(me: Phone, before: number) {
    const all = this.rows(`kind in ('msg', 'react', 'vote') and data is not null and rev < ? order by rev desc limit ?`, before, STAMPS), sees = this.sees(me.user);
    me.send({ stamps: all.filter(sees).map((r) => ({ id: r.id, kind: r.kind, by: r.by, at: r.at, rev: r.rev, c: (JSON.parse(r.data!) as Sealed).c }) as Stamped), end: all.length < STAMPS });
  }
  tellDoor(phones: Phone[], always = false) {
    if (!this.door.changed && !always) return;
    if (!always) this.door.changed = false;
    const lock = this.door.state();
    for (const p of phones) if (p.phone && this.mayChat(p.user)) p.send({ lock });
  }

  private take(puts: Put[], turn: number | undefined, me: Phone, all: () => Phone[]) {
    const now = Date.now(), no: No[] = [], ok: string[] = [], done: Row[] = [], again: Row[] = [];
    for (const raw of puts.slice(0, PUTS)) {
      const data = raw.data === null ? null : (isLocked(raw.kind) ? sealed : KINDS[raw.kind]).safeParse(raw.data);
      if (data && !data.success) { no.push({ id: raw.id, why: 'no' }); continue; }
      if (raw.kind === 'plan' && data) { // someone in it may have left while this phone was away
        const p = data.data as unknown as Plan, who = p.who.filter((x) => !!this.who(x));
        p.who = p.who.length && !who.length ? [me.user] : who; // nobody left of them: it stays, with who wrote it
        const was = this.rows(`id = ? and kind = 'plan' and data is not null`, raw.id)[0];
        const edit = was && !ownsPlan(was.by, me.user, this.who(me.user)?.role) ? (JSON.parse(was.data!) as Plan).edit : p.edit?.filter((x) => !!this.who(x));
        if (edit) p.edit = edit; else delete p.edit;
      }
      const is = this.rows('id = ?', raw.id)[0];
      if (raw.kind === 'note' && data) { const n = data.data as unknown as Note; delete n.last; if (is && is.by !== me.user) n.last = me.user; }
      const p = { ...raw, data: data && data.data } as Put, text = p.data && JSON.stringify(p.data);
      if (is && is.kind !== p.kind) { no.push({ id: p.id, why: 'no' }); continue; }
      const note = p.kind === 'note' && !!text && this.mayChat(me.user);
      if (note && is?.data === text) { again.push(is); ok.push(p.id); continue; }
      if (note && raw.was !== undefined && is?.rev !== raw.was) { // someone was faster, or took it down
        again.push(is ?? { id: p.id, kind: 'note', by: me.user, at: now, rev: 0, data: null, gone: now });
        no.push({ id: p.id, why: 'old' });
        continue;
      }
      if (is && p.kind !== 'spot' && is.by === me.user && (is.data === text || ((p.kind === 'msg' || p.kind === 'hand') && text && is.data) || (is.gone && ONCE.includes(p.kind)))) { again.push(is); ok.push(p.id); continue; } // it came before
      if (!is && !text) { again.push({ id: p.id, kind: p.kind, by: me.user, at: now, rev: 0, data: null, gone: now }); ok.push(p.id); continue; } // nothing there to delete
      if (p.kind === 'seen' && is?.data && p.data && (JSON.parse(is.data) as { rev: number }).rev >= p.data.rev) { again.push(is); ok.push(p.id); continue; }
      if (!this.may(me.user, p, is)) { no.push({ id: p.id, why: 'no' }); continue; }
      if (p.data && !(['seen', 'quiet', 'hide'] as Kind[]).includes(p.kind) && this.stage() === 'over') { no.push({ id: p.id, why: 'no' }); continue; }
      if (isLocked(p.kind) && text && !this.door.open(me.user, me.phone, turn)) { no.push({ id: p.id, why: 'late' }); continue; }
      const why = this.limit(me.user, now, text === null) ?? (p.kind === 'note' && text && !is && this.rows(`kind = 'note' and data is not null`).length >= NOTE.each ? 'full' : null);
      if (why) { no.push({ id: p.id, why }); continue; }
      done.push(this.write(p, me.user, text, is, now));
      ok.push(p.id);
    }
    if (again.length) me.send({ things: again.map(shown) });
    if (done.length) { const phones = all(); this.spread(done, phones); for (const r of done) if (r.kind === 'plan') this.bells(r, [me.user, ...phones.map((p) => p.user)], now); this.tellDoor(phones); }
    if (no.some((n) => n.why === 'late')) this.tellDoor([me], true); // first how the lock is now, then what has to be locked again
    me.send({ ok, no });
  }
  private spread(done: Row[], phones: Phone[]) {
    const chats = done.filter((r) => r.kind === 'chat').map((r) => r.id.slice(5));
    for (const phone of phones) {
      if (chats.includes(phone.user)) { this.catchUp(phone, 0); continue; } // the chat opened or closed for them
      const sees = this.sees(phone.user), mine = done.filter(sees);
      if (mine.length) phone.send({ things: mine.map(shown), rev: done.at(-1)!.rev });
    }
  }

  private write(p: Put, user: string, text: string | null, is: Row | undefined, now: number): Row {
    const row: Row = { id: p.id, kind: p.kind, by: is?.by ?? user, at: (SAID.includes(p.kind) || p.kind === 'note') && is ? is.at : now, rev: this.next(), data: text, gone: text === null ? now : null };
    this.sql.exec('insert or replace into things values (?, ?, ?, ?, ?, ?, ?)', row.id, row.kind, row.by, row.at, row.rev, row.data, row.gone);
    if (p.kind === 'msg') { if (text) this.ping(user, now); else this.around(p.id); }
    if (p.kind === 'moment') {
      if (!text) { this.around(p.id); this.forget('id = ?', p.id); }
      else if (!is) for (const w of this.awake(user, now)) this.news(w.id, 'moments', user, 'moment', now);
    }
    if (p.kind === 'note') {
      if (!text) this.around(p.id);
      else if (!is) for (const w of this.awake(user, now)) this.news(w.id, 'notes', user, 'note', now);
    }
    if (p.kind === 'plan') this.tell(user, is?.data ?? null, text, now);
    if (p.kind === 'chat') this.door.check(now);
    if (p.kind === 'seen') this.sql.exec('delete from pings where person = ?', user);
    return row;
  }

  // Deleting is always possible, whatever is full
  private limit(user: string, now: number, deleting: boolean): 'slow' | 'full' | null {
    const s = this.spent.get(user) ?? { left: BURST, at: now };
    s.left = Math.min(BURST, s.left + ((now - s.at) / 1000) * REFILL);
    s.at = now;
    this.spent.set(user, s);
    if (s.left < 1) return 'slow';
    s.left--;
    if (deleting) return null;
    const c = this.count(), day = Math.floor(now / DAY);
    if (c.day !== day) this.sql.exec('update things_count set day = ?, day_rev = rev', day);
    else if (c.rev - c.day_rev >= PER_DAY) return 'full';
    return this.sql.databaseSize > BYTES ? 'full' : null;
  }

  // --- to a phone ---

  // Messages, their reactions and the changes of the lock only from `since` on, also when the rest starts afresh: each phone
  // keeps what it has opened, and older ones it could not open. All in one order, as the lock needs it.
  catchUp(me: Phone, since: number, afresh = false) {
    this.sql.exec('delete from bells where person = ?', me.user); // now its own reminders ring
    const { rev, floor } = this.count(), fresh = afresh || since === 0 || since < floor || since > rev;
    const list = (fresh
      ? this.rows(`((kind not in ('msg', 'react', 'vote', 'hand', 'lock') and data is not null) or (kind in ('msg', 'react', 'vote', 'hand', 'lock') and rev > ?)) order by rev`, since || rev)
      : this.rows('rev > ? order by rev', since)).filter(this.sees(me.user));
    for (let i = 0; i === 0 || i < list.length; i += PAGE) me.send({ things: list.slice(i, i + PAGE).map(shown), ...(fresh && i === 0 && { fresh: true as const }), ...(i + PAGE >= list.length && { rev }) });
    this.tellDoor([me], true);
  }
  // An admin of Zia removes something that was reported (0018). For the family it is as if its author had deleted it.
  remove(id: string, all: () => Phone[]) {
    const r = this.rows('id = ?', id)[0];
    if (!r?.data || !(SAID.includes(r.kind) || r.kind === 'note')) return;
    this.spread([this.write({ id, kind: r.kind, data: null } as Put, r.by, null, r, Date.now())], all());
  }
  // What someone reports: only what they can read themselves, and not their own. The words of a message come from the phone that
  // reports it, with the proof that they are the ones that were sent. A photo of the chat comes from there too: `print` tells
  // whether it is the same one
  // A note counts as said by who changed it last
  async message(user: string, id: string, proof?: { data: string; k: string }): Promise<{ by: string; at: number; text: string; picture: Uint8Array | null; print: string | null; drawing: string | null } | 'unproven' | null> {
    const r = this.rows('id = ?', id)[0];
    if (!r?.data || !(SAID.includes(r.kind) || r.kind === 'note') || !this.sees(user)(r)) return null;
    const last = r.kind === 'note' ? (JSON.parse(r.data) as Note).last : undefined, by = last ?? r.by;
    if (by === user) return null;
    const said = { by, at: r.at, picture: null, print: null, drawing: null };
    if (r.kind === 'msg') {
      if (!proof || (await promiseOf(proof.k, id, r.kind, r.by, proof.data)) !== (JSON.parse(r.data) as Sealed).c) return 'unproven';
      const d = KINDS.msg.safeParse(jsonOf(proof.data)).data;
      return { ...said, text: d ? [d.text, d.file && `File: ${d.file.name}`, d.video && 'A video. This is its first picture', ...(d.poll?.of.map((x) => `○ ${x.t}`) ?? [])].filter(Boolean).join('\n') : proof.data, print: d?.pic?.print ?? null };
    }
    const d = JSON.parse(r.data) as Partial<Note & Moment>;
    return { ...said, text: [d.text, ...(d.list ?? []).map((x) => `- ${x.t}`), last && '(Someone else put this note up. This person changed it last, so not all of it need be theirs.)'].filter(Boolean).join('\n'), picture: r.kind === 'moment' ? await this.bin.get(`${id}/big`) : null, drawing: d.ink ? JSON.stringify(d.ink) : null };
  }

  // --- photos. Those of the chat, and its files, are only on the phones of the family: here is what each must be, and who may have it ---

  chatPhoto(user: string, id: string, size: Want['size']): { by: string; print: string; readers: string[] } | null {
    const r = this.rows(`id = ? and kind in ('msg', 'hand') and data is not null`, id)[0];
    if (!r || !this.sees(user)(r)) return null;
    const { p } = JSON.parse(r.data!) as Sealed, part = partOf(size), print = part !== null ? p?.parts?.[part] : size === 'full' ? this.plan().full && p?.full : p?.big;
    return print ? { by: r.by, print, readers: this.sql.exec<Who>('select * from who').toArray().map((w) => w.id).filter((w) => this.sees(w)(r)) } : null;
  }

  // Those of moments are here before the moment itself, so that nobody sees one without it. The small one is in this room,
  // the others are in the bucket.

  private picture(id: string, by: string) { return this.sql.exec<Pic>('select id, by, bytes, ready, full from pics where id = ? and by = ?', id, by).toArray()[0]; }
  private room() { return PICTURES[this.plan().plus ? 'plus' : 'free'] - this.sql.exec<{ bytes: number }>('select coalesce(sum(bytes), 0) as bytes from pics').one().bytes; }
  private forget(where: string, arg: string | number) {
    this.sql.exec(`insert or ignore into drops select id from pics where ${where}`, arg);
    this.sql.exec(`delete from pics where ${where}`, arg);
  }
  // All of the photos are to go, as the event is over for good. What this answers is still in the bucket: `later` keeps it on the list
  async leave(): Promise<string[]> { this.forget('at >= ?', 0); await this.sweep(); return this.sql.exec<{ name: string }>('select name from drops').toArray().map((r) => r.name); }
  later(names: string[]) { for (const n of names) this.sql.exec('insert or ignore into drops values (?)', n); }
  // Out of the bucket too. What does not work now stays on the list
  async sweep() {
    this.swept = Date.now();
    for (const { name } of this.sql.exec<{ name: string }>('select name from drops limit ?', AT_ONCE).toArray()) {
      try { await this.bin.drop(name); } catch (e) { return void console.error('photos:', (e as Error).message); }
      this.sql.exec('delete from drops where name = ?', name);
    }
    this.swept = 0;
  }
  async keepPicture(user: string, id: string, small: Uint8Array, big: Uint8Array): Promise<'ok' | 'no' | 'slow' | 'full'> {
    const has = this.picture(id, user);
    if (has?.ready) return 'ok'; // it came before
    if (!has) {
      if (!this.mayChat(user) || this.rows('id = ?', id).length || this.sql.exec('select 1 from pics where id = ?', id).toArray().length) return 'no';
      const now = Date.now(), why = this.limit(user, now, false), bytes = small.length + big.length;
      if (why) return why;
      if (bytes > this.room()) return 'full';
      if (this.sql.exec<{ n: number }>('select count(*) as n from pics where at > ?', now - DAY).one().n >= PICTURES_DAY) return 'slow';
      this.sql.exec('insert or ignore into pics values (?, ?, ?, ?, ?, 0, 0)', id, user, now, bytes, small.slice().buffer as ArrayBuffer);
    }
    await this.bin.put(`${id}/big`, big);
    this.sql.exec('update pics set ready = 1 where id = ? and ready = 0', id);
    if (this.picture(id, user)) return 'ok';
    this.sql.exec('insert or ignore into drops values (?)', id); // this person left in the meantime
    return 'no';
  }
  // The same photo, larger
  async keepFull(user: string, id: string, photo: ReadableStream<Uint8Array>): Promise<'ok' | 'no' | 'full' | 'bad'> {
    const may = this.mayFull(user, id);
    if (typeof may === 'string') return may;
    const b = plainWithin(new Uint8Array(await new Response(photo).arrayBuffer()), MOMENT.full, may.bytes, may.pixels);
    if (!b) return 'bad';
    await this.bin.put(`${id}/full`, b);
    this.keptFull(user, id, b.length);
    return 'ok';
  }
  mayFull(user: string, id: string): { pixels: number; bytes: number } | 'ok' | 'no' | 'full' {
    const p = this.picture(id, user), most = MOMENTS[this.plan().plus ? 'plus' : 'free'];
    if (!p?.ready) return 'no';
    if (p.full) return 'ok';
    return most.bytes > this.room() ? 'full' : { pixels: most.pixels, bytes: most.bytes };
  }
  keptFull(user: string, id: string, bytes: number) {
    if (this.picture(id, user)) this.sql.exec('update pics set bytes = bytes - full + ?1, full = ?1 where id = ?2', bytes, id);
    else this.sql.exec('insert or ignore into drops values (?)', id); // deleted in the meantime
  }
  async pictureFor(user: string, id: string, size: Size): Promise<Uint8Array | null> {
    const r = this.rows(`id = ? and kind = 'moment' and data is not null`, id)[0];
    if (!r || !this.sees(user)(r)) return null;
    const p = this.sql.exec<{ small: ArrayBuffer; full: number }>('select small, full from pics where id = ? and ready = 1', id).toArray()[0];
    if (!p || (size === 'full' && !p.full)) return null;
    return size === 'small' ? new Uint8Array(p.small) : this.bin.get(`${id}/${size}`);
  }

  // --- notifications: who wrote, never what ---

  // Those who hear of what this person writes or shows
  private awake(by: string, now: number) {
    const quiet = new Map(this.rows(`kind = 'quiet' and data is not null`).map((r) => [r.by, (JSON.parse(r.data!) as { until: number }).until]));
    return this.sql.exec<Who>('select * from who').toArray().filter((w) => w.id !== by && w.phones !== '[]' && (quiet.get(w.id) ?? 0) <= now && this.mayChat(w.id) && !this.rows('id = ? and data is not null', idOf.hide(w.id, by)).length);
  }
  private ping(by: string, now: number) {
    for (const w of this.awake(by, now)) {
      const last = this.sql.exec<{ last: number }>('select last from pings where person = ?', w.id).toArray()[0]?.last ?? 0;
      const due = Math.max(now, last + PING_GAP);
      this.sql.exec('insert into pings values (?1, ?2, 1, 0, ?3) on conflict (person) do update set by = ?2, n = n + 1, due = coalesce(due, ?3)', w.id, by, due);
    }
  }
  // Those who take part hear of it, once for changes that come close together
  private tell(by: string, before: string | null, after: string | null, now: number) {
    const all = this.sql.exec<Who>('select * from who').toArray();
    const parts = (text: string | null) => { if (!text) return []; const { who } = JSON.parse(text) as Plan; return who.length ? who : all.map((w) => w.id); };
    const what: News = before ? 'changed' : 'plan';
    for (const w of all) {
      if (w.id === by || w.phones === '[]' || ![...parts(before), ...parts(after)].includes(w.id)) continue;
      this.news(w.id, 'plans', by, what, now);
    }
  }
  private news(person: string, topic: 'plans' | 'moments' | 'notes', by: string, what: News, now: number) {
    this.sql.exec(`insert into news values (?1, ?2, ?3, ?4, ?5) on conflict (person, topic) do update set what = case when topic <> 'plans' or (by = ?3 and what = ?4) then what else 'changed' end, by = ?3`, person, topic, by, what, now + PING_GAP / 4);
  }
  private async ringNews(now: number) {
    const due = this.sql.exec<{ person: string; topic: string; by: string; what: News }>('delete from news where due <= ? returning person, topic, by, what', now).toArray();
    const notes = due.flatMap(({ person, topic, by, what }) => (JSON.parse(this.who(person)?.phones ?? '[]') as string[]).map((to) => ({
      to, title: this.who(by)?.name ?? 'Your family', body: NEWS[what], data: { [topic]: true, person: by }, channelId: topic, sound: 'default', tag: topic, collapseId: topic, ttl: DAY / 1000,
    })));
    if (notes.length && !(await push(notes, this.token))) for (const d of due) this.sql.exec('insert or ignore into news values (?, ?, ?, ?, ?)', d.person, d.topic, d.by, d.what, now + PING_GAP);
  }
  // Phones remind by themselves (apps/mobile/src/plans/rings.ts). One that has not heard of a plan yet cannot, so we ring it.
  private bells(r: Row, heard: string[], now: number) {
    this.sql.exec('delete from bells where plan = ?', r.id);
    if (!r.data) return;
    const p = JSON.parse(r.data) as Plan, due = nextBell(p, now);
    if (due === null) return;
    for (const w of this.sql.exec<Who>('select * from who').toArray()) {
      if (w.phones !== '[]' && !heard.includes(w.id) && (!p.who.length || p.who.includes(w.id))) this.sql.exec('insert into bells values (?, ?, ?)', r.id, w.id, due);
    }
  }
  private async ringBells(now: number) {
    const notes = this.sql.exec<{ plan: string; person: string }>('delete from bells where due <= ? returning plan, person', now).toArray().flatMap(({ plan, person }) => {
      const r = this.rows('id = ? and data is not null', plan)[0];
      if (!r) return [];
      const next = nextBell(JSON.parse(r.data!) as Plan, now);
      if (next !== null) this.sql.exec('insert into bells values (?, ?, ?)', plan, person, next);
      return (JSON.parse(this.who(person)?.phones ?? '[]') as string[]).map((to) => ({
        to, title: 'Zia', body: 'A plan is coming up', data: { plans: true, person: r.by }, channelId: 'reminders', sound: 'default', tag: 'reminder', collapseId: 'reminder', ttl: 1_800,
      }));
    });
    if (notes.length) await push(notes, this.token); // too late is of no use, so it is not tried again
  }
  // Someone is asked to take the space over. Asked once, so it goes out at once or not at all
  async asked(by: string, whom: string) {
    const to = JSON.parse(this.who(whom)?.phones ?? '[]') as string[];
    if (to.length) await push(to.map((to) => ({ to, title: this.who(by)?.name ?? 'Your family', body: 'Asks you something', data: { asks: true, person: by }, channelId: 'chat', sound: 'default', tag: 'asks', collapseId: 'asks', ttl: DAY / 1000 })), this.token);
  }
  // Someone waits for a photo that this person's closed phone may have: it wakes for a moment to hand it on (post.ts), and
  // shows nothing. Not urgent: phones trust an app less that wakes them for nothing to see, and an SOS needs that trust.
  async wake(person: string, space: string) {
    const now = Date.now(), to = JSON.parse(this.who(person)?.phones ?? '[]') as string[];
    if (!to.length || now - (this.woken.get(person) ?? 0) < WAKE_GAP) return;
    this.woken.set(person, now);
    await push(to.map((to) => ({ to, data: { photos: space }, contentAvailable: true, priority: 'normal', ttl: WAKE_GAP / 1000 })), this.token);
  }
  async ring() {
    await this.ringNews(Date.now());
    await this.ringBells(Date.now());
    const now = Date.now(), due = this.sql.exec<{ person: string; by: string; n: number }>('update pings set due = null, last = ?1 where due <= ?1 returning person, by, n', now).toArray();
    const notes = due.flatMap(({ person, by, n }) => (JSON.parse(this.who(person)?.phones ?? '[]') as string[]).map((to) => ({
      to, title: this.who(by)?.name ?? 'Your family', body: n === 1 ? 'New message' : `${n} new messages`, data: { chat: true, person: by },
      channelId: 'chat', sound: 'default', tag: 'chat', collapseId: 'chat', ttl: DAY / 1000,
    })));
    if (notes.length && !(await push(notes, this.token))) for (const { person } of due) this.sql.exec('update pings set due = ? where person = ? and due is null', now + PING_GAP, person);
  }

  // --- by the clock of the room ---

  due() {
    const now = Date.now();
    const ping = Math.min(...['pings', 'news', 'bells'].map((t) => this.sql.exec<{ due: number | null }>(`select min(due) as due from ${t}`).one().due ?? Infinity));
    const { keep } = this.plan(now);
    const first = this.rows(`kind = 'msg' order by rev limit 1`)[0]?.at ?? Infinity;
    const gone = this.sql.exec<{ gone: number | null }>("select min(gone) as gone from things where gone is not null and kind not in ('msg', 'react', 'vote')").one().gone ?? Infinity;
    const plans = this.rows(`kind = 'plan' limit 1`).length ? now + 30 * DAY : Infinity; // to look whether some are over for long
    const words = this.rows(`kind in ('msg', 'react', 'vote') and data like '{"s"%' order by rev limit 1`)[0]?.at ?? Infinity, lock = this.rows(`kind = 'lock' order by rev limit 1`)[0]?.at ?? Infinity, hand = this.rows(`kind = 'hand' order by rev limit 1`)[0]?.at ?? Infinity;
    const loose = this.sql.exec(`select 1 from pics where id not in (select id from things) limit 1`).toArray().length ? now + 2 * DAY : Infinity;
    const drops = this.sql.exec('select 1 from drops limit 1').toArray().length ? Math.max(now, this.swept + SWEEP_GAP) : Infinity;
    return Math.min(ping, plans, loose, drops, Math.max(Math.min(first + keep, gone + GONE_MS, words + LOCK_KEEP_MS, lock + LOCK_KEEP_MS + DAY, hand + HAND_KEEP_MS, this.door.due()), now + DAY / 4)); // the old ones not one by one
  }
  tidy(now: number) {
    const { keep } = this.plan(now);
    for (const { id } of this.rows(`kind = 'msg' and at <= ?`, now - keep)) { this.sql.exec('delete from things where id >= ? and id < ?', id, `${id};`); }
    for (const r of this.rows(`kind = 'plan' and at <= ? and data is not null`, now - PLAN_KEEP_MS)) if (isOver(JSON.parse(r.data!) as Plan, now - PLAN_KEEP_MS)) this.sql.exec('delete from things where id = ?', r.id);
    this.sql.exec(`delete from things where kind = 'hand' and at <= ?`, now - HAND_KEEP_MS);
    this.forget('at <= ? and id not in (select id from things)', now - DAY); // what it belongs to never came
    // every phone has these by now, or has to come in anew. Of a message its promise stays: it proves a report
    this.sql.exec(`update things set data = json_remove(data, '$.s') where kind in ('msg', 'react', 'vote') and at <= ? and data like '{"s"%'`, now - LOCK_KEEP_MS);
    this.sql.exec(`delete from things where kind = 'lock' and at <= ?`, now - LOCK_KEEP_MS - DAY);
    this.door.check(now);
    // that a message was deleted is known for as long as phones may have it
    const old = this.sql.exec<{ rev: number }>(`delete from things where gone <= ? and kind not in ('msg', 'react', 'vote') returning rev`, now - GONE_MS).toArray();
    if (old.length) this.sql.exec('update things_count set floor = max(floor, ?)', Math.max(...old.map((r) => r.rev)));
  }
}

const nextBell = (p: Plan, now: number) => nextReminder(p, now);
const shown = (r: Row) => ({ id: r.id, kind: r.kind, by: r.by, at: r.at, rev: r.rev, data: r.data === null ? null : JSON.parse(r.data) }) as Passed;
const jsonOf = (t: string): unknown => { try { return JSON.parse(t); } catch { return null; } };
