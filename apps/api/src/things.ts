// What a family keeps together (packages/shared/src/things.ts), inside its live room (room.ts). It is here and not in
// the database so that a message arrives at once and also while the database sleeps, and so that no family's words lie
// beside another's. Every change gets the next number (rev); a phone that was away asks for what came after its last.
// What each person may read or change is decided here, on every message. Nothing here is ever logged.
import { idOf, isOver, KINDS, MESSAGE_KEEP_MS, NOTE, PLAN_KEEP_MS, PUTS, remindAt, thingsSaid, timesOf, type Kind, type No, type Note, type Plan, type Put, type Thing, type ThingsMessage } from '@zia/shared';
import { push } from './push';

const DAY = 24 * 3_600_000;
const FIRST = 100; // messages a new phone gets at once
const PAGE = 100; // things in one message to a phone
const GONE_MS = 60 * DAY; // a phone that was away for longer starts afresh
const BURST = 60, REFILL = 4; // changes of one person: at once, and then in a second
const PER_DAY = 10_000; // changes of one family. The free plan has 100,000 written rows a day for everyone
const BYTES = 400e6; // of one family. The free plan ends at 1 GB, and then nothing can be written, not even an SOS
const PING_GAP = 60_000; // between two notifications for one person
const CHAT: readonly Kind[] = ['msg', 'react', 'seen', 'moment', 'note', 'tick']; // for a child only once a guardian allows it
const SAID: readonly Kind[] = ['msg', 'moment']; // someone who joins later does not get what was there before
const ONCE: readonly Kind[] = ['msg', 'plan', 'moment', 'note']; // each has an id of its own, and stays deleted
const OWN: readonly Kind[] = ['quiet', 'hide']; // seen by nobody else

type Row = { id: string; kind: Kind; by: string; at: number; rev: number; data: string | null; gone: number | null };
type Who = { id: string; name: string | null; role: string; phones: string }; // the table is kept by sos.ts
const PICTURES = 300e6; // bytes of one family, so that messages always have room
const PICTURES_DAY = 500; // of one family: a picture whose moment never comes does not count in PER_DAY
const NEWS = { plan: 'New plan', changed: 'Changed the plans', moment: 'New photo', note: 'New note' } as const; // said about who did it, never what
type News = keyof typeof NEWS;
type Send = (m: ThingsMessage) => void;
export type Phone = { user: string; send: Send };

export class Things {
  private spent = new Map<string, { left: number; at: number }>();

