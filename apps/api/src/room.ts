// The live places and bus rides of one family, in a Durable Object: only the latest of each person, never a history.
// The rules come from the database (0004_live_location.sql) through `sync`; this room enforces them on every
// message, because a phone can say anything. Nothing here is ever logged.
import { DurableObject } from 'cloudflare:workers';
import { CLOSED, EVENT_KEEP_MS, fix, phoneName, RIDE_DONE_MS, RIDE_MS, RIDE_QUIET_MS, rideSaid, SEND_GAP_MS, sosSaid, STALE_MS, thingsSaid, type Fix, type Live, type Place, type Ride, type Riding, type RoomMessage, type Rules, type Said, type SosAct, type Told, type Want } from '@zia/shared';
import type { Rooms } from './app';
import { photoBucket, type Bucket, type Used } from './bucket';
import { neonDb } from './db';
import { keyring } from './keys';
import { Post } from './post';
import { SosDesk } from './sos';
import { Things, type Bin, type Phone } from './things';

const LIFE_MS = 30 * 60_000; // then connect again, which checks the session and the membership afresh
const MAX_SOCKETS = 5; // per person
const PASSES = 2; // per sign-in: the newest, and the one before in case the phone never heard of the newest
const RIDE_GAP_MS = 250;
const USER = 'x-zia-user', SESSION = 'x-zia-session'; // set by the Worker below, never by a phone

type Row = { id: string; sharing: number; paused_until: number | null; place: string | null; ride: string | null; ride_until: number | null };
type Tag = { user: string; until: number; n: number; session: string; phone?: string; things?: true; awake?: true }; // n: counts up with each connection of this person. session: its sign-in. phone: its name in the lock of the chat. things: it asked for them. awake: only here to hand photos on

export const durableRooms = (ns: DurableObjectNamespace<FamilyRoom>): Rooms => ({
  sync: async (space, rules) => { await ns.get(ns.idFromName(space)).sync(rules); },
  connect: (space, user, session, req) => {
    const headers = new Headers({ upgrade: 'websocket', [USER]: user, [SESSION]: session }); // nothing else: no cookie, no token (of the sign-in only its hash)
    return ns.get(ns.idFromName(space)).fetch(new Request(req.url, { headers }));
  },
  grant: async (space, ...pass) => ns.get(ns.idFromName(space)).grant(...pass),
  report: async (space, pass, said) => ns.get(ns.idFromName(space)).report(pass, said),
  live: async (space) => ns.get(ns.idFromName(space)).live(),
  sos: async (space, user, act) => ns.get(ns.idFromName(space)).act(user, act),
  pastSos: async (space) => ns.get(ns.idFromName(space)).pastSos(),
  message: async (space, user, id, proof) => ns.get(ns.idFromName(space)).message(user, id, proof),
  keepPicture: async (space, user, ...photo) => ns.get(ns.idFromName(space)).keepPicture(user, ...photo),
  give: async (space, user, id, ask, photo) => ns.get(ns.idFromName(space)).give(user, id, ask, photo),
  mayFull: async (space, user, id) => ns.get(ns.idFromName(space)).mayFull(user, id),
  keptFull: async (space, user, id, bytes) => { await ns.get(ns.idFromName(space)).keptFull(user, id, bytes); },
  asked: async (space, by, whom) => { await ns.get(ns.idFromName(space)).asked(by, whom); },
  picture: async (space, user, id, size) => ns.get(ns.idFromName(space)).picture(user, id, size, space),
  clear: async (space) => { await ns.get(ns.idFromName(space)).clear(); },
  end: async (space, session) => { await ns.get(ns.idFromName(space)).end(session); },
});

// A family's own part of the bucket
const binOf = (bucket: Bucket, room: string): Bin => {
  const name = (of: string) => `${room}/${of}`;
  return { name, put: (of, data) => bucket.put(name(of), data), get: (of) => bucket.get(name(of)), drop: (id) => bucket.drop(name(id)) };
};
type Keys = { DATABASE_URL: string; KEYS_SECRET: string; ENVIRONMENT: string; PHOTOS_KEY?: string; EXPO_ACCESS_TOKEN?: string };
export const bucketOf = (env: Keys, key = keyring(neonDb(env.DATABASE_URL), env.KEYS_SECRET, env.ENVIRONMENT === 'development' ? { photos: env.PHOTOS_KEY } : {})) => photoBucket(key('photos'), env.KEYS_SECRET);

export type Stored = Used & { at: number };

