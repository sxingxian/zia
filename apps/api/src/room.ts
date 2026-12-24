// The live places of one family, in a Durable Object: only the latest place of each person, never a history.
// The rules come from the database (0004_live_location.sql) through `sync`; this room enforces them on every
// message, because a phone can say anything. Nothing here is ever logged.
import { DurableObject } from 'cloudflare:workers';
import { CLOSED, fix, SEND_GAP_MS, STALE_MS, type Live, type Place, type RoomMessage, type Rules } from '@zia/shared';
import type { Rooms } from './app';

const LIFE_MS = 30 * 60_000; // then connect again, which checks the session and the membership afresh
const MAX_SOCKETS = 5; // per person
const USER = 'x-zia-user'; // set by the Worker below, never by a phone

type Row = { id: string; sharing: number; paused_until: number | null; place: string | null };
type Tag = { user: string; until: number; n: number }; // n: counts up with each connection of this person

export const durableRooms = (ns: DurableObjectNamespace<FamilyRoom>): Rooms => ({
  sync: async (space, rules) => { await ns.get(ns.idFromName(space)).sync(rules); },
  connect: (space, user, req) => {
    const headers = new Headers({ upgrade: 'websocket', [USER]: user }); // nothing else: no cookie, no token
    return ns.get(ns.idFromName(space)).fetch(new Request(req.url, { headers }));
  },
});

export class FamilyRoom extends DurableObject {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.tables();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking up
  }

  private tables() {
    this.sql.exec(`create table if not exists people (id text primary key, sharing int not null, paused_until int, place text);
      create table if not exists rules (one int primary key check (one = 1), rev int not null);`);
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
      for (const ws of this.ctx.getWebSockets(id)) this.shut(ws, CLOSED.out);
    }
    for (const p of people) {
      this.sql.exec('insert into people (id, sharing, paused_until) values (?, ?, ?) on conflict (id) do update set sharing = excluded.sharing, paused_until = excluded.paused_until', p.id, p.sharing ? 1 : 0, p.pausedUntil);
      if (!p.sharing || (p.pausedUntil ?? 0) > Date.now()) this.sql.exec('update people set place = null where id = ?', p.id);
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

  // A phone says where it is
  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const { user, until } = ws.deserializeAttachment() as Tag;
    const now = Date.now();
    if (now > until) return this.shut(ws, CLOSED.again);
    if (typeof raw !== 'string' || raw.length > 500) return;
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return; }
    const said = fix.safeParse(json);
    const row = this.rows().find((r) => r.id === user);
    if (!said.success || !row?.sharing || (row.paused_until ?? 0) > now) return;
    if (row.place && now - (JSON.parse(row.place) as Place).at < SEND_GAP_MS) return;
    const place: Place = { ...said.data, at: now };
    this.sql.exec('update people set place = ? where id = ?', JSON.stringify(place), user);
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(now + STALE_MS);
    this.tell({ one: live({ ...row, place: JSON.stringify(place) }) });
  }

  override webSocketClose(ws: WebSocket) { this.shut(ws, 1000); }
  override webSocketError() { /* the phone connects again */ }

  // Places older than a day are deleted, whether or not anyone looks
  override async alarm() {
    const now = Date.now();
    let next = Infinity;
    for (const { id, place } of this.rows()) {
      if (!place) continue;
      const gone = (JSON.parse(place) as Place).at + STALE_MS;
      if (gone <= now) this.sql.exec('update people set place = null where id = ?', id);
      else next = Math.min(next, gone);
    }
    if (next < Infinity) await this.ctx.storage.setAlarm(next);
    this.tell({ all: this.all() });
  }

  private rows() { return this.sql.exec<Row>('select id, sharing, paused_until, place from people').toArray(); }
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

// What the family may see of a person. A paused or old place is never sent, even if it were still stored.
function live(r: Row): Live {
  const now = Date.now();
  const pausedUntil = (r.paused_until ?? 0) > now ? r.paused_until : null;
  const place = r.place && r.sharing && !pausedUntil ? (JSON.parse(r.place) as Place) : null;
  return { id: r.id, sharing: !!r.sharing, pausedUntil, place: place && now - place.at < STALE_MS ? place : null };
}
