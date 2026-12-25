// The live places and bus rides of one family, in a Durable Object: only the latest of each person, never a history.
// The rules come from the database (0004_live_location.sql) through `sync`; this room enforces them on every
// message, because a phone can say anything. Nothing here is ever logged.
import { DurableObject } from 'cloudflare:workers';
import { CLOSED, fix, RIDE_DONE_MS, RIDE_MS, RIDE_QUIET_MS, rideSaid, SEND_GAP_MS, STALE_MS, type Fix, type Live, type Place, type Ride, type Riding, type RoomMessage, type Rules, type Said, type Told } from '@zia/shared';
import type { Rooms } from './app';

const LIFE_MS = 30 * 60_000; // then connect again, which checks the session and the membership afresh
const MAX_SOCKETS = 5; // per person
const PASSES = 2; // per sign-in: the newest, and the one before in case the phone never heard of the newest
const RIDE_GAP_MS = 250;
const USER = 'x-zia-user'; // set by the Worker below, never by a phone

type Row = { id: string; sharing: number; paused_until: number | null; place: string | null; ride: string | null; ride_until: number | null };
type Tag = { user: string; until: number; n: number }; // n: counts up with each connection of this person

export const durableRooms = (ns: DurableObjectNamespace<FamilyRoom>): Rooms => ({
  sync: async (space, rules) => { await ns.get(ns.idFromName(space)).sync(rules); },
  connect: (space, user, req) => {
    const headers = new Headers({ upgrade: 'websocket', [USER]: user }); // nothing else: no cookie, no token
    return ns.get(ns.idFromName(space)).fetch(new Request(req.url, { headers }));
  },
  grant: async (space, ...pass) => ns.get(ns.idFromName(space)).grant(...pass),
  report: async (space, pass, said) => ns.get(ns.idFromName(space)).report(pass, said),
  live: async (space) => ns.get(ns.idFromName(space)).live(),
  end: async (space, session) => { await ns.get(ns.idFromName(space)).end(session); },
});

