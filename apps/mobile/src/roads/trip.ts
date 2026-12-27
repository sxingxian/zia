// On the way to someone or somewhere: the ways there, how far along this phone is, what is said, and a new way when it leaves
// the old one. Kept in memory only: closing it forgets it. Everything it touches comes in through Deps (test/trip.test.ts).
import type { LonLat } from '@zia/shared';
import { km } from '../maps/pack.ts';
import { heading, locate, nextStep, spoken, STAYS, type Mode, type Way } from './way.ts';

export type Fix = LonLat & { acc: number; speed: number | null };
export type Goal = LonLat & { name: string; person?: string }; // person: their id, when the way ends where they are
export type Snapshot = {
  goal: Goal | null; mode: Mode; here: Fix | null;
  ways: Partial<Record<Mode, Way | null>>; // null: there is none
  going: boolean; along: number; // metres
  leg: 0 | 1 | 2; // by bus: before it, on it, after it
  finding: boolean; // looking for a way
  there: { metres: number; seconds: number } | null; // arrived: how far and how long it was
  moved: { to: LonLat; metres: number } | null; // the person is somewhere else now
  loud: boolean; error: string | null;
};
export type Deps = {
  route(mode: Mode, from: LonLat, to: LonLat, heading?: number): Promise<Way | null>;
  watch(on: (f: Fix) => void): Promise<() => void>; // throws when the phone's settings forbid it
  say(text: string): void; // '' stops speaking
  awake(on: boolean): void;
  now(): number;
};

const LOST = { walk: 35, drive: 50, bus: 35 }; // metres beside the way, more when the position is vague
const THERE = { walk: 20, drive: 35, bus: 20 };
const ABOARD = { lost: 150, speed: 4 }; // a bus may go round something; m/s: faster than anyone walks
const TIMES = 3; // fixes in a row beside the way before it counts
const AGAIN = 8_000; // ms between two new ways
const MOVED = { walk: 80, drive: 200, bus: 80 }; // metres
const VAGUE = 100;
const WALKS = 30_000; // metres: beyond that it goes round by some far bridge, and nobody wants it
const none: Snapshot = { goal: null, mode: 'walk', here: null, ways: {}, going: false, along: 0, leg: 0, finding: false, there: null, moved: null, loud: true, error: null };

// Which metres of the way belong to a leg
const part = (w: Way, leg: number): [number, number] => (!w.bus ? [-1, Infinity] : [[-1, w.bus.at[0]!], [w.bus.at[0]!, w.bus.at.at(-1)!], [w.bus.at.at(-1)!, Infinity]][leg] as [number, number]);

