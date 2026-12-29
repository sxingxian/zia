// On the way to someone or somewhere: the ways there, how far along this phone is, what is said, and a new way when it leaves
// the old one. Kept in memory only: closing it forgets it. Everything it touches comes in through Deps (test/trip.test.ts).
import type { LonLat } from '@zia/shared';
import { km } from '../maps/pack.ts';
import { heading, locate, nextStep, spoken, STAYS, type Mode, type Ride, type Way } from './way.ts';
import type { Notice } from './rides.ts';

export type Fix = LonLat & { acc: number; speed: number | null };
export type Goal = LonLat & { name: string; person?: string }; // person: their id, when the way ends where they are
export type Snapshot = {
  goal: Goal | null; mode: Mode; here: Fix | null;
  ways: Partial<Record<Mode, Way | null>>; // null: there is none
  rides: Way[]; // by train and bus there may be several; the chosen one is ways.bus
  notice?: Notice | null; // trains that do not run; undefined: not known
  going: boolean; along: number; // metres
  leg: number; // of a way with rides (way.ts)
  finding: boolean; // looking for a way
  there: { metres: number; seconds: number } | null; // arrived: how far and how long it was
  moved: { to: LonLat; metres: number } | null; // the person is somewhere else now
  loud: boolean; error: string | null;
};
export type Deps = {
  route(mode: Exclude<Mode, 'bus'>, from: LonLat, to: LonLat, heading?: number): Promise<Way | null>;
  rides(from: LonLat, to: LonLat): Promise<{ ways: Way[]; notice?: Notice | null }>; // the best first
  watch(on: (f: Fix) => void): Promise<() => void>; // throws when the phone's settings forbid it
  say(text: string): void; // '' stops speaking
  awake(on: boolean): void;
  now(): number;
  later(ms: number, f: () => void): () => void; // returns how to cancel
};

const LOST = { walk: 35, drive: 50, bus: 35 }; // metres beside the way, more when the position is vague
const THERE = { walk: 20, drive: 35, bus: 20 };
const ABOARD = { lost: 150, speed: 4, vague: 50 }; // a bus may go round something; m/s: faster than anyone walks
// Trains run where phones have no position: there the time since they got on says where they are
const TRAIN = { tick: 5_000, blind: 30_000, open: 45_000, reach: 60, astray: 500 }; // ms: how often to look, without a good position, and how long the doors take; metres to the station, and beside the line
const TIMES = 3; // fixes in a row beside the way before it counts
const AGAIN = 8_000; // ms between two new ways
const MOVED = { walk: 80, drive: 200, bus: 80 }; // metres
const VAGUE = 100;
const WALKS = 30_000; // metres: beyond that it goes round by some far bridge, and nobody wants it
const none: Snapshot = { goal: null, mode: 'walk', here: null, ways: {}, rides: [], going: false, along: 0, leg: 0, finding: false, there: null, moved: null, loud: true, error: null };

// Which metres of the way belong to a leg
function part({ rides }: Way, leg: number): [number, number] {
  if (!rides) return [-1, Infinity];
  const r = rides[leg >> 1];
  return leg % 2 ? [r!.at[0]!, r!.at.at(-1)!] : [leg ? rides[(leg >> 1) - 1]!.at.at(-1)! : -1, r ? r.at[0]! : Infinity];
}
// Where a train is so many seconds after it left, and the other way round
function between(x: number, xs: number[], ys: number[]) {
  const i = Math.min(xs.length - 1, Math.max(1, xs.findIndex((v) => v > x)) || xs.length - 1);
  const f = (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]! || 1);
  return ys[i - 1]! + (ys[i]! - ys[i - 1]!) * Math.min(1, Math.max(0, f));
}