  constructor(private sql: SqlStorage, private token?: string) { this.tables(); }
  tables() {
    this.sql.exec(`create table if not exists things (id text primary key, kind text not null, by text not null, at int not null, rev int not null, data text, gone int) without rowid;
      create unique index if not exists things_rev on things (rev);
      create index if not exists things_gone on things (gone) where gone is not null;
      create table if not exists things_count (one int primary key check (one = 1), rev int not null, floor int not null, day int not null, day_rev int not null);
      insert or ignore into things_count values (1, 0, 0, 0, 0);
      create table if not exists things_since (person text primary key, rev int not null) without rowid;
      create table if not exists pings (person text primary key, by text not null, n int not null, last int not null, due int) without rowid;
      create table if not exists news (person text, topic text, by text not null, what text not null, due int not null, primary key (person, topic)) without rowid;
      create table if not exists pictures (id text primary key, by text not null, at int not null, bytes int not null, small blob not null, big blob not null);
      create table if not exists bells (plan text, person text, due int not null, primary key (plan, person)) without rowid;`);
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
  know(people: { id: string }[]) {
    const here = new Set(people.map((p) => p.id)), known = this.sql.exec<{ person: string }>('select person from things_since').toArray().map((r) => r.person);
    let left = false;
    for (const id of known) {
      if (here.has(id)) continue;
      left = true;
      for (const { id: message } of this.rows(`by = ? and kind in ('msg', 'moment', 'note')`, id)) this.sql.exec('delete from things where id > ? and id < ?', `${message}:`, `${message};`); // the answers to them, and their ticks
      this.sql.exec(`update things set by = substr(id, 6) where kind = 'chat' and by = ?`, id); // what a guardian allowed stays allowed
      this.partOf(id);
      this.sql.exec('delete from things where by = ?1 or id = ?2 or id in (select id from things where kind = ?3 and substr(id, -length(?1)) = ?1)', id, idOf.chat(id), 'hide');
      this.sql.exec('delete from things_since where person = ?', id);
      this.sql.exec('delete from pings where person = ?1 or by = ?1', id);
      this.sql.exec('delete from news where person = ?1 or by = ?1', id);
      this.sql.exec('delete from bells where person = ?', id);
      this.sql.exec('delete from pictures where by = ?', id);
    }
    const rev = this.count().rev;
    for (const id of here) if (!known.includes(id)) this.sql.exec('insert into things_since values (?, ?)', id, rev); // reads from here on, not what was said before
    if (left) this.sql.exec('update things_count set floor = ?', this.next());
    return left;
  }

  // Someone who leaves takes along the plans that were only theirs. What others take part in stays with those others.
  private partOf(id: string) {
    const rest = this.sql.exec<Who>('select * from who').toArray().filter((w) => w.id !== id), heir = rest.find((w) => w.role !== 'child') ?? rest[0];
    for (const r of this.rows(`kind = 'plan' and data is not null`)) {
      const p = JSON.parse(r.data!) as Plan, who = p.who.filter((x) => x !== id && rest.some((w) => w.id === x));
      if ((p.who.length && !who.length) || (!who.length && !heir)) { if (r.by === id || p.who.length) this.sql.exec('delete from things where id = ?', r.id); continue; }
      if (r.by === id || who.length < p.who.length) this.sql.exec('update things set by = ?, data = ? where id = ?', r.by === id ? who[0] ?? heir!.id : r.by, JSON.stringify({ ...p, who }), r.id);
    }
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
    return (r: Row) => (OWN.includes(r.kind) ? r.by === user : !map && (!CHAT.includes(r.kind) || (chat && (!SAID.includes(r.kind) || r.rev > since))));
  }
  private may(user: string, p: Put, is: Row | undefined) {
    const guardian = (id: string) => ['owner', 'guardian'].includes(this.who(id)?.role ?? '');
    const other = p.id.slice(p.id.lastIndexOf(':') + 1);
    switch (p.kind) {
      case 'msg': return this.mayChat(user) && /^[0-9a-f-]{36}$/.test(p.id) && (p.data ? !is : !is || is.by === user || guardian(user));
      case 'plan': return !this.onlyMap(user) && /^[0-9a-f-]{36}$/.test(p.id) && !is?.gone && (!is || is.by === user || this.who(user)?.role !== 'child');
      case 'moment': return this.mayChat(user) && /^[0-9a-f-]{36}$/.test(p.id) && !is?.gone && (p.data ? (is ? is.by === user : !!this.picture(p.id, user)) : !is || is.by === user || guardian(user));
      case 'note': return this.mayChat(user) && /^[0-9a-f-]{36}$/.test(p.id) && !is?.gone && (p.data ? !is || is.by === user : !is || is.by === user || guardian(user));
      case 'tick': { // anyone may tick a line that is there
        const note = this.rows(`id = ? and kind = 'note' and data is not null`, p.id.slice(0, 36))[0];
        return this.mayChat(user) && !!p.data && !!note && !!(JSON.parse(note.data!) as Note).list?.some((x) => p.id === idOf.tick(note.id, x.k));
      }
      case 'react': {
        const message = this.rows('id = ?', p.id.slice(0, 36))[0];
        return this.mayChat(user) && p.id === idOf.react(p.id.slice(0, 36), user) && !!message && SAID.includes(message.kind) && message.data !== null && this.sees(user)(message);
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
    if ('since' in said.data) this.catchUp(me, said.data.since);
    else if ('older' in said.data) this.older(me, said.data.older);
    else this.take(said.data.put as Put[], me, all);
    return true;
  }

  private take(puts: Put[], me: Phone, all: () => Phone[]) {
    const now = Date.now(), no: No[] = [], ok: string[] = [], done: Row[] = [], again: Row[] = [];
    for (const raw of puts.slice(0, PUTS)) {
      const data = raw.data === null ? null : KINDS[raw.kind].safeParse(raw.data);
      if (data && !data.success) { no.push({ id: raw.id, why: 'no' }); continue; }
      if (raw.kind === 'plan' && data) { // someone in it may have left while this phone was away
        const p = data.data as Plan, who = p.who.filter((x) => !!this.who(x));
        p.who = p.who.length && !who.length ? [me.user] : who; // nobody left of them: it stays, with who wrote it
      }
      const p = { ...raw, data: data && data.data } as Put, is = this.rows('id = ?', p.id)[0], text = p.data && JSON.stringify(p.data);
      if (is && is.kind !== p.kind) { no.push({ id: p.id, why: 'no' }); continue; }
      if (is && is.by === me.user && (is.data === text || (is.gone && ONCE.includes(p.kind)))) { again.push(is); ok.push(p.id); continue; } // it came before
      if (!is && !text) { again.push({ id: p.id, kind: p.kind, by: me.user, at: now, rev: 0, data: null, gone: now }); ok.push(p.id); continue; } // nothing there to delete
      if (p.kind === 'seen' && is?.data && p.data && (JSON.parse(is.data) as { rev: number }).rev >= p.data.rev) { again.push(is); ok.push(p.id); continue; }
      if (!this.may(me.user, p, is)) { no.push({ id: p.id, why: 'no' }); continue; }
      if (p.data && !(['seen', 'quiet', 'hide'] as Kind[]).includes(p.kind) && this.stage() === 'over') { no.push({ id: p.id, why: 'no' }); continue; }
      const why = this.limit(me.user, now, text === null) ?? (p.kind === 'note' && text && !is && this.rows(`kind = 'note' and data is not null`).length >= NOTE.each ? 'full' : null);
      if (why) { no.push({ id: p.id, why }); continue; }
      done.push(this.write(p, me.user, text, is, now));
      ok.push(p.id);
    }
    if (again.length) me.send({ things: again.map(shown) });
    if (done.length) { const phones = all(); this.spread(done, phones); for (const r of done) if (r.kind === 'plan') this.bells(r, [me.user, ...phones.map((p) => p.user)], now); }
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
    if (p.kind === 'msg') { if (text) this.ping(user, now); else this.sql.exec('delete from things where id > ? and id < ?', `${p.id}:`, `${p.id};`); }
    if (p.kind === 'moment') {
      if (!text) { this.sql.exec('delete from things where id > ? and id < ?', `${p.id}:`, `${p.id};`); this.sql.exec('delete from pictures where id = ?', p.id); }
      else if (!is) for (const w of this.awake(user, now)) this.news(w.id, 'moments', user, 'moment', now);
    }
    if (p.kind === 'note') {
      if (!text) this.sql.exec('delete from things where id > ? and id < ?', `${p.id}:`, `${p.id};`);
      else if (!is) for (const w of this.awake(user, now)) this.news(w.id, 'notes', user, 'note', now);
    }
    if (p.kind === 'plan') this.tell(user, is?.data ?? null, text, now);
    if (p.kind === 'seen') this.sql.exec('delete from pings where person = ?', user);
    return row;
  }

  // Deleting is always possible, whatever is full
  private limit(user: string, now: number, deleting: boolean): No['why'] | null {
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

  catchUp(me: Phone, since: number) {
    this.sql.exec('delete from bells where person = ?', me.user); // now its own reminders ring
    const { rev, floor } = this.count(), sees = this.sees(me.user), fresh = since === 0 || since < floor || since > rev;
    let list: Row[], end: boolean | undefined;
    if (fresh) {
      const { rows, first, end: last } = this.messages(Infinity, sees, FIRST);
      list = [...this.rows(`kind not in ('msg', 'react') and data is not null order by rev`).filter(sees), ...rows, ...this.rows(`rev >= ? and kind = 'react' and data is not null order by rev`, first).filter(sees)];
      end = last;
    } else list = this.rows('rev > ? order by rev', since).filter(sees);
    for (let i = 0; i === 0 || i < list.length; i += PAGE) {
      const over = i + PAGE >= list.length;
      me.send({ things: list.slice(i, i + PAGE).map(shown), ...(fresh && i === 0 && { fresh: true as const }), ...(over && { rev, ...(end !== undefined && { end }) }) });
    }
  }
  private older(me: Phone, before: number) {
    const sees = this.sees(me.user), { rows, first, end } = this.messages(before, sees, PAGE);
    me.send({ older: [...rows, ...this.rows(`rev >= ? and rev < ? and kind = 'react' and data is not null order by rev`, first, before).filter(sees)].map(shown), end });
  }
  // The last messages before that number, oldest first
  private messages(before: number, sees: (r: Row) => boolean, n: number) {
    const rows = this.rows(`kind = 'msg' and data is not null and rev < ? order by rev desc limit ?`, Math.min(before, Number.MAX_SAFE_INTEGER), n + 1).filter(sees);
    const end = rows.length <= n, some = rows.slice(0, n).reverse();
    return { rows: some, first: some[0]?.rev ?? Number.MAX_SAFE_INTEGER, end };
  }
  // An admin of Zia removes something that was reported (0018). For the family it is as if its author had deleted it.
  remove(id: string, all: () => Phone[]) {
    const r = this.rows('id = ?', id)[0];
    if (!r?.data || !(SAID.includes(r.kind) || r.kind === 'note')) return;
    this.spread([this.write({ id, kind: r.kind, data: null } as Put, r.by, null, r, Date.now())], all());
  }
  // A message someone reports: only one they can read themselves, and not their own
  message(user: string, id: string) {
    const r = this.rows('id = ?', id)[0];
    if (!r?.data || !(SAID.includes(r.kind) || r.kind === 'note') || r.by === user || !this.sees(user)(r)) return null;
    const d = JSON.parse(r.data) as Partial<Note>;
    return { by: r.by, at: r.at, text: [d.text, ...(d.list ?? []).map((x) => `- ${x.t}`)].filter(Boolean).join('\n'), picture: this.blob(id, 'big'), drawing: d.ink ? JSON.stringify(d.ink) : null };
  }

  // --- the pictures of moments: here before the moment itself, so that nobody sees one without it ---

  private picture(id: string, by: string) { return this.sql.exec<{ id: string }>('select id from pictures where id = ? and by = ?', id, by).toArray()[0]; }
  private blob(id: string, size: 'small' | 'big') { const b = this.sql.exec<{ b: ArrayBuffer }>(`select ${size} as b from pictures where id = ?`, id).toArray()[0]?.b; return b ? new Uint8Array(b) : null; }
  keepPicture(user: string, id: string, small: Uint8Array, big: Uint8Array): 'ok' | 'no' | 'slow' | 'full' {
    if (this.picture(id, user)) return 'ok'; // it came before
    if (!this.mayChat(user) || this.rows('id = ?', id).length || this.sql.exec('select 1 from pictures where id = ?', id).toArray().length) return 'no';
    const why = this.limit(user, Date.now(), false);
    if (why) return why;
    const bytes = small.length + big.length;
    const kept = this.sql.exec<{ all: number; day: number }>('select coalesce(sum(bytes), 0) as "all", coalesce(sum(at > ?), 0) as day from pictures', Date.now() - DAY).one();
    if (kept.all + bytes > PICTURES) return 'full';
    if (kept.day >= PICTURES_DAY) return 'slow';
    this.sql.exec('insert into pictures values (?, ?, ?, ?, ?, ?)', id, user, Date.now(), bytes, small.slice().buffer as ArrayBuffer, big.slice().buffer as ArrayBuffer);
    return 'ok';
  }
  pictureFor(user: string, id: string, size: 'small' | 'big') {
    const r = this.rows('id = ?', id)[0];
    return r?.kind === 'moment' && r.data && this.sees(user)(r) ? this.blob(id, size) : null;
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
    const first = this.rows(`kind = 'msg' and data is not null order by rev limit 1`)[0]?.at ?? Infinity;
    const gone = this.sql.exec<{ gone: number | null }>('select min(gone) as gone from things where gone is not null').one().gone ?? Infinity;
    const plans = this.rows(`kind = 'plan' limit 1`).length ? now + 30 * DAY : Infinity; // to look whether some are over for long
    const loose = this.sql.exec(`select 1 from pictures where id not in (select id from things) limit 1`).toArray().length ? now + 2 * DAY : Infinity;
    return Math.min(ping, plans, loose, Math.max(Math.min(first + MESSAGE_KEEP_MS, gone + GONE_MS), now + DAY / 4)); // the old ones not one by one
  }
  tidy(now: number) {
    for (const { id } of this.rows(`kind = 'msg' and at <= ?`, now - MESSAGE_KEEP_MS)) this.sql.exec('delete from things where id >= ? and id < ?', id, `${id};`);
    for (const r of this.rows(`kind = 'plan' and at <= ? and data is not null`, now - PLAN_KEEP_MS)) if (isOver(JSON.parse(r.data!) as Plan, now - PLAN_KEEP_MS)) this.sql.exec('delete from things where id = ?', r.id);
    this.sql.exec('delete from pictures where at <= ? and id not in (select id from things)', now - DAY); // its moment never came
    const old = this.sql.exec<{ rev: number }>('delete from things where gone <= ? returning rev', now - GONE_MS).toArray();
    if (old.length) this.sql.exec('update things_count set floor = max(floor, ?)', Math.max(...old.map((r) => r.rev)));
  }
}

// When the next reminder of a plan is due
function nextBell(p: Plan, now: number) {
  if (p.remind === null) return null;
  for (const t of timesOf([['', p]], now, now + 400 * DAY, p.zone)) { const at = remindAt(p, t, p.zone); if (at !== null && at > now) return at; }
  return null;
}
const shown = (r: Row) => ({ id: r.id, kind: r.kind, by: r.by, at: r.at, rev: r.rev, data: r.data === null ? null : JSON.parse(r.data) }) as Thing;