export class Trip {
  private s = none;
  private listeners = new Set<() => void>();
  private run = 0; // whatever began for an earlier goal is ignored
  private asked = 0; // likewise for ways
  private unwatch?: () => void;
  private away = 0;
  private last = -Infinity;
  private began = 0;
  private walked = 0;
  private said = new Set<string>();
  private kept?: LonLat; // "Keep old way": where the person was then. They are asked again only when it is much further
  private tied = false; // "Follow": from then on without asking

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
    if (this.s.going) { this.d.awake(false); this.d.say(''); }
    this.kept = undefined; this.tied = false;
    this.set({ ...none, loud: this.s.loud });
  }

  setMode(mode: Mode) { if (!this.s.going) this.set({ mode, along: 0, leg: 0 }); }

  // All ways, so that people can choose; on the way only the one they are on
  private async find(turn?: number) {
    const { goal, here, going, mode } = this.s;
    if (!goal || !here) return;
    const n = ++this.asked;
    this.last = this.d.now();
    this.set({ finding: true });
    const ask = async (m: Mode) => {
      const way = await this.d.route(m, here, goal, turn).catch((e: Error) => { console.warn('way:', e.message); return null; }).then((w) => (w && m === 'walk' && w.metres > WALKS ? null : w));
      if (n !== this.asked) return;
      if (going && !way) return; // stay with the old one
      if (m === this.s.mode) this.fresh();
      this.set({ ways: { ...this.s.ways, [m]: way } });
    };
    for (const m of going ? [mode] : (['walk', 'drive', 'bus'] as const)) await ask(m);
    if (n !== this.asked) return;
    const { walk, drive, bus } = this.s.ways;
    this.set({ finding: false, error: going || walk || drive || bus ? null : 'No way was found from here.', ...(!going && !this.way && { mode: walk ? 'walk' : drive ? 'drive' : 'bus' }) });
    if (going) this.at(this.s.here!);
  }
  private fresh() { this.said.clear(); this.away = 0; this.set({ along: 0, leg: 0 }); }

  start() {
    if (!this.way) return;
    this.fresh();
    this.began = this.d.now();
    this.walked = 0;
    this.d.awake(true);
    this.set({ going: true, there: null });
    this.tell(this.way.steps[0]!.text);
    if (this.s.here) this.at(this.s.here);
  }

  sound(loud: boolean) { this.set({ loud }); if (!loud) this.d.say(''); }
  private tell(text: string) { if (this.s.loud) this.d.say(text); }

  // A place that came in while Zia is behind other apps (trips/store.ts)
  seen(f: Fix) { if (this.s.going) this.at(f); }
  private at(f: Fix) {
    if (this.s.there) return;
    const first = !this.s.here;
    if (this.s.going && f.acc > VAGUE) return;
    const before = this.s.here;
    this.set({ here: f, error: null });
    if (first) return void this.find();
    const w = this.way;
    if (!this.s.going) { if (w && !this.s.finding && km(f, w.points[0]!) > 0.1) void this.find(); return; }
    if (!w) return;
    const leg = this.legAt(w, f);
    const good = (leg === 1 ? ABOARD.lost : LOST[w.mode]) + Math.min(f.acc, 50);
    const { along, off } = locate(w, f, this.s.along, good, part(w, leg));
    // the bus creeps away from the stop, or they look out for it a little further on
    if (off > good && w.bus && !leg && this.atStop(w) && locate(w, f, this.s.along, good, part(w, 1)).off <= good) return;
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
    this.walked += Math.max(0, along - this.s.along);
    this.set({ along, leg });
    if (w.bus && leg < 2) return this.ahead(w, along, 0); // it may well drive past the end
    if (along >= w.metres - THERE[w.mode] || km(f, this.s.goal!) * 1000 < THERE[w.mode]) return this.arrive();
    this.ahead(w, along, f.speed ?? 0);
  }

  private atStop(w: Way) { return this.s.along > w.bus!.at[0]! - 40; }
  // On the bus: they were at the stop, and move along its road as nobody walks. Off it: it is at their stop.
  private legAt(w: Way, f: Fix) {
    const { leg, along } = this.s;
    if (!w.bus || leg === 2) return leg;
    const good = ABOARD.lost + Math.min(f.acc, 50);
    const on = locate(w, f, along, good, part(w, 1));
    if (on.off > good) return leg;
    const [first, last] = [w.bus.at[0]!, w.bus.at.at(-1)!];
    if (leg) return on.along > last - 30 ? 2 : 1;
    return this.atStop(w) && on.along > first + STAYS.on! && (f.speed ?? 0) > ABOARD.speed ? 1 : 0;
  }

  // The next turn, far off once (by car) and just before it
  private ahead(w: Way, along: number, speed: number) {
    const i = nextStep(w, along);
    const s = w.steps[i]!;
    const to = s.at - along;
    // getting off is said when the stop before it is behind them
    const near = s.turn === 'off' ? s.at - w.bus!.at.at(-2)! - 20 : w.mode !== 'drive' ? 30 : Math.min(300, Math.max(60, speed * 10));
    const far = w.mode !== 'drive' ? 0 : Math.min(1_200, Math.max(300, speed * 35));
    const once = (key: string, text: string) => { if (!this.said.has(key)) { this.said.add(key); this.tell(text); } };
    if (to <= near) { this.said.add(`${i} far`); once(`${i} near`, s.turn === 'off' ? s.text.replace('at', 'at the next stop,') : s.text); } else if (to <= far) once(`${i} far`, `In ${spoken(to)}, ${s.text[0]!.toLowerCase()}${s.text.slice(1)}`);
  }

  private arrive() {
    this.tell(this.s.goal!.person ? `You’re with ${this.s.goal!.name}` : 'You’re there');
    this.d.awake(false);
    this.unwatch?.(); this.unwatch = undefined;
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
