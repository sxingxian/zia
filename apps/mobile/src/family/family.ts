// The family on this phone: who is in which space, the rules, and everyone's latest place. Everything it touches
// (network, position, clock) comes in through Deps, so it is tested without a phone (test/family.test.ts).
//
// Places are only shared while Zia is open: `start` when the app comes to the front, `stop` when it leaves.
import { CLOSED, type Fix, type Live, type Look, type LonLat, type Member, type Place, type Ride, type Riding, type RoomMessage, type Rule, type Sos, type Space } from '@zia/shared';
import { inOrder, isOver } from '../events/events.ts';

export type Here = LonLat & { acc: number; speed: number | null };
export type Socket = { send(text: string): void; close(): void };
export type Deps = {
  api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T>;
  socket(path: string, on: { open(): void; message(text: string): void; close(code: number): void }): Promise<Socket>;
  allowed(ask: boolean): Promise<boolean>; // may this app read the position
  watch(on: (h: Here) => void): Promise<() => void>;
  battery(): Promise<number | null>; // percent
  now(): number;
  later(ms: number, f: () => void): () => void; // returns how to cancel
  load?(): Promise<Known | null>; // the families as last heard of, for a start without internet
  save?(k: Known | null): Promise<void>;
};
export type Known = { me: string; spaces: Space[]; people: Record<string, Member[]> };
// Others that use the same live line (things/store.ts)
export type Rider = { opened(space: string): void; heard(space: string, m: object): boolean };
export type Person = Member & { place: Place | null; ride?: Riding; sos?: Sos };
export type Snapshot = {
  me: string | null; ready: boolean; error: boolean;
  spaces: Space[]; people: Record<string, Person[]>;
  here: Here | null; // where this phone is; only on this phone until it is sent
  allowed: boolean | null; // null: not looked yet
  open: Record<string, boolean>; // which families this phone is in touch with right now
};

const GAP = 10_000; // between two places sent
const STILL = 60_000; // sent this often without moving
const PING = 45_000;
const metres = (a: LonLat, b: LonLat) => {
  const k = 111_320;
  return Math.hypot((a.lon - b.lon) * k * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * k);
};

type Line = { socket?: Socket; open: boolean; tries: number; heard: number; cancel?: () => void };

export class Family {
  private s: Snapshot = { me: null, ready: false, error: false, spaces: [], people: {}, here: null, allowed: null, open: {} };
  private lines = new Map<string, Line>();
  private live: Record<string, Record<string, Live>> = {};
  private listeners = new Set<() => void>();
  private run = 0; // counts starts and stops; whatever began in an earlier run is ignored
  private going = false;
  private unwatch?: () => void;
  private watching = false;
  private wake?: () => void;
  private last?: Here & { at: number }; // the last place sent
  private riding: Ride | null = null; // the bus this person is on

  rider?: Rider;