export class Trip {
  private s = none;
  private listeners = new Set<() => void>();
  private run = 0; // whatever began for an earlier goal is ignored
  private asked = 0; // likewise for ways
  private unwatch?: () => void;
  private away = 0;
  private last = -Infinity;
  private from?: LonLat; // where the last search began
  private began = 0;
  private walked = 0;
  private said = new Set<string>();
  private kept?: LonLat; // "Keep old way": where the person was then. They are asked again only when it is much further
  private tied = false; // "Follow": from then on without asking
  private since = 0; // on the platform, or on a train: when that began
  private seen = -Infinity; // the last good position
  private waits = false; // they said that they still wait: only they, or a position, say when that is over
  private tock?: () => void;

  constructor(private d: Deps) {}
  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private set(p: Partial<Snapshot>) { this.s = { ...this.s, ...p }; for (const f of this.listeners) f(); }
  get way() { return this.s.ways[this.s.mode] ?? null; }

  // `here`: what is known already, so that nobody waits for the first position
  async open(goal: Goal, here: Fix | null) {
    this.close();
    const run = this.run;
    this.set({ goal, here, finding: true, mode: here && km(here, goal) > 3 ? 'drive' : 'walk' });
    if (here) void this.find();
    try {
      const stop = await this.d.watch((f) => { if (run === this.run) this.at(f); });
      if (run === this.run) this.unwatch = stop; else stop();
    } catch {
      if (run === this.run && !this.s.here) this.set({ finding: false, error: 'Zia needs your location to show the way. Turn it on in your phone’s settings.' });
    }
  }
  close() {
    this.run++; this.asked++;
    this.unwatch?.(); this.unwatch = undefined;
    this.tock?.(); this.tock = undefined;
    if (this.s.going) { this.d.awake(false); this.d.say(''); }
    this.kept = undefined; this.tied = false;
    this.set({ ...none, loud: this.s.loud });
  }

  setMode(mode: Mode) { if (!this.s.going) this.set({ mode, along: 0, leg: 0 }); }

  pick(way: Way) { if (!this.s.going) this.set({ ways: { ...this.s.ways, bus: way }, along: 0, leg: 0 }); }

  // All ways, so that people can choose; on the way only the one they are on
  private async find(turn?: number) {
    const { goal, here, going, mode } = this.s;
    if (!goal || !here) return;
    const n = ++this.asked;
    this.last = this.d.now();
    this.from = here;
    this.set({ finding: true });
    const ask = async (m: Mode) => {
      const { ways: rides, notice } = m === 'bus' ? await this.d.rides(here, goal).catch((e: Error) => { console.warn('rides:', e.message); return { ways: [], notice: null }; }) : { ways: [] };
      const way = m === 'bus' ? rides[0] ?? null : await this.d.route(m, here, goal, turn).catch((e: Error) => { console.warn('way:', e.message); return null; }).then((w) => (w && m === 'walk' && w.metres > WALKS ? null : w));
      if (n !== this.asked) return;
      if (going && !way) return; // stay with the old one
      if (m === this.s.mode) this.fresh();
      this.set({ ways: { ...this.s.ways, [m]: way }, ...(m === 'bus' && { rides, notice }) });
    };
    for (const m of going ? [mode] : (['walk', 'drive', 'bus'] as const)) await ask(m);
    if (n !== this.asked) return;
    const { walk, drive, bus } = this.s.ways;
    this.set({ finding: false, error: going || walk || drive || bus ? null : 'No way was found from here.', ...(!going && !this.way && { mode: walk ? 'walk' : drive ? 'drive' : 'bus' }) });
    if (going) this.at(this.s.here!);
  }
  private fresh() { this.said.clear(); this.away = 0; this.waits = false; this.since = this.d.now(); this.set({ along: 0, leg: 0 }); }

  start() {
    if (!this.way) return;
    this.fresh();
    this.began = this.d.now();
    this.walked = 0;
    this.d.awake(true);
    this.set({ going: true, there: null });
    if (this.way.steps[0]!.turn === 'ahead') this.tell(this.way.steps[0]!.text);
    if (this.s.here) this.at(this.s.here);
    this.look();
  }

  sound(loud: boolean) { this.set({ loud }); if (!loud) this.d.say(''); }
  private tell(text: string) { if (this.s.loud) this.d.say(text); }