export class FamilyRoom extends DurableObject {
  private sql = this.ctx.storage.sql;
  private sos: SosDesk;
  private things: Things;
  private post = new Post();
  private counting?: Promise<void>;
  private rode = new Map<string, number>(); // when each person last sent a ride

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    const token = (env as Keys).EXPO_ACCESS_TOKEN;
    this.sos = new SosDesk(this.sql, token);
    this.things = new Things(this.sql, binOf(bucketOf(env as Keys), ctx.id.toString()), token);
    this.tables();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking up
  }

  private tables() {
    this.sql.exec(`create table if not exists event (one int primary key check (one = 1), ends int not null);
      create table if not exists people (id text primary key, sharing int not null, paused_until int, place text);
      create table if not exists rules (one int primary key check (one = 1), rev int not null);
      create table if not exists passes (pass text primary key, person text not null, session text not null, until int not null);
      create table if not exists rides (id text primary key, ride text not null, ride_until int not null);`);
  }

  // The rules as the database has them. Older than what is known here: ignored.
  async sync({ rev, people, plan, ends }: Rules) {
    const known = this.sql.exec<{ rev: number }>('select rev from rules').toArray()[0]?.rev ?? 0;
    if (rev <= known) return;
    this.sql.exec('insert into rules values (1, ?) on conflict (one) do update set rev = excluded.rev', rev);
    if (ends) this.sql.exec('insert into event values (1, ?) on conflict (one) do update set ends = excluded.ends', ends);
    const here = new Set(people.map((p) => p.id));
    for (const { id } of this.rows()) {
      if (here.has(id)) continue;
      this.sql.exec('delete from people where id = ?', id);
      this.sql.exec('delete from passes where person = ?', id);
      this.sql.exec('delete from rides where id = ?', id);
      for (const ws of this.ctx.getWebSockets(id)) this.shut(ws, CLOSED.out);
    }
    for (const p of people) {
      this.sql.exec('insert into people (id, sharing, paused_until) values (?, ?, ?) on conflict (id) do update set sharing = excluded.sharing, paused_until = excluded.paused_until', p.id, p.sharing ? 1 : 0, p.pausedUntil);
      if (!p.sharing || (p.pausedUntil ?? 0) > Date.now()) {
        if (!this.sos.on(p.id)) this.sql.exec('update people set place = null where id = ?', p.id);
        this.sql.exec('delete from rides where id = ?', p.id);
      }
    }
    this.sos.know(people);
    const left = this.things.know(people, plan);
    if (this.over()) this.close();
    await this.wakeBy(this.wakeEvent());
    this.tell({ all: this.all() });
    if (left) for (const p of this.phones()) this.things.catchUp(p, 0, true);
    this.things.tellDoor(this.phones());
    await this.wakeBy(this.things.due());
  }

  // --- an event (0020_events.sql): after its end nobody is on the map, and later nothing is left ---

  private ends() { return this.sql.exec<{ ends: number }>('select ends from event').toArray()[0]?.ends ?? null; }
  private over() { const e = this.ends(); return e !== null && e <= Date.now(); }
  private wakeEvent() { const e = this.ends(); return e === null ? Infinity : e > Date.now() ? e : e + EVENT_KEEP_MS; }
  private close() { for (const t of ['rides', 'passes']) this.sql.exec(`delete from ${t}`); this.sql.exec('update people set place = null'); }
  async clear() {
    if (!this.over()) return; // never a family
    for (const ws of this.ctx.getWebSockets()) this.shut(ws, CLOSED.out);
    const photos = await this.things.leave();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.tables(); this.sos.tables(); this.things.tables(); // empty, for as long as this object is awake
    this.things.later(photos); // Backblaze did not answer, or there are many: the alarm tries again
    await this.wakeBy(this.things.due());
  }

  override async fetch(req: Request) {
    const user = req.headers.get(USER) ?? '';
    if (!this.rows().some((r) => r.id === user)) return new Response(null, { status: 403 });
    const nth = (ws: WebSocket) => (ws.deserializeAttachment() as Tag).n;
    const open = this.ctx.getWebSockets(user).sort((a, b) => nth(a) - nth(b));
    for (const ws of open.slice(0, Math.max(0, open.length - MAX_SOCKETS + 1))) this.shut(ws, CLOSED.again); // the oldest
    const { 0: phone, 1: ws } = new WebSocketPair();
    this.ctx.acceptWebSocket(ws, [user]);
    ws.serializeAttachment({ user, until: Date.now() + LIFE_MS, n: open.length ? nth(open.at(-1)!) + 1 : 0, session: req.headers.get(SESSION) ?? '' } satisfies Tag);
    ws.send(JSON.stringify({ all: this.all() } satisfies RoomMessage));
    return new Response(null, { status: 101, webSocket: phone });
  }

  // A phone says where it is, or which bus it is on
  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const { user, until } = ws.deserializeAttachment() as Tag;
    const now = Date.now();
    if (now > until) return this.shut(ws, CLOSED.again);
    if (typeof raw !== 'string' || raw.length > (raw.startsWith('{"put"') ? 100_000 : raw.startsWith('{"lock"') ? 190_000 : 500)) return;
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return; }
    const rides = rideSaid.safeParse(json);
    if (rides.success) return this.ride(user, rides.data.ride);
    if (await this.hearThings(ws, user, json)) return;
    const help = sosSaid.safeParse(json);
    if (help.success) return void (await this.act(user, help.data.sos));
    const said = fix.safeParse(json);
    if (said.success) await this.put(user, said.data);
  }

  // --- messages and more (things.ts) ---

  private phone(ws: WebSocket): Phone { const { user, session, phone } = ws.deserializeAttachment() as Tag; return { user, session, phone, send: (m) => { try { ws.send(JSON.stringify(m)); } catch { /* closing */ } } }; }
  private phones(as: 'things' | 'awake' = 'things') { return this.ctx.getWebSockets().filter((ws) => { const t = ws.deserializeAttachment() as Tag; return t[as] && Date.now() <= t.until; }).map((ws) => this.phone(ws)); }
  private async hearThings(ws: WebSocket, user: string, json: unknown) {
    if (!this.rows().some((r) => r.id === user)) return false;
    // an older app never asks, and would not know what to do with them
    if (typeof json === 'object' && json && 'since' in json) ws.serializeAttachment({ ...(ws.deserializeAttachment() as Tag), things: true, ...(phoneName.safeParse('phone' in json && json.phone).success && { phone: (json as unknown as { phone: string }).phone }) } satisfies Tag);
    if (typeof json === 'object' && json && ('have' in json || 'lack' in json)) {
      const said = thingsSaid.safeParse(json);
      if (said.success && ('have' in said.data || 'lack' in said.data)) this.post.says(user, said.data);
      return true;
    }
    const awake = typeof json === 'object' && json && 'awake' in json;
    if (awake) ws.serializeAttachment({ ...(ws.deserializeAttachment() as Tag), awake: true } satisfies Tag);
    else if (!this.things.hear(json, this.phone(ws), () => this.phones())) return false;
    // it may have photos that others wait for
    if (awake || (typeof json === 'object' && json && 'since' in json)) for (const other of this.ctx.getWebSockets()) if (other !== ws && (other.deserializeAttachment() as Tag).things) this.phone(other).send({ back: true });
    if (awake) return true;
    await this.wakeBy(this.things.due());
    return true;
  }
  async keepPicture(user: string, id: string, small: Uint8Array, big: Uint8Array) {
    if (!this.rows().some((r) => r.id === user)) return 'no' as const;
    if (this.over()) return 'no' as const;
    const answer = await this.things.keepPicture(user, id, small, big);
    await this.wakeBy(this.things.due());
    return answer;
  }
  // 'later': it is a photo or a piece of a file of the chat, and no phone that is there now has it
  async picture(user: string, id: string, size: 'small' | Want['size'], space: string) {
    if (!this.rows().some((r) => r.id === user)) return null;
    const chat = size !== 'small' && this.things.chatPhoto(user, id, size);
    if (!chat) return size === 'small' || size === 'big' || size === 'full' ? this.things.pictureFor(user, id, size) : null;
    const phones = [...this.phones(), ...this.phones('awake')].filter((p) => chat.readers.includes(p.user));
    const photo = await this.post.get(id, size, chat.print, [...phones.filter((p) => p.user === chat.by), ...phones.filter((p) => p.user !== chat.by)]);
    if (!photo && user !== chat.by && !phones.some((p) => p.user === chat.by)) this.ctx.waitUntil(this.things.wake(chat.by, space));
    return photo ?? 'later' as const;
  }
  give(user: string, id: string, ask: string, photo: Uint8Array) { return this.rows().some((r) => r.id === user) && this.post.give(user, id, ask, photo); }
  mayFull(user: string, id: string) { return !this.over() && this.rows().some((r) => r.id === user) ? this.things.mayFull(user, id) : 'no' as const; }
  async keptFull(user: string, id: string, bytes: number) {
    this.things.keptFull(user, id, bytes);
    await this.wakeBy(this.things.due());
  }
  asked(by: string, whom: string) { return this.things.asked(by, whom); }
  message(user: string, id: string, proof?: { data: string; k: string }) { return this.rows().some((r) => r.id === user) ? this.things.message(user, id, proof) : null; }

  // --- decided in the admin portal (apps/admin), which reaches this room by itself ---

  async removeThing(id: string) {
    this.things.remove(id, () => this.phones());
    await this.wakeBy(this.things.due());
  }
  // How full the bucket for moments is, which only this Worker has the key for. Asked of a room that is no family's
  // ('storage'), counted at most once a day and meanwhile answered with what is known. Null: not counted yet
  async stored(): Promise<Stored | null> {
    const known = await this.ctx.storage.get<Stored>('stored');
    if (known && Date.now() - known.at < 86_400_000) return known;
    this.counting ??= bucketOf(this.env as Keys).used().then((u) => this.ctx.storage.put('stored', { ...u, at: Date.now() } satisfies Stored))
      .catch((e: Error) => console.error('stored:', e.name, e.message)).finally(() => { this.counting = undefined; });
    this.ctx.waitUntil(this.counting);
    return known ?? null;
  }
  // A closed account: its phones go now, and the passes of its closed phones are worth nothing
  signOut(user: string) {
    this.sql.exec('delete from passes where person = ?', user);
    for (const ws of this.ctx.getWebSockets(user)) this.shut(ws, CLOSED.again); // connecting again asks for the sign-in
  }

  // --- SOS (sos.ts) ---

  // false: it does not count here (another family's SOS, one that is over, or not theirs to end)
  async act(user: string, act: SosAct) {
    if (this.ends() !== null || !this.rows().some((r) => r.id === user)) return false; // an event is full of others
    const person = this.sos.act(user, act);
    if (!person) return false;
    if (act.do === 'start' && act.place && this.sos.on(user)) await this.put(user, act.place);
    this.afterSos(person);
    await this.wakeBy(this.sos.next());
    this.tell({ one: this.shown(this.rows().find((r) => r.id === person)!) });
    return true;
  }
  pastSos() { return this.sos.past(); }

  // Sharing goes back to how it was
  private afterSos(person: string) {
    if (!this.sos.on(person)) this.sql.exec('update people set place = null where id = ? and (sharing = 0 or paused_until > ?)', person, Date.now());
  }

  // --- sharing passes: places and rides from phones where Zia is closed ---

  grant(user: string, session: string, pass: string, until: number) {
    if (this.over() || !this.rows().some((r) => r.id === user && (r.sharing || this.sos.on(user)))) return false;
    this.sql.exec('delete from passes where until < ?', Date.now());
    this.sql.exec('insert into passes values (?, ?, ?, ?)', pass, user, session, until);
    this.sql.exec('delete from passes where session = ?1 and pass not in (select pass from passes where session = ?1 order by until desc, rowid desc limit ?2)', session, PASSES);
    return true;
  }
  live(): Live[] { return this.all(); }
  // A sign-in that is over: its phone goes, and may not read what comes next
  end(session: string) {
    this.sql.exec('delete from passes where session = ?', session);
    for (const ws of this.ctx.getWebSockets()) if ((ws.deserializeAttachment() as Tag).session === session) this.shut(ws, CLOSED.again);
    this.things.door.end(session);
    this.things.tellDoor(this.phones());
  }

  // null: this pass is not, or no longer, good for anything
  async report(pass: string, said: Said): Promise<Told | null> {
    const user = this.sql.exec<{ person: string }>('select person from passes where pass = ? and until > ?', pass, Date.now()).toArray()[0]?.person;
    if (!user) return null;
    await ('ride' in said ? this.ride(user, said.ride) : this.put(user, said));
    const until = this.rows().find((r) => r.id === user)?.paused_until ?? 0;
    return { pausedUntil: until > Date.now() ? until : null, ...(this.sos.on(user) && { sos: true as const }) };
  }

  // An SOS shares the place whatever else was chosen
  private async put(user: string, said: Fix) {
    const now = Date.now();
    const row = this.rows().find((r) => r.id === user);
    if (!row || this.over() || (!this.sos.on(user) && (!row.sharing || (row.paused_until ?? 0) > now))) return;
    if (row.place && now - (JSON.parse(row.place) as Place).at < SEND_GAP_MS) return;
    const place: Place = { ...said, at: now };
    this.sql.exec('update people set place = ? where id = ?', JSON.stringify(place), user);
    await this.wakeBy(now + STALE_MS);
    this.tell({ one: this.shown({ ...row, place: JSON.stringify(place) }) });
  }

  // The same rules as for places: only while sharing, and gone with a pause
  private async ride(user: string, said: Ride | null) {
    const now = Date.now();
    const row = this.rows().find((r) => r.id === user);
    if (!row) return;
    if (!said) {
      if (!row.ride) return;
      this.sql.exec('delete from rides where id = ?', user);
      return this.tell({ one: this.shown({ ...row, ride: null }) });
    }
    if (!row.sharing || this.over() || (row.paused_until ?? 0) > now || now - (this.rode.get(user) ?? 0) < RIDE_GAP_MS) return;
    if (said.on > now + 60_000 || said.on < now - RIDE_MS) return;
    this.rode.set(user, now);
    const until = said.done ? now + RIDE_DONE_MS : Math.min(said.on + RIDE_MS, Math.max(now + RIDE_QUIET_MS, (said.offAt ?? 0) + RIDE_DONE_MS));
    const ride = JSON.stringify({ ...said, at: now } satisfies Riding);
    this.sql.exec('insert into rides values (?, ?, ?) on conflict (id) do update set ride = excluded.ride, ride_until = excluded.ride_until', user, ride, until);
    await this.wakeBy(until);
    this.tell({ one: this.shown({ ...row, ride, ride_until: until }) });
  }

  private async wakeBy(time: number) {
    if (!Number.isFinite(time)) return;
    const set = await this.ctx.storage.getAlarm();
    if (!set || set > time) await this.ctx.storage.setAlarm(time);
  }

  override webSocketClose(ws: WebSocket) { this.shut(ws, 1000); }
  override webSocketError() { /* the phone connects again */ }

  // Alarms go out. Places older than a day and rides that are over are deleted, whether or not anyone looks
  override async alarm() {
    if (this.over()) { if (this.wakeEvent() <= Date.now()) return this.clear(); this.close(); }
    await Promise.all([this.sos.ring(), this.things.ring()]);
    const now = Date.now();
    this.things.tidy(now);
    this.things.tellDoor(this.phones());
    await this.things.sweep();
    for (const person of this.sos.tidy(now)) this.afterSos(person);
    let next = Math.min(this.sos.next(), this.things.due(), this.wakeEvent());
    this.sql.exec('delete from rides where ride_until <= ?', now);
    for (const { id, place, ride_until } of this.rows()) {
      if (ride_until) next = Math.min(next, ride_until);
      if (!place) continue;
      const gone = (JSON.parse(place) as Place).at + STALE_MS;
      if (gone <= now) this.sql.exec('update people set place = null where id = ?', id);
      else next = Math.min(next, gone);
    }
    if (next < Infinity) await this.ctx.storage.setAlarm(next);
    this.tell({ all: this.all() });
  }

  private rows() { return this.sql.exec<Row>('select id, sharing, paused_until, place, ride, ride_until from people left join rides using (id)').toArray(); }
  private all() { return this.rows().map((r) => this.shown(r)); }

  private tell(m: RoomMessage) {
    const text = JSON.stringify(m);
    for (const ws of this.ctx.getWebSockets()) {
      if (Date.now() > (ws.deserializeAttachment() as Tag).until) this.shut(ws, CLOSED.again);
      else try { ws.send(text); } catch { /* closing */ }
    }
  }
  private shut(ws: WebSocket, code: number) { try { ws.close(code); } catch { /* closed already */ } }

  // What the family may see of a person. A paused or old place or ride is never sent, even if it were still stored.
  private shown(r: Row): Live {
    const now = Date.now();
    const pausedUntil = (r.paused_until ?? 0) > now ? r.paused_until : null;
    const place = r.place && !this.over() && ((r.sharing && !pausedUntil) || this.sos.on(r.id)) ? (JSON.parse(r.place) as Place) : null;
    const ride = r.ride && !this.over() && r.sharing && !pausedUntil && r.ride_until! > now ? (JSON.parse(r.ride) as Riding) : null;
    const sos = this.sos.of(r.id, now);
    return { id: r.id, sharing: !!r.sharing, pausedUntil, place: place && now - place.at < STALE_MS ? place : null, ...(ride && { ride }), ...(sos && { sos }) };
  }
}
