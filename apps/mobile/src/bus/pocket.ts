// Bus rides with the phone in a pocket and Zia closed. The phone gives a rough position every two minutes, too little to
// tell one bus from another. So when a ride may have begun this asks for exact ones, for a few minutes at most, and lets
// the Noticer (notice.ts) work out the bus. Then a question on the lock screen, or a notice for those who always share.
// Nothing is shared without one of the two. Everything it touches comes in through Deps (test/pocket.test.ts).
import type { LonLat } from '@zia/shared';
import type { Rides } from '../family/closed.ts';
import { km } from '../maps/pack.ts';
import type { Found } from './notice.ts';
import type { Here } from './ride.ts';

export type Pace = 'rough' | 'exact' | 'ride'; // how often and how well the phone says where it is
export const PLACE = 30_000; // during a ride
const LOOK = 6 * 60_000; // the longest close look
const REST = 20 * 60_000; // after one that found nothing, and after a question
const STILL = 2 * 60_000; // not really moving: no need to look any longer
const FAST = 2.2; // m/s between two rough positions, waiting at the stop included: quicker than a walk
const FAR = 0.25; // km, after taking off how rough they are
const LAPSE = 30 * 60_000; // a question this old is about another ride

// A found bus as it is kept on this phone until it is answered: the app may be started anew in between
export type Asked = { cc: string; no: string; dir: number; from: string; on: number; at: number };
export type Deps = {
  may(): Promise<Rides | null>; // null: not to look now
  pace(p: Pace): Promise<void>; // also when it is already so
  stopNear(at: LonLat & { acc: number }): Promise<boolean>;
  noticer: { moved(h: Here): void; get(): Found | null; no(): void };
  riding(): { on: number } | null; // the ride that is going on
  resume(here: LonLat): Promise<void>; // follow the ride again that was going on when the app was last running
  follow(here: Here): Promise<void>;
  start(a: Asked, here: Here, home: LonLat | null): Promise<void>;
  stop(): void; // the ride
  canTell(): Promise<boolean>; // may this app show notices
  tell(kind: 'ask' | 'shared', a: Asked): Promise<void>;
  hush(): Promise<void>; // takes the notice away
  load(): Promise<Asked | null>;
  save(a: Asked | null): Promise<void>;
  now(): number;
};

export class Pocket {
  private queue: Promise<unknown> = Promise.resolve();
  private last?: Here & { at: number };
  private look: { since: number; from: LonLat; at: number } | null = null; // from, at: where and when they last got on
  private rest = 0; // until when
  private asked: Asked | null = null;
  private fresh = false; // the question came from this run of the app, so the Noticer knows if it still holds
  private yes = false; // answered, but where they are is not known yet
  private clean = false; // no notice is up and no question kept, for sure
  private busy = 0; // since when a position is being looked at
  private woke = false;

  constructor(private d: Deps) {}

  // One thing after another: positions, buttons and the app itself come at any time
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f);
    this.queue = p.catch(() => undefined);
    return p;
  }

  // The phone is here now, with Zia closed. True: a ride is going on, so its place is worth sending more often
  moved(here: Here): Promise<boolean> {
    // the net is slow: the next position will do, as an old one would look like a slower phone
    if (this.busy && this.d.now() - this.busy < 60_000) return Promise.resolve(!!this.d.riding());
    const mine = (this.busy = this.d.now());
    return this.turn(async () => {
      const [now, last] = [this.d.now(), this.last];
      this.last = { ...here, at: now };
      const rides = await this.d.may();
      if (!rides) { await this.quiet(); return false; }
      if (!this.woke) {
        this.woke = true;
        this.asked ??= await this.d.load();
        await this.d.resume(here);
        if (!this.asked && !this.d.riding()) await this.quiet(); // what the last run left
      }
      if (this.yes && this.asked) await this.begin(this.asked, here, rides);
      if (this.d.riding()) {
        await this.d.follow(here);
        if (this.d.riding()) { this.look = null; await this.d.pace('ride'); return true; }
        await this.quiet(); // got off
        return false;
      }
      this.d.noticer.moved(here);
      const found = this.d.noticer.get();
      if (this.asked) {
        if ((this.fresh && found?.way.no !== this.asked.no) || now - this.asked.at > LAPSE) await this.quiet(); // got off without an answer
        return false;
      }
      if (this.look) await this.closely(this.look, here, found, rides, now);
      else if (last && now >= this.rest && vehicle(last, this.last) && (await this.d.stopNear(last))) {
        this.look = { since: now, from: here, at: now };
        await this.d.pace('exact');
      } else await this.d.pace('rough'); // also if the last run of the app ended during a look
      return !!this.d.riding();
    }).finally(() => { if (this.busy === mine) this.busy = 0; });
  }

  private async closely(look: NonNullable<Pocket['look']>, here: Here, found: Found | null, rides: Rides, now: number) {
    const over = now - look.since >= LOOK;
    if (found && (found.sure || found.open || rides.ask || over)) {
      this.look = null;
      this.rest = now + REST;
      // notices are off: nobody can be asked, and nothing is shared behind their back
      if (!(await this.d.canTell())) return this.d.pace('rough');
      const a: Asked = { cc: found.cc, no: found.way.no, dir: found.way.dir, from: found.way.stops[0]!.code, on: found.on, at: now };
      if (found.sure && !rides.ask) return this.begin(a, here, rides);
      this.asked = a; this.fresh = true; this.clean = false;
      await this.d.save(a);
      await this.d.pace('rough');
      return this.d.tell('ask', a);
    }
    if (km(look.from, here) > 0.1) { look.from = here; look.at = now; }
    const still = now - look.at >= STILL;
    if (!over && !still) return;
    this.look = null;
    if (over) this.rest = now + REST;
    await this.d.pace('rough');
  }

  private async begin(a: Asked, here: Here, rides: Rides) {
    this.asked = null; this.yes = false; this.look = null;
    await this.d.save(null);
    await this.d.start(a, here, rides.home);
    if (!this.d.riding()) return this.quiet(); // its line is not known any more
    await this.d.pace('ride');
    this.clean = false;
    await this.d.tell('shared', a);
  }

  // A button of the notice about the ride that began `on`. It can come twice, or long after
  answer(yes: boolean, on: number) {
    return this.turn(async () => {
      this.asked ??= await this.d.load();
      const [a, r] = [this.asked, this.d.riding()];
      if (!yes) {
        if (a?.on !== on && r?.on !== on) return;
        this.d.noticer.no();
        if (r?.on === on) this.d.stop();
        this.rest = this.d.now() + REST;
        return this.quiet();
      }
      if (a?.on !== on || r) return;
      const rides = await this.d.may();
      if (!rides || this.d.now() - a.at > LAPSE) return this.quiet(); // paused meanwhile, or too late
      if (this.last) await this.begin(a, this.last, rides); else this.yes = true;
    });
  }

  // Zia is open now, and looks for itself
  opened() { return this.turn(async () => { this.last = undefined; await this.quiet(); }); }
  forget() { return this.turn(async () => { this.last = undefined; this.rest = 0; this.woke = false; await this.quiet(); }); }

  private async quiet() {
    this.look = this.asked = null; this.yes = this.fresh = false;
    await this.d.pace('rough');
    if (this.clean) return;
    this.clean = true;
    await this.d.save(null);
    await this.d.hush();
  }
}

function vehicle(a: Here & { at: number }, b: Here & { at: number }) {
  const went = km(a, b) - Math.min(a.acc + b.acc, 1_000) / 1_000;
  return went > FAR && (went * 1_000) / ((b.at - a.at) / 1_000) > FAST;
}
