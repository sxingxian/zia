// The link this person shares for a trip: made, kept up to date, and ended. Written down first, so that it goes on when the
// phone puts Zia away, and an end that could not be sent is sent later. Everything it touches comes in through Deps
// (test/share.test.ts); what may be seen at all is decided in hide.ts.
import type { LonLat, TripLink, TripSaid, TripState, TripTold } from '@zia/shared';
import { away, drawn, inside, open, type Circle } from './hide';

export type Fix = LonLat & { acc: number };
export type Plan = {
  avatar: string;
  home: boolean; // on the way home
  goal: LonLat | null; // where the trip ends; stays on this phone
  hide: Circle[];
  routed: boolean; // Zia shows the way there, and knows best when it is over
};
export type Ahead = { way: LonLat[]; eta: number; hide?: Circle }; // hide: where a person is who did not make this link
type Kept = Omit<Plan, 'avatar'> & { me: string; link: TripLink; out: boolean; state: TripState; cc: string; ending: boolean };
export type Snapshot = { on: { url: string; until: number; watching: number; state: TripState } | null; ending: boolean; cut: boolean }; // cut: what was said last did not arrive
export type Deps = {
  load(): Promise<Kept | null>;
  save(k: Kept | null): Promise<void>;
  start(said: { avatar: string; home: boolean; eta: number | null }): Promise<TripLink>;
  say(key: string, said: TripSaid): Promise<TripTold>; // both throw { status }
  end(key: string): Promise<unknown>;
  allowed(): Promise<boolean>; // asks for the position if nobody asked yet
  begin(): Promise<void>; // the phone goes on telling Zia where it is, whatever is in front
  stop(): Promise<void>;
  country(p: LonLat): string | undefined;
  now(): number;
  later(ms: number, f: () => void): () => void;
};

const PAGE = 'https://ziaapp.midnightpoetry.studio/trip/#'; // what stands after # is never sent to a server
const GAP = 10_000, STILL = 60_000, STEP = 15; // ms, ms, metres
const VAGUE = 150; // metres
const DOOR = 60; // so close to the goal they are there
const AGAIN = 15_000;
const none: Snapshot = { on: null, ending: false, cut: false };

export class Share {
  private s = none;
  private k: Kept | null = null;
  private listeners = new Set<() => void>();
  private last: { at: number; place: LonLat | null } | null = null;
  private news: TripSaid | null = null; // almost there, or there: has to arrive
  private busy = false;
  private wake?: () => void;

  constructor(private d: Deps) {}
  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private show(p: Partial<Snapshot> = {}) {
    const k = this.k;
    this.s = { ...this.s, ...p, on: k && !k.ending ? { url: PAGE + k.link.token, until: k.link.until, watching: this.s.on?.watching ?? 0, state: k.state, ...p.on } : null, ending: !!k?.ending };
    for (const f of this.listeners) f();
  }
  private async keep(k: Kept | null, p: Partial<Snapshot> = {}) {
    this.k = k;
    this.show(p);
    await this.d.save(k).catch((e) => console.warn('trip: not written down', (e as Error).message));
  }
  get routed() { return !!this.k?.routed; }

  // Signed in, or Zia started again
  async open(me: string) {
    if (!this.k) await this.wakeUp();
    if (this.k && this.k.me !== me) return this.over();
    if (this.k?.ending) void this.finish(); else if (this.k) await this.d.begin().catch((e) => console.warn('trip:', (e as Error).message));
  }
  private async wakeUp() {
    const k = await this.d.load().catch(() => null);
    if (this.k || !k) return;
    if (k.link.until < this.d.now()) return this.over();
    this.k = { ...k, routed: false }; // the way was only in memory
    this.show();
  }

  async start(me: string, { avatar, ...plan }: Plan, eta: number | null) {
    if (this.k && !this.k.ending) return this.s.on!.url;
    if (!(await this.d.allowed())) throw new Error('Zia needs your location for this. Turn it on in your phone’s settings.');
    const link = await this.d.start({ avatar, home: plan.home, eta });
    this.last = null; this.news = null; this.wake?.();
    await this.keep({ ...plan, me, link, out: false, state: 'going', cc: '', ending: false }, { cut: false });
    await this.d.begin().catch((e) => console.warn('trip: only while Zia is open', (e as Error).message));
    return this.s.on!.url;
  }