  constructor(private d: Deps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private set(p: Partial<Snapshot>) { this.s = { ...this.s, ...p }; for (const f of this.listeners) f(); }

  // --- coming and going ---

  async start(me: string) {
    if (this.going && this.s.me === me) return;
    this.stop();
    if (this.s.me !== me) { this.live = {}; this.last = undefined; this.set({ me, ready: false, spaces: [], people: {}, here: null, open: {} }); }
    this.going = true;
    if (!this.s.ready) {
      const run = this.run, known = await this.d.load?.().catch(() => null);
      if (run !== this.run) return;
      if (known?.me === me) this.set({ spaces: known.spaces, people: Object.fromEntries(Object.entries(known.people).map(([id, list]) => [id, list.map((m) => this.merge(id, { ...m, place: null }))])), ready: true });
    }
    await this.refresh();
  }

  // The internet is back: do not wait for the next try
  nudge() {
    if (!this.going) return;
    if (this.s.error) return void this.refresh();
    for (const [space, l] of this.lines) if (!l.open && l.cancel) { l.cancel(); void this.connect(space, 0); }
  }

  // Signed out, or the app went to the back
  stop(forget = false) {
    if (forget) this.riding = null;
    this.run++;
    this.going = false;
    this.unwatch?.();
    this.unwatch = undefined;
    this.watching = false;
    this.wake?.();
    for (const l of this.lines.values()) { l.cancel?.(); l.socket?.close(); }
    this.lines.clear();
    if (forget) { this.live = {}; this.last = undefined; this.set({ me: null, ready: false, error: false, spaces: [], people: {}, here: null, open: {} }); } else if (Object.keys(this.s.open).length) this.set({ open: {} });
  }

  // Spaces and members, afresh
  async refresh() {
    const run = this.run;
    try {
      const spaces = inOrder(await this.d.api<Space[]>('/spaces'), this.d.now());
      const people = Object.fromEntries(await Promise.all(spaces.map(async (s) => [s.id, await this.members(s.id)] as const)));
      if (run !== this.run) return;
      this.set({ spaces, people, ready: true, error: false });
      void this.d.save?.({ me: this.s.me!, spaces, people: Object.fromEntries(Object.entries(people).map(([id, list]) => [id, list.map(({ place, ride, sos, ...m }) => m)])) }).catch(() => undefined); // never a place
    } catch {
      if (run !== this.run) return;
      this.set({ error: true });
      this.retry(run);
      return;
    }
    for (const [id, l] of this.lines) if (!this.s.spaces.some((s) => s.id === id)) { l.cancel?.(); l.socket?.close(); this.lines.delete(id); }
    for (const s of this.s.spaces) if (!this.lines.has(s.id)) void this.connect(s.id, 0);
    await this.look();
  }
  private retry(run: number) { this.d.later(15_000, () => { if (run === this.run && this.going) void this.refresh(); }); }

  private async members(space: string): Promise<Person[]> {
    const list = await this.d.api<Member[]>(`/spaces/${space}/members`);
    return list.map((m) => this.merge(space, { ...m, place: null }));
  }
  // The room knows the rules a moment before the list does
  private merge(space: string, m: Person): Person {
    const l = this.live[space]?.[m.id];
    return l ? { ...m, sharing: l.sharing, pausedUntil: l.pausedUntil, place: l.place, ride: l.ride, sos: l.sos } : m;
  }

  // --- the live line ---

  private async connect(space: string, tries: number) {
    const run = this.run;
    const line: Line = { open: false, tries, heard: this.d.now() };
    this.lines.set(space, line);
    const mine = () => run === this.run && this.lines.get(space) === line;
    const again = (code: number) => {
      if (!mine()) return;
      line.cancel?.();
      line.open = false;
      this.touch(space, false);
      if (code === CLOSED.out) { this.lines.delete(space); void this.refresh(); return; }
      const wait = code === CLOSED.again ? 500 : Math.min(60_000, 1_000 * 2 ** line.tries);
      line.cancel = this.d.later(wait, () => { if (mine()) void this.connect(space, Math.min(line.tries + 1, 6)); });
    };
    const ping = () => {
      line.cancel = this.d.later(PING, () => {
        if (!mine()) return;
        if (this.d.now() - line.heard > PING * 1.9) { line.socket?.close(); return again(0); } // the line is dead, nobody told us
        line.socket?.send('ping');
        ping();
      });
    };
    try {
      const socket = await this.d.socket(`/spaces/${space}/live`, {
        open: () => { if (!mine()) return; line.open = true; line.tries = 0; line.heard = this.d.now(); ping(); this.touch(space, true); void this.send(true); this.tell(space); },
        message: (text) => { if (mine()) { line.heard = this.d.now(); this.hear(space, text); } },
        close: again,
      });
      if (!mine()) return socket.close();
      line.socket = socket;
      if (line.open) { this.tell(space); this.rider?.opened(space); } // it may open before it is handed over
    } catch { again(0); }
  }

  private touch(space: string, open: boolean) {
    if (!!this.s.open[space] !== open) this.set({ open: { ...this.s.open, [space]: open } });
    if (open) this.rider?.opened(space);
  }
  // Said to one family. False: there is no line now
  sayTo(space: string, text: string) { const l = this.lines.get(space); if (!l?.open || !l.socket) return false; l.socket.send(text); return true; }

  private hear(space: string, text: string) {
    if (text === 'pong') return;
    const m = JSON.parse(text) as RoomMessage;
    if (!('all' in m) && !('one' in m)) return void this.rider?.heard(space, m);
    const was = !!this.helping(space);
    this.live[space] = 'all' in m ? Object.fromEntries(m.all.map((p) => [p.id, p])) : { ...this.live[space], [m.one.id]: m.one };
    const known = this.s.people[space] ?? [];
    const heard = Object.keys(this.live[space]!);
    if (heard.length !== known.length || heard.some((id) => !known.some((p) => p.id === id))) {
      const run = this.run;
      void this.members(space).then((list) => { if (run === this.run) this.set({ people: { ...this.s.people, [space]: list } }); }, () => undefined);
    }
    this.set({ people: { ...this.s.people, [space]: known.map((p) => this.merge(space, p)) } });
    void this.look(); // a pause may have begun or ended
    if (!was && this.helping(space)) void this.send(true); // from now on the room takes places, whatever the rules say
  }

  // --- this phone's place ---

  private mine(space: string) { return this.s.people[space]?.find((p) => p.id === this.s.me); }
  // Which bus this phone is on; null: none any more. Goes where the place goes.
  ride(r: Ride | null) {
    this.riding = r;
    for (const s of this.s.spaces) this.tell(s.id, true);
  }
  private tell(space: string, over = false) {
    if (this.riding?.done && this.d.now() - this.riding.offAt! > 5 * 60_000) this.riding = null; // told by now, or too late
    const l = this.lines.get(space);
    if (!l?.open || !(this.riding ? this.sharingIn().some((s) => s.id === space) : over)) return;
    l.socket?.send(JSON.stringify({ ride: this.riding }));
  }
  // This person's own SOS is on: the family sees where they are, also during a pause (agreed rule)
  private helping(space: string) { const s = this.mine(space)?.sos; return s && s.ended === null && !s.practice; }
  private needs = new Set<string>();
  // Know where this phone is, even before anyone may see it: for the SOS itself, for a text message without internet, and for a link to a trip
  need(on: boolean, why = 'sos') { if (on !== this.needs.has(why)) { if (on) this.needs.add(why); else this.needs.delete(why); void this.look(); } }
  // Said over every line that is open
  say(text: string) { for (const l of this.lines.values()) if (l.open) l.socket?.send(text); }
  private sharingIn() {
    return this.s.spaces.filter((s) => { if (isOver(s, this.d.now())) return false; const m = this.mine(s.id); return this.helping(s.id) || (m?.sharing && (m.pausedUntil ?? 0) <= this.d.now()); });
  }

  // Follow the position only while someone may see it
  private async look() {
    this.wake?.();
    this.wake = undefined;
    const ends = this.s.spaces.flatMap((s) => [this.mine(s.id)?.pausedUntil ?? 0, s.ends ?? 0]).filter((t) => t > this.d.now());
    if (ends.length) this.wake = this.d.later(Math.min(...ends) - this.d.now() + 500, () => void this.look());
    const want = this.going && (this.needs.size > 0 || this.sharingIn().length > 0);
    if (!want) { this.unwatch?.(); this.unwatch = undefined; this.watching = false; return; }
    if (this.watching) return;
    this.watching = true;
    const run = this.run;
    const allowed = await this.d.allowed(false).catch(() => false);
    if (run !== this.run) return;
    this.set({ allowed });
    if (!allowed) { this.watching = false; return; }
    const off = await this.d.watch((here) => { if (run === this.run && this.watching) { this.set({ here }); void this.send(); } }).catch(() => undefined);
    if (run !== this.run || !this.watching) return off?.();
    this.unwatch = off;
    if (!off) this.watching = false;
  }

  private sending = false;
  private async send(fresh = false) {
    const here = this.s.here;
    const now = this.d.now();
    if (!here || this.sending) return;
    const went = this.last ? metres(this.last, here) : Infinity;
    const since = this.last ? now - this.last.at : Infinity;
    // small jumps are the satellites, not the person
    if (!fresh && (since < GAP || (went < Math.max(15, here.acc / 2) && since < STILL))) return;
    this.sending = true;
    const battery = await this.d.battery().catch(() => null);
    this.sending = false;
    const moving = here.speed !== null && here.speed >= 0 ? here.speed > 0.8 : went > 30 && went !== Infinity;
    const round = (n: number) => Math.round(n * 1e6) / 1e6;
    const fix: Fix = { lon: round(here.lon), lat: round(here.lat), acc: Math.round(Math.min(here.acc, 100_000)), moving, battery };
    // asked again after the wait: a pause may have begun meanwhile
    for (const s of this.sharingIn()) { const l = this.lines.get(s.id); if (l?.open) { l.socket?.send(JSON.stringify(fix)); this.last = { ...here, at: now }; } }
  }

  // --- what people do ---

  private async change(space: string, path: string, body: unknown, method?: string) {
    await this.d.api(`/spaces/${space}${path}`, { body, method });
    const list = await this.d.api<Member[]>(`/spaces/${space}/members`);
    // the answer is newer than what the room last said
    for (const m of list) {
      const l = this.live[space]?.[m.id];
      const rule: Rule = { id: m.id, sharing: m.sharing, pausedUntil: m.pausedUntil };
      if (l) this.live[space]![m.id] = { ...l, ...rule, ...(m.sharing && !m.pausedUntil ? { place: l.place, ride: l.ride } : { place: null, ride: undefined }) };
    }
    this.set({ people: { ...this.s.people, [space]: list.map((m) => this.merge(space, { ...m, place: null })) } });
    await this.look();
  }
  // The yes. Asks the phone for its position first, so nobody shares without knowing.
  async share(space: string) {
    const allowed = await this.d.allowed(true);
    this.set({ allowed });
    if (allowed) await this.change(space, '/sharing', {});
    return allowed;
  }
  pause(space: string, user: string, hours: number) { return this.change(space, `/members/${user}/pause`, { hours }); }
  lock(space: string, user: string, locked: boolean) { return this.change(space, `/members/${user}/lock`, { locked }); }
  shareRides(space: string, user: string, on: boolean) { return this.change(space, `/members/${user}/rides`, { on }); }
  childAlarms(space: string, user: string, on: boolean) { return this.change(space, `/members/${user}/alarms`, { on }); }
  async leave(space: string, user: string) { await this.d.api(`/spaces/${space}/members/${user}`, { method: 'DELETE' }); await this.refresh(); }
  async setHome(space: string, { lon, lat }: LonLat) {
    await this.d.api(`/spaces/${space}/home`, { method: 'PUT', body: { lon, lat } });
    this.set({ spaces: this.s.spaces.map((s) => (s.id === space ? { ...s, home: { lon, lat } } : s)) });
  }
  // Tell them that I looked. Nothing to say if that fails.
  looked(space: string, user: string) { if (user !== this.s.me) void this.d.api(`/spaces/${space}/members/${user}/look`, { body: {} }).catch(() => undefined); }
  looks(space: string) { return this.d.api<Look[]>(`/spaces/${space}/looks`); }
}