  // A place that came in while Zia is behind other apps (trips/store.ts)
  behind(f: Fix) { if (this.s.going) this.at(f); }
  private at(f: Fix) {
    if (this.s.there) return;
    const first = !this.s.here;
    if (this.s.going && f.acc > VAGUE) return;
    const before = this.s.here;
    this.set({ here: f, ...(first && { error: null }) });
    if (first) return void this.find();
    const w = this.way;
    // also when there was no way: the first position may be an old one, from before a flight
    if (!this.s.going) { if (!this.s.finding && km(f, this.from!) > 0.1) void this.find(); return; }
    if (!w) return;
    if (f.acc <= ABOARD.vague) this.seen = this.d.now();
    const leg = this.legAt(w, f);
    const r = w.rides?.[leg >> 1];
    const good = (leg % 2 ? ABOARD.lost : LOST[w.mode]) + Math.min(f.acc, 50);
    const { along, off } = locate(w, f, this.s.along, good, part(w, leg));
    if (off > good && r) {
      // the bus creeps away from the stop, or they look out for it a little further on; and a station is large
      if (leg % 2 === 0 && this.atStop(w, r) && (r.train ? km(f, r.stops[0]!) * 1000 < 300 : locate(w, f, this.s.along, good, part(w, leg + 1)).off <= good)) return;
      if (leg % 2 && r.train && (off < TRAIN.astray || f.acc > ABOARD.vague)) return;
    }
    if (off > good) {
      if (++this.away >= TIMES && this.d.now() - this.last > AGAIN) {
        if (this.s.loud) this.d.say('Finding a new way');
        this.away = 0;
        // a car cannot turn round on the spot
        void this.find(w.mode === 'drive' && before && km(before, f) > 0.005 ? heading(before, f) : undefined);
      }
      return;
    }
    this.away = 0;
    this.go(w, along, leg);
    if (r) return this.ahead(w, along, 0); // it may well drive past the end
    if (along >= w.metres - THERE[w.mode] || km(f, this.s.goal!) * 1000 < THERE[w.mode]) return this.arrive();
    this.ahead(w, along, f.speed ?? 0);
  }
  private go(w: Way, along: number, leg: number) {
    const [old, now] = [this.s, this.d.now()];
    const r = w.rides?.[leg >> 1];
    this.walked += Math.max(0, along - old.along);
    if (leg !== old.leg) { this.since = now; this.waits = false; }
    if (leg % 2) this.since = now - between(along, r!.at, r!.secs) * 1000;
    else if (r && !(old.leg === leg && old.along > r.at[0]! - TRAIN.reach)) this.since = now; // not on the platform until now
    this.set({ along, leg });
  }

  private atStop(w: Way, r: Ride) { return r.change || this.s.along > r.at[0]! - (r.train ? TRAIN.reach : 40); }
  // On a ride: they were at the stop, and move along its way as nobody walks. Off it: it is at their stop.
  private legAt(w: Way, f: Fix) {
    const { leg, along } = this.s;
    const r = w.rides?.[leg >> 1];
    if (!r) return leg;
    const good = ABOARD.lost + Math.min(f.acc, 50);
    const on = locate(w, f, along, good, part(w, leg | 1));
    if (leg % 2 && r.train && on.off > 60 && f.acc <= ABOARD.vague && !w.rides![(leg >> 1) + 1]?.change && locate(w, f, along, LOST.bus, part(w, leg + 1)).off < LOST.bus) return leg + 1; // out in the street already
    if (on.off > good) return leg;
    const [first, last] = [r.at[0]!, r.at.at(-1)!];
    if (leg % 2) return on.along > last - 30 ? leg + 1 : leg;
    return this.atStop(w, r) && on.along > first + STAYS.on && (f.speed ?? 0) > ABOARD.speed ? leg + 1 : leg;
  }

