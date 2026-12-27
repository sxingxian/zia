// Sharing while Zia is closed. The phone gives this app a position about every two minutes (more often on a bus ride,
// bus/pocket.ts); what is worth sending
// goes to our server with a sharing pass, which can do nothing else (apps/api/src/app.ts, "/here").
// Everything it touches comes in through ClosedDeps, so it is tested without a phone (test/closed.test.ts).
import { PASS_MS, type Fix, type LonLat, type Pass, type Ride, type Said, type Told } from '@zia/shared';
import type { Here, Person } from './family.ts';
import { clock, list, nameOf, paused } from './say.ts';

export const EVERY = 120_000; // how often the phone gives a position
const STILL = 30 * 60_000; // sent this often without moving
const FAR = 100; // metres
const SLACK = 15_000; // positions do not come on the dot
const RENEW = PASS_MS / 2;
const OWED = 30 * 60_000; // the room ends a ride by itself after that

export type Notice = { title: string; body: string };
type Kept = { id: string; pass?: Pass; pausedUntil: number | null };
export type Rides = { ask: boolean; home: LonLat | null }; // look for bus rides too; ask before sharing one
export type Saved = { me: string; asked: string[]; spaces: Kept[]; rides?: Rides | null }; // spaces: those with a yes
// a family this phone's owner shares with, as the app knows it while it is open
export type Sharing = { id: string; name: string; me: Person; people: Person[] };
export type ClosedDeps = {
  load(): Promise<Saved | null>;
  save(s: Saved | null): Promise<void>;
  newPass(space: string): Promise<Pass>;
  send(pass: string, said: Said): Promise<Told | null>; // null: the pass has ended. Throws when there is no net
  allowed(): Promise<boolean>; // may this app read the position while it is closed
  begin(n: Notice): Promise<void>; // only works while the app is in front
  end(): Promise<void>;
  battery(): Promise<number | null>;
  now(): number;
};
export type ClosedState = { ready: boolean; asked: string[]; on: string[]; allowed: boolean | null };

export function notice(shared: Sharing[], now: number): Notice {
  const on = shared.filter((s) => !paused(s.me, now));
  if (!on.length) return { title: `Paused to ${clock(Math.min(...shared.map((s) => s.me.pausedUntil!)))}`, body: 'Then sharing starts again by itself' };
  const locked = on.find((s) => s.me.pauseLocked);
  if (!locked) return { title: `Sharing with ${list(on.map((s) => s.name))}`, body: 'Tap to see who can see you or to pause' };
  const guardians = locked.people.filter((p) => p !== locked.me && (p.role === 'owner' || p.role === 'guardian'));
  return { title: 'Your location is on', body: `${guardians.length === 1 ? nameOf(guardians[0]!) : 'A guardian'} keeps it on for you` };
}