export class FamilyRoom extends DurableObject {
  private sql = this.ctx.storage.sql;
  private rode = new Map<string, number>(); // when each person last sent a ride

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.tables();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking up
  }

  private tables() {
    this.sql.exec(`create table if not exists people (id text primary key, sharing int not null, paused_until int, place text);
      create table if not exists rules (one int primary key check (one = 1), rev int not null);
      create table if not exists passes (pass text primary key, person text not null, session text not null, until int not null);
      create table if not exists rides (id text primary key, ride text not null, ride_until int not null);`);
  }

  // The rules as the database has them. Older than what is known here: ignored.
  sync({ rev, people }: Rules) {
    const known = this.sql.exec<{ rev: number }>('select rev from rules').toArray()[0]?.rev ?? 0;
    if (rev <= known) return;
    this.sql.exec('insert into rules values (1, ?) on conflict (one) do update set rev = excluded.rev', rev);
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
        this.sql.exec('update people set place = null where id = ?', p.id);
        this.sql.exec('delete from rides where id = ?', p.id);
      }
    }
    this.tell({ all: this.all() });
  }

  override async fetch(req: Request) {
    const user = req.headers.get(USER) ?? '';
    if (!this.rows().some((r) => r.id === user)) return new Response(null, { status: 403 });
    const nth = (ws: WebSocket) => (ws.deserializeAttachment() as Tag).n;
    const open = this.ctx.getWebSockets(user).sort((a, b) => nth(a) - nth(b));
    for (const ws of open.slice(0, Math.max(0, open.length - MAX_SOCKETS + 1))) this.shut(ws, CLOSED.again); // the oldest
    const { 0: phone, 1: ws } = new WebSocketPair();
    this.ctx.acceptWebSocket(ws, [user]);
    ws.serializeAttachment({ user, until: Date.now() + LIFE_MS, n: open.length ? nth(open.at(-1)!) + 1 : 0 } satisfies Tag);
    ws.send(JSON.stringify({ all: this.all() } satisfies RoomMessage));
    return new Response(null, { status: 101, webSocket: phone });
  }

  // A phone says where it is, or which bus it is on
  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const { user, until } = ws.deserializeAttachment() as Tag;
    const now = Date.now();
    if (now > until) return this.shut(ws, CLOSED.again);
    if (typeof raw !== 'string' || raw.length > 500) return;
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return; }
    const rides = rideSaid.safeParse(json);
    if (rides.success) return this.ride(user, rides.data.ride);
    const said = fix.safeParse(json);
    if (said.success) await this.put(user, said.data);
  }

  // --- sharing passes: places and rides from phones where Zia is closed ---

  grant(user: string, session: string, pass: string, until: number) {
    if (!this.rows().some((r) => r.id === user && r.sharing)) return false;
    this.sql.exec('delete from passes where until < ?', Date.now());
    this.sql.exec('insert into passes values (?, ?, ?, ?)', pass, user, session, until);
    this.sql.exec('delete from passes where session = ?1 and pass not in (select pass from passes where session = ?1 order by until desc, rowid desc limit ?2)', session, PASSES);
    return true;
  }
  live(): Live[] { return this.all(); }
  end(session: string) { this.sql.exec('delete from passes where session = ?', session); }

  // null: this pass is not, or no longer, good for anything
  async report(pass: string, said: Said): Promise<Told | null> {
    const user = this.sql.exec<{ person: string }>('select person from passes where pass = ? and until > ?', pass, Date.now()).toArray()[0]?.person;
    if (!user) return null;
    await ('ride' in said ? this.ride(user, said.ride) : this.put(user, said));
    const until = this.rows().find((r) => r.id === user)?.paused_until ?? 0;
    return { pausedUntil: until > Date.now() ? until : null };
  }

  private async put(user: string, said: Fix) {
    const now = Date.now();
    const row = this.rows().find((r) => r.id === user);
    if (!row?.sharing || (row.paused_until ?? 0) > now) return;
    if (row.place && now - (JSON.parse(row.place) as Place).at < SEND_GAP_MS) return;
    const place: Place = { ...said, at: now };
    this.sql.exec('update people set place = ? where id = ?', JSON.stringify(place), user);
    await this.wakeBy(now + STALE_MS);
    this.tell({ one: live({ ...row, place: JSON.stringify(place) }) });
  }

  // The same rules as for places: only while sharing, and gone with a pause
  private async ride(user: string, said: Ride | null) {
    const now = Date.now();
    const row = this.rows().find((r) => r.id === user);
    if (!row) return;
    if (!said) {
      if (!row.ride) return;
      this.sql.exec('delete from rides where id = ?', user);
      return this.tell({ one: live({ ...row, ride: null }) });
    }
    if (!row.sharing || (row.paused_until ?? 0) > now || now - (this.rode.get(user) ?? 0) < RIDE_GAP_MS) return;
    if (said.on > now + 60_000 || said.on < now - RIDE_MS) return;
    this.rode.set(user, now);
    const until = said.done ? now + RIDE_DONE_MS : Math.min(said.on + RIDE_MS, Math.max(now + RIDE_QUIET_MS, (said.offAt ?? 0) + RIDE_DONE_MS));
    const ride = JSON.stringify({ ...said, at: now } satisfies Riding);
    this.sql.exec('insert into rides values (?, ?, ?) on conflict (id) do update set ride = excluded.ride, ride_until = excluded.ride_until', user, ride, until);
    await this.wakeBy(until);
    this.tell({ one: live({ ...row, ride, ride_until: until }) });
  }

  private async wakeBy(time: number) {
    const set = await this.ctx.storage.getAlarm();
    if (!set || set > time) await this.ctx.storage.setAlarm(time);
  }

  override webSocketClose(ws: WebSocket) { this.shut(ws, 1000); }
  override webSocketError() { /* the phone connects again */ }

  // Places older than a day and rides that are over are deleted, whether or not anyone looks
  override async alarm() {
    const now = Date.now();
    let next = Infinity;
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
  private all() { return this.rows().map(live); }

  private tell(m: RoomMessage) {
    const text = JSON.stringify(m);
    for (const ws of this.ctx.getWebSockets()) {
      if (Date.now() > (ws.deserializeAttachment() as Tag).until) this.shut(ws, CLOSED.again);
      else try { ws.send(text); } catch { /* closing */ }
    }
  }
  private shut(ws: WebSocket, code: number) { try { ws.close(code); } catch { /* closed already */ } }
}

// What the family may see of a person. A paused or old place or ride is never sent, even if it were still stored.
function live(r: Row): Live {
  const now = Date.now();
  const pausedUntil = (r.paused_until ?? 0) > now ? r.paused_until : null;
  const place = r.place && r.sharing && !pausedUntil ? (JSON.parse(r.place) as Place) : null;
  const ride = r.ride && r.sharing && !pausedUntil && r.ride_until! > now ? (JSON.parse(r.ride) as Riding) : null;
  return { id: r.id, sharing: !!r.sharing, pausedUntil, place: place && now - place.at < STALE_MS ? place : null, ...(ride && { ride }) };
}
