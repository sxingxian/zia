// A trip shared by a link: one Durable Object for each, named by the hash of the link, so neither the database nor
// Cloudflare's list of objects can open one. It holds only the latest place, never a trail, and deletes itself.
// Anyone who has the link can look, so nothing is in here that the page does not show. Nothing is ever logged.
import { DurableObject } from 'cloudflare:workers';
import { TRIP_AFTER, TRIP_GAP_MS, TRIP_LEAST, TRIP_LONGEST, TRIP_WATCHERS, type TripMessage, type TripSaid, type TripTold, type TripView } from '@zia/shared';

export type NewTrip = Pick<TripView, 'name' | 'avatar' | 'home' | 'eta'> & { user: string };
export type Trips = {
  start(hash: string, trip: NewTrip): Promise<number>; // until when
  say(hash: string, said: TripSaid): Promise<TripTold | null>; // null: it is over
  end(hash: string): Promise<void>;
  look(hash: string): Promise<TripView | null>;
  owner(hash: string): Promise<string | null>;
  watch(hash: string, req: Request): Promise<Response>;
};
type Kept = { user: string; began: number; view: TripView };

export const durableTrips = (ns: DurableObjectNamespace<SharedTrip>): Trips => {
  const at = (hash: string) => ns.get(ns.idFromName(hash));
  return {
    start: async (hash, trip) => at(hash).start(trip),
    say: async (hash, said) => at(hash).say(said),
    end: async (hash) => { await at(hash).end(); },
    look: async (hash) => at(hash).look(),
    owner: async (hash) => at(hash).owner(),
    watch: (hash, req) => at(hash).fetch(new Request(req.url, { headers: { upgrade: 'websocket' } })), // nothing else of the visitor
  };
};

// Long enough for being late, never longer than a working day
const last = (now: number, eta: number | null) => now + Math.min(TRIP_LONGEST, Math.max(TRIP_LEAST, eta ? (eta - now) * 2 : 0));

export class SharedTrip extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking up
  }

  private async kept() {
    const k = await this.ctx.storage.get<Kept>('trip');
    return k && k.view.until > Date.now() ? k : null;
  }
  private async keep(k: Kept) {
    await this.ctx.storage.put('trip', k);
    if ((await this.ctx.storage.getAlarm()) !== k.view.until) await this.ctx.storage.setAlarm(k.view.until);
  }

  async start({ user, ...t }: NewTrip) {
    const now = Date.now(), until = last(now, t.eta);
    await this.keep({ user, began: now, view: { ...t, state: 'going', cc: '', place: null, line: '', first: t.eta, until } });
    return until;
  }

  async say(said: TripSaid): Promise<TripTold | null> {
    const k = await this.kept();
    if (!k) return null;
    const now = Date.now(), v = k.view;
    const news = said.state !== v.state;
    if (v.state !== 'there' && (news || now - (v.place?.at ?? 0) >= TRIP_GAP_MS)) { // arrived is arrived
      const there = said.state === 'there';
      k.view = {
        ...v, state: said.state, cc: said.cc, line: said.state === 'going' ? said.line : '', eta: said.state === 'going' ? said.eta : null, first: v.first ?? said.eta,
        place: said.place ? { lon: said.place.lon, lat: said.place.lat, at: now } : v.place, // close to home the last place before it stays
        until: there ? now + TRIP_AFTER : Math.min(k.began + TRIP_LONGEST, Math.max(v.until, said.eta ? said.eta + TRIP_LEAST / 2 : 0)),
      };
      await this.keep(k);
      this.tell({ trip: k.view });
    }
    return { watching: this.ctx.getWebSockets().length, until: k.view.until };
  }

  async look() { return (await this.kept())?.view ?? null; }
  async owner() { return (await this.kept())?.user ?? null; }

  async end() {
    this.tell({ over: true });
    for (const ws of this.ctx.getWebSockets()) try { ws.close(1000); } catch { /* closed already */ }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
  override async alarm() { if (!(await this.kept())) await this.end(); }

  override async fetch() {
    const k = await this.kept();
    if (!k) return new Response(null, { status: 404 });
    if (this.ctx.getWebSockets().length >= TRIP_WATCHERS) return new Response(null, { status: 429 });
    const { 0: page, 1: ws } = new WebSocketPair();
    this.ctx.acceptWebSocket(ws);
    ws.send(JSON.stringify({ trip: k.view } satisfies TripMessage));
    return new Response(null, { status: 101, webSocket: page, headers: { 'sec-websocket-protocol': 'zia' } });
  }
  override webSocketMessage() { /* whoever looks has nothing to say */ }
  override webSocketClose(ws: WebSocket) { try { ws.close(1000); } catch { /* closed already */ } }
  override webSocketError() { /* the page connects again */ }

  private tell(m: TripMessage) {
    const text = JSON.stringify(m);
    for (const ws of this.ctx.getWebSockets()) try { ws.send(text); } catch { /* closing */ }
  }
}