const metres = (a: LonLat, b: LonLat) => {
  const k = 111_320;
  return Math.hypot((((a.lon - b.lon + 540) % 360) - 180) * k * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * k);
};
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export class Closed {
  private s: ClosedState = { ready: false, asked: [], on: [], allowed: null };
  private kept: Saved | null = null;
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private last?: LonLat & { at: number }; // the last place sent
  private showing = ''; // the notice as it stands now
  private owed?: { ride: Ride | null; at: number }; // not heard by everyone yet

  constructor(private d: ClosedDeps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;

  // One thing after another: the app and the phone's own calls touch the same notes
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f);
    this.queue = p.catch(() => undefined);
    return p;
  }
  private async read() { return (this.kept ??= await this.d.load()); }
  private async write(k: Saved | null) {
    this.kept = k;
    await this.d.save(k);
    this.tell({});
  }
  private tell(p: Partial<ClosedState>) {
    this.s = { ...this.s, asked: this.kept?.asked ?? [], on: this.kept?.spaces.map((s) => s.id) ?? [], ...p };
    for (const f of this.listeners) f();
  }

  // --- while the app is open ---

  // Brings everything in line with what the family allows now. False: a pass is missing, so try again soon.
  // `rides`: what this person chose about bus rides; undefined: not known yet
  arrange(me: string, shared: Sharing[], rides?: Rides | null) {
    return this.turn(async () => {
      let k = await this.read();
      if (k && k.me !== me) { k = null; await this.stop(); await this.write(null); }
      const allowed = await this.d.allowed();
      const now = this.d.now();
      let mine = shared.filter((s) => k?.spaces.some((x) => x.id === s.id));
      let complete = true;
      if (k) {
        const spaces: Kept[] = [];
        for (const { id, me: p } of mine) {
          let { pass } = k.spaces.find((x) => x.id === id)!;
          if (allowed && (!pass || pass.until - now < RENEW)) pass = await this.d.newPass(id).catch(() => pass); // no net: next time
          if (!pass && allowed) complete = false;
          spaces.push({ id, pass, pausedUntil: paused(p, now) });
        }
        const next = { ...k, spaces, ...(rides !== undefined && { rides }) };
        if (JSON.stringify(next) !== JSON.stringify(k)) await this.write(next);
        mine = mine.filter((s) => spaces.some((x) => x.id === s.id && x.pass)); // the notice names nobody who cannot see this phone
      }
      this.tell({ ready: true, allowed });
      if (!mine.length || !allowed) { await this.stop(); return complete; }
      const n = notice(mine, now);
      const text = JSON.stringify(n);
      if (text !== this.showing) { await this.d.begin(n); this.showing = text; }
      return complete;
    });
  }

  // The answer to "keep sharing when Zia is closed". Call arrange afterwards.
  answer(me: string, space: string, yes: boolean) {
    return this.turn(async () => {
      const was = await this.read();
      const k: Saved = was?.me === me ? was : { me, asked: [], spaces: [] };
      const others = k.spaces.filter((s) => s.id !== space);
      await this.write({ ...k, asked: [...new Set([...k.asked, space])], spaces: yes ? [...others, { id: space, pausedUntil: null }] : others });
    });
  }

  // Another service took the notice away with it (sos/store.ts): the next arrange puts it back
  again() { this.showing = ''; }

  // Signed out
  forget() {
    return this.turn(async () => { this.last = this.owed = undefined; await this.stop(); await this.write(null); });
  }
  private async stop() { this.showing = ''; await this.d.end(); }

  // --- while it is closed ---

  // May this phone look for bus rides now, and how. Only while someone may see where it is.
  rides() {
    return this.turn(async () => {
      const k = await this.read();
      return k?.rides && this.due(k).length ? k.rides : null;
    });
  }
  // The bus its owner is on; null: none any more. Without a net it is said again with the next place.
  ride(ride: Ride | null) {
    this.owed = { ride, at: this.d.now() };
    return this.turn(() => this.pay());
  }
  private async pay() {
    const { owed } = this;
    const k = await this.read();
    if (!owed || !k) return;
    if (await this.say(k, { ride: owed.ride }) || this.d.now() - owed.at > OWED) { if (this.owed === owed) this.owed = undefined; }
  }

  // The phone is here now. Sends it to everyone who may see it, if there is something new to say.
  report(here: Here, every = EVERY) {
    return this.turn(async () => {
      await this.pay();
      const k = await this.read();
      if (!k?.spaces.length) return this.stop();
      const now = this.d.now();
      const went = this.last ? metres(this.last, here) : Infinity;
      const since = this.last ? now - this.last.at : Infinity;
      // small jumps are the satellites, not the person
      if (went < Math.max(FAR, here.acc) ? since < STILL - SLACK : since < every - SLACK) return;
      if (!this.due(k).length) return;
      const fix: Fix = {
        lon: round(here.lon), lat: round(here.lat), acc: Math.round(Math.min(here.acc, 100_000)), battery: await this.d.battery().catch(() => null),
        moving: here.speed !== null && here.speed >= 0 ? here.speed > 0.8 : went !== Infinity && went > Math.max(FAR, here.acc),
      };
      if (await this.say(k, fix) !== null) this.last = { lon: here.lon, lat: here.lat, at: now };
    });
  }

  private due(k: Saved) { const now = this.d.now(); return k.spaces.filter((s) => s.pass && (s.pausedUntil ?? 0) <= now); }
  // To everyone who may see this phone. true: all heard it, false: some did, null: nobody did
  private async say(k: Saved, said: Said) {
    const now = this.d.now();
    const due = this.due(k);
    let heard = 0;
    const next = await Promise.all(k.spaces.map(async (s): Promise<Kept> => {
      if (!due.includes(s)) return s;
      const told = await this.d.send(s.pass!.pass, said).catch(() => undefined);
      if (told === undefined) return s;
      heard++;
      if (!told) return { id: s.id, pausedUntil: s.pausedUntil };
      // half its time is over: a new one, for those who seldom open Zia. The server checks the sign-in and the family again
      const pass = s.pass!.until - now < RENEW ? await this.d.newPass(s.id).catch(() => s.pass) : s.pass;
      return { id: s.id, pass, pausedUntil: told.pausedUntil };
    }));
    if (JSON.stringify(next) !== JSON.stringify(k.spaces)) await this.write({ ...k, spaces: next });
    if (!next.some((s) => s.pass)) await this.stop(); // nobody can see this phone any more, so the notice must not say so
    return heard === due.length ? true : heard ? false : null;
  }
}
