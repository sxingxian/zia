// When a train glides into the platforms of the model. Where the next trains are known, one comes at its real time, or at that of the timetable; elsewhere
// they come now and then, which says nothing about times. Pure, tested in Node.
import type { BusTimes } from '@zia/shared';
import { coming, STALE } from '../bus/say.ts';
import type { Side } from './levels.ts';
import { isOf, ofSide } from './live.ts';
import { gap, waysAt, type Rails } from './rails.ts';
import { ofPlatform, type Next } from './times.ts';

export type Due = number[] | null; // when trains stand here, ms; null: nobody says
export const IN = 5_000, WAIT = 20_000, OUT = 5_000; // ms to glide in, to stand, to leave
const SAME = 60_000; // a train whose time was corrected by less than this is still the same one

export function due(r: Rails, i: number, s: Side, got: { times: BusTimes; at: number } | undefined, now: number, plan: Next[] = []): Due {
  if (s.idle) return [];
  const live = got && now - got.at <= STALE ? got.times : null, its = waysAt(r, i).filter((w) => s.ways.includes(w.id));
  if (live && s.to.length && Object.values(live).flat().some((l) => its.some((w) => isOf(w, l.no)))) return ofSide(r, i, s, live).flatMap((l) => coming(l, now).map((t) => t.at)).sort((a, b) => a - b);
  const timed = ofPlatform(plan, s);
  if (timed && !timed.every) return timed.times;
  return its.length && its.every((w) => gap(w, new Date(now)) === null) ? [] : null; // at night the platform stays empty
}

// One side of a platform. x: how far along, -1 just coming, 0 standing, 1 gone; null: no train
export class Berth {
  private came = -Infinity; // when the train that is here, or was here last, stood still
  private next = 0;
  private opened = false;
  constructor(private random: () => number = Math.random) {}
  at(now: number, plan: Due): number | null {
    const first = !this.opened;
    this.opened = true;
    if (now > this.came + WAIT + OUT) {
      if (plan) {
        const t = plan.find((x) => x > this.came + SAME && x > now - WAIT);
        if (t !== undefined && t - IN <= now) this.came = first ? t : Math.max(t, now + IN); // one that is already due when the page opens stands there
        this.next = 0;
      } else {
        if (!this.next) this.next = now + (this.came === -Infinity ? this.random() * 9_000 : 6_000 + this.random() * 40_000);
        if (now >= this.next) { this.came = now + IN; this.next = 0; }
      }
    }
    const t = now - this.came;
    if (t < -IN || t > WAIT + OUT) return null;
    return t < 0 ? -((-t / IN) ** 2) : t < WAIT ? 0 : ((t - WAIT) / OUT) ** 2;
  }
}