  // Without a position, on the way by train: they get on when it leaves or after the usual wait, and off when it should be there
  private look() {
    this.tock?.();
    this.tock = this.s.going && this.way?.rides?.some((r) => r.train) ? this.d.later(TRAIN.tick, () => { this.tick(); this.look(); }) : undefined;
  }
  private tick() {
    const { leg, along, finding } = this.s;
    const [w, now] = [this.way, this.d.now()];
    const r = w?.rides?.[leg >> 1];
    if (!w || !r?.train || finding || now - this.seen < TRAIN.blind) return;
    const past = now - this.since;
    if (leg % 2 === 0) { if (!this.waits && this.atStop(w, r) && (r.leaves !== null && r.leaves > this.since ? now > r.leaves : past > r.wait * 1000)) this.aboard(); return; }
    if (past > r.secs.at(-1)! * 1000 + TRAIN.open) return this.off();
    const by = between(past / 1000, r.secs, r.at);
    if (by > along) { this.walked += by - along; this.set({ along: by }); this.ahead(w, by, 0); }
  }
  // What they say themselves
  aboard() { this.step(1, (r) => r.at[0]!); }
  waiting() { this.step(-1, (r) => r.at[0]!); this.waits = true; }
  off() { this.step(1, (r) => r.at.at(-1)!); }
  private step(by: 1 | -1, to: (r: Ride) => number) {
    const [w, leg] = [this.way, this.s.leg];
    const r = w?.rides?.[leg >> 1];
    if (!w || !r || !this.s.going) return;
    this.since = this.d.now();
    this.waits = false;
    this.set({ leg: leg + by, along: to(r) });
    this.ahead(w, to(r), 0);
  }

  // The next turn, far off once (by car) and just before it
  private ahead(w: Way, along: number, speed: number) {
    const i = nextStep(w, along, this.s.leg);
    const s = w.steps[i]!;
    const to = s.at - along;
    const ride = w.rides?.[(s.leg ?? 0) >> 1];
    // getting off is said when the stop before it is behind them
    const near = s.turn === 'off' ? s.at - ride!.at.at(-2)! - 20 : s.turn === 'train' ? TRAIN.reach : w.mode !== 'drive' ? 30 : Math.min(300, Math.max(60, speed * 10));
    const far = w.mode !== 'drive' ? 0 : Math.min(1_200, Math.max(300, speed * 35));
    const once = (key: string, text: string) => { if (!this.said.has(key)) { this.said.add(key); this.tell(text); } };
    if (to <= near) { this.said.add(`${i} far`); once(`${i} near`, s.turn === 'off' ? s.text.replace('at', 'at the next stop,') : s.turn === 'train' ? `${s.text}. The first stop is ${ride!.stops[1]!.name}` : s.text); } else if (to <= far) once(`${i} far`, `In ${spoken(to)}, ${s.text[0]!.toLowerCase()}${s.text.slice(1)}`);
  }

  private arrive() {
    this.tell(this.s.goal!.person ? `You’re with ${this.s.goal!.name}` : 'You’re there');
    this.d.awake(false);
    this.unwatch?.(); this.unwatch = undefined;
    this.tock?.(); this.tock = undefined;
    this.set({ going: false, moved: null, there: { metres: this.walked, seconds: (this.d.now() - this.began) / 1000 } });
  }

  // Where the person is now, as they share it. Before the start the way just follows them; on it, people are asked.
  follow(to: LonLat) {
    const { goal, going, there, mode } = this.s;
    if (!goal?.person || there) return;
    const far = km(this.kept ?? goal, to) * 1000;
    if (far < MOVED[mode] * (this.kept ? 5 : 1)) { if (this.s.moved) this.set({ moved: null }); return; }
    if (going && !this.tied) return this.set({ moved: { to, metres: far } });
    if (going && this.d.now() - this.last < AGAIN) return; // with the next news of them
    this.set({ goal: { ...goal, lon: to.lon, lat: to.lat } });
    void this.find();
  }
  answer(yes: boolean) {
    const { moved, goal } = this.s;
    if (!moved || !goal) return;
    this.set({ moved: null });
    if (!yes) { this.kept = moved.to; return; }
    this.kept = undefined; this.tied = true;
    this.set({ goal: { ...goal, lon: moved.to.lon, lat: moved.to.lat } });
    void this.find();
  }
}