  // Where this phone is
  async at(f: Fix, ahead?: Ahead) {
    if (!this.k) await this.wakeUp();
    const k = this.k;
    if (!k) return this.d.stop();
    if (k.ending) return this.finish();
    if (this.d.now() > k.link.until) return this.over();
    if (this.news) return this.send();
    if (f.acc > VAGUE) return;
    const hide = [...k.hide, ...(ahead?.hide ? [ahead.hide] : [])], hid = inside(f, hide);
    if (k.routed && !ahead) return; // the way is being looked for
    if (!hid && !k.out) k.out = true;
    if (!k.routed && k.goal && k.out && away(f, k.goal) < DOOR) return this.there();
    // hidden on the way past: nothing is said. Hidden where it ends: almost there
    const near = hid && k.out && (!k.goal || inside(k.goal, hide));
    k.cc = (!hid && this.d.country(f)) || k.cc;
    if (!k.cc) return;
    if (near) { if (k.state !== 'near') await this.tell({ state: 'near', cc: k.cc, place: null, line: '', eta: null }); return; }
    if (hid) return;
    const since = this.last ? this.d.now() - this.last.at : Infinity, went = this.last?.place ? away(this.last.place, f) : Infinity;
    if (k.state === 'going' && (since < GAP || (went < STEP && since < STILL))) return;
    const round = (n: number) => Math.round(n * 1e5) / 1e5;
    await this.tell({ state: 'going', cc: k.cc, place: { lon: round(f.lon), lat: round(f.lat) }, line: ahead ? drawn(open(ahead.way, hide)) : '', eta: ahead ? Math.round(ahead.eta) : null });
  }
  // They are where they wanted to be
  async there() {
    const k = this.k;
    if (!k || k.ending || k.state === 'there') return;
    if (!k.cc && !(k.goal && (k.cc = this.d.country(k.goal) ?? ''))) return this.end();
    await this.tell({ state: 'there', cc: k.cc, place: null, line: '', eta: null });
  }

  private async tell(said: TripSaid) {
    const k = this.k!;
    if (said.state !== 'going') this.news = said;
    this.last = { at: this.d.now(), place: said.place };
    if (said.state !== k.state) await this.keep({ ...k, state: said.state });
    await this.send(said);
  }
  private async send(said = this.news): Promise<void> {
    const k = this.k;
    if (!k || !said || this.busy) return;
    this.wake?.();
    this.busy = true;
    try {
      const { watching, until } = await this.d.say(k.link.key, said);
      if (this.k?.link !== k.link || this.k.ending) return;
      if (this.news === said) this.news = null;
      if (said.state === 'there') return await this.over(); // the page says so for a while longer
      this.k.link.until = until;
      this.show({ cut: false, on: { ...this.s.on!, until, watching } });
    } catch (e) {
      if (this.k?.link !== k.link) return;
      if ((e as { status?: number }).status === 404) return await this.over(); // ended on another phone, or by a break
      this.last = null; // the next place goes at once
      this.show({ cut: true });
    } finally { this.busy = false; }
    // a place gets old, so only what has to arrive is tried again
    if (this.news) this.wake = this.d.later(this.s.cut ? AGAIN : 0, () => void this.send());
  }

  async end() {
    const k = this.k;
    if (!k || k.ending) return;
    this.news = null;
    await this.keep({ ...k, ending: true }, { cut: false });
    await Promise.all([this.finish(), this.d.stop().catch(() => undefined)]); // the server hears of it at once: Android may take its time
    if (this.k && !this.k.ending) await this.d.begin().catch(() => undefined); // a new link was made meanwhile
  }
  private async finish() {
    const k = this.k;
    if (!k?.ending) return;
    this.wake?.();
    try { await this.d.end(k.link.key); } catch (e) {
      if (this.k !== k) return;
      if ((e as { status?: number }).status !== 404 && k.link.until > this.d.now()) { this.show({ cut: true }); this.wake = this.d.later(AGAIN, () => void this.finish()); return; }
    }
    if (this.k?.link === k.link) await this.over();
  }
  private async over() {
    this.wake?.(); this.last = null; this.news = null;
    await this.keep(null, { cut: false });
    await this.d.stop().catch(() => undefined);
  }
  // Signed out: our server ends the link by itself then. Said here too, for when it cannot hear of the sign-out
  forget() { if (this.k) void this.d.end(this.k.link.key).catch(() => undefined); return this.over(); }
}
