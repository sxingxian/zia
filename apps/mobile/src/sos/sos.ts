// The SOS of the person who holds this phone, from the press to "I'm safe". It lives on this phone first: it is written
// down before anything is sent, sent by every way there is, and tried again until the family's room has it. Everything it
// touches comes in through Deps, so it is tested without a phone (test/sos.test.ts).
import { SOS_MS, type Fix, type Pass, type Said, type Sos, type AlarmSound, type SosAct, type Told } from '@zia/shared';

export type Mine = {
  me: string; id: string; at: number;
  sent: boolean; // the family's room has it
  ending: boolean; // "I'm safe" was pressed, and the family has to hear that too
  passes: { space: string; pass?: Pass }[]; // to go on saying where this phone is while Zia is behind other apps
};
// offline: no net. alone: not in a family. server: it answered, but not with yes
export type Trouble = 'offline' | 'alone' | 'server' | null;
export type OwnState = { ready: boolean; mine: Mine | null; trouble: Trouble; over: { by: string | null; at: number } | null };
export type OwnDeps = {
  load(): Promise<Mine | null>;
  save(m: Mine | null): Promise<void>;
  newId(): string;
  place(): Promise<Fix | null>; // what the phone knows now, within a second
  post(act: SosAct): Promise<unknown>; // throws { status, code }; status 0: no net
  say(act: SosAct): void; // over the live lines that are open
  spaces(): Promise<string[]>;
  newPass(space: string): Promise<Pass>;
  send(pass: string, said: Said): Promise<Told | null>; // null: the pass has ended
  begin(): Promise<void>; // the phone goes on telling Zia where it is, whatever is in front
  end(): Promise<void>;
  buzz(): void;
  now(): number;
  later(ms: number, f: () => void): () => void;
};

const WAITS = [1_000, 2_000, 3_000, 5_000, 5_000, 10_000]; // then every 15 seconds
const SETTLED = 10_000;

export class Own {
  private s: OwnState = { ready: false, mine: null, trouble: null, over: null };
  private listeners = new Set<() => void>();
  private me: string | null = null;
  private busy: Promise<void> | null = null;
  private wake?: () => void;
  private tries = 0;
  private last: { id: string; at: number } | null = null; // the one that ended last here

  constructor(private d: OwnDeps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private set(p: Partial<OwnState>) { this.s = { ...this.s, ...p }; for (const f of this.listeners) f(); }
  // First on the screen and then on the disk: a disk that fails must not stop an SOS
  private async keep(mine: Mine | null, p: Partial<OwnState> = {}) {
    this.set({ mine, ...p });
    await this.d.save(mine).catch((e) => console.warn('sos: not written down', (e as Error).message));
  }

  // Signed in, or started again: an SOS that was on is still on
  async open(me: string) {
    this.me = me;
    if (this.s.mine?.me !== me) await this.wakeUp();
    this.set({ ready: true });
    if (this.s.mine) { if (!this.s.mine.ending) this.follow(); void this.go(); }
  }
  private async wakeUp() {
    const m = await this.d.load().catch(() => null);
    if (this.s.mine) return; // pressed while the disk was being read
    if (m && ((this.me && m.me !== this.me) || this.d.now() - m.at > SOS_MS)) { await this.keep(null); await this.stop(); } else this.set({ mine: m });
  }
  private follow() { void this.d.begin().catch((e) => console.warn('sos: no place while closed', (e as Error).message)); }
  private stop() { return this.d.end().catch(() => undefined); }

  // The press
  async start() {
    if (!this.me || (this.s.mine && !this.s.mine.ending)) return;
    this.tries = 0;
    // written down without waiting for it: sending is what counts
    void this.keep({ me: this.me, id: this.d.newId(), at: this.d.now(), sent: false, ending: false, passes: [] }, { trouble: null, over: null });
    this.follow();
    await this.go();
  }
  // "I'm safe", or "Stop the SOS" before it got through. It may have got through without an answer, so the end is always sent.
  async end() {
    const m = this.s.mine;
    if (!m || m.ending) return;
    this.tries = 0;
    void this.keep({ ...m, ending: true }, { trouble: null });
    void this.stop();
    await this.go();
  }
  dismiss() { this.set({ over: null }); }
  // Signed out
  async forget() {
    this.me = null; this.last = null;
    this.wake?.();
    await this.stop();
    await this.keep(null, { trouble: null, over: null });
  }

  // Send what is not known to have arrived. One at a time, so that an end never overtakes its start.
  go(): Promise<void> {
    this.wake?.();
    return (this.busy ??= this.run().finally(() => { this.busy = null; }));
  }
  private async run() {
    for (;;) {
      const m = this.s.mine;
      if (!m || (m.sent && !m.ending)) return;
      const act: SosAct = m.ending ? { do: 'end', id: m.id } : { do: 'start', id: m.id, practice: false, place: await this.d.place().catch(() => null) };
      this.d.say(act);
      let failed: { status?: number; code?: string } | null = null;
      try { await this.d.post(act); } catch (e) { failed = e as { status?: number; code?: string }; }
      const now = this.s.mine;
      if (now?.id !== m.id) { if (now) continue; return; }
      if (m.ending) {
        // "that one is over", or it never arrived: both are the end of it
        if (!failed || failed.code === 'sos_over' || failed.code === 'no_family') return this.finish(null);
      } else {
        if (!failed) { await this.arrived(); continue; }
        if (now.sent || now.ending) continue; // heard over the live line, or pressed while this was on its way
        if (failed.code === 'no_family') return this.set({ trouble: 'alone' });
      }
      this.set({ trouble: failed!.status ? 'server' : 'offline' });
      this.wake = this.d.later(WAITS[this.tries++] ?? 15_000, () => void this.go());
      return;
    }
  }

  private async arrived() {
    const m = this.s.mine;
    if (!m || m.sent) return;
    if (!m.ending) this.d.buzz();
    this.wake?.();
    await this.keep({ ...m, sent: true }, { trouble: null });
    void this.renew();
  }
  private async renew() {
    const id = this.s.mine?.id;
    const spaces = await this.d.spaces().catch(() => []);
    const passes = await Promise.all(spaces.map(async (space) => ({ space, pass: await this.d.newPass(space).catch(() => undefined) })));
    const m = this.s.mine;
    if (passes.length && m && m.id === id) await this.keep({ ...m, passes });
  }
  // over: someone else ended it, or it ran out
  private async finish(over: OwnState['over']) {
    const m = this.s.mine;
    if (!m) return;
    this.last = { id: m.id, at: this.d.now() };
    this.wake?.();
    await this.keep(null, { trouble: null, over });
    await this.stop();
  }

  // What the family's rooms say about this person's own SOS. One started on another phone of theirs is taken over.
  async heard(all: Sos[]) {
    if (!this.me || !this.s.ready) return;
    const on = all.find((s) => s.ended === null && !s.practice), m = this.s.mine;
    if (m && !m.ending) {
      const same = all.filter((s) => s.id === m.id);
      if (on) { if (on.id !== m.id) await this.keep({ ...m, id: on.id, at: on.at }); await this.arrived(); } // one at a time: theirs, not ours
      else if (same.length) await this.finish({ by: same[0]!.by, at: same[0]!.ended! });
    } else if (on && !m) {
      if (on.id === this.last?.id && this.d.now() - this.last.at < SETTLED) return; // the news of the end is on its way
      const again = on.id === this.last?.id; // a start that arrived after its end
      await this.keep({ me: this.me, id: on.id, at: on.at, sent: true, ending: again, passes: [] }, { over: null });
      if (again) void this.go(); else { this.follow(); void this.renew(); }
    }
  }

  // The phone says where it is while Zia is behind other apps. No clock runs then, so this is also when to try again.
  async moved(fix: Fix) {
    if (!this.s.mine) await this.wakeUp();
    if (!this.s.mine) return this.stop();
    await this.go();
    let m = this.s.mine;
    if (!m?.sent || m.ending) return;
    if (!m.passes.some((p) => p.pass)) { await this.renew(); m = this.s.mine; }
    if (!m) return;
    const told = await Promise.all(m.passes.map(({ pass }) => (pass ? this.d.send(pass.pass, fix).catch(() => undefined) : undefined)));
    if (this.s.mine?.id !== m.id) return;
    if (told.length && told.every((t) => t && !t.sos)) return this.finish({ by: null, at: this.d.now() }); // each family says it is over
    if (told.some((t) => t === null)) await this.keep({ ...this.s.mine, passes: m.passes.filter((_, i) => told[i] !== null) });
  }
}

// Someone else's SOS that is on, the newest first; or one that ended and was not put away yet
export type Alarm<P> = { person: P; space: string; sos: Sos };
export function alarms<P extends { id: string; sos?: Sos }>(people: Record<string, P[]>, me: string | null, done: string[] = []): Alarm<P>[] {
  const all = Object.entries(people).flatMap(([space, list]) => list.flatMap((p) => (p.sos && p.id !== me && !p.sos.practice && !(p.sos.ended && done.includes(p.sos.id)) ? [{ person: p, space, sos: p.sos }] : [])));
  return all.sort((a, b) => Number(!!a.sos.ended) - Number(!!b.sos.ended) || b.sos.at - a.sos.at).filter((a, i, l) => l.findIndex((x) => x.sos.id === a.sos.id) === i);
}

// The practice of someone else that this person has not answered yet
export function practices<P extends { id: string; alarmsOff: boolean; sos?: Sos }>(people: Record<string, P[]>, me: string | null): Alarm<P>[] {
  return Object.entries(people).flatMap(([space, list]) => list.flatMap((p) =>
    (p.sos?.practice && p.sos.ended === null && p.id !== me && me && p.sos.answers[me]?.state !== 'seen' && !quiet(list, me) ? [{ person: p, space, sos: p.sos }] : [])));
}
// A guardian lets no SOS ring for this child
export const quiet = (list: { id: string; alarmsOff: boolean }[] | undefined, me: string | null) => !!list?.find((p) => p.id === me)?.alarmsOff;

// Everyone in this person's families, once
export function relatives<P extends { id: string }>(people: Record<string, P[]>, me: string | null): P[] {
  return [...new Map(Object.values(people).flat().filter((p) => p.id !== me).map((p) => [p.id, p])).values()];
}
// What would happen on their phone if someone needed help now
export function ringing(p: { alarm: AlarmSound | null; alarmsOff: boolean }): { note: string; tone: 'good' | 'half' | 'bad' | 'none' } {
  if (p.alarmsOff) return { note: 'A guardian turned the alarm off', tone: 'none' };
  if (p.alarm === 'loud') return { note: 'Rings, even on silent', tone: 'good' };
  if (p.alarm === 'sound') return { note: 'Rings, but not on silent', tone: 'half' };
  return { note: p.alarm ? 'Notifications are off' : 'Not on a phone yet', tone: 'bad' };
}

// How far everyone is with this person's SOS, over all their families: the best that is known of each
const RANK = { none: 0, sent: 1, seen: 2, coming: 3 } as const;
export type State = keyof typeof RANK;
export function answered<P extends { id: string; sos?: Sos }>(people: Record<string, P[]>, me: string | null, id: string): { person: P; state: State }[] {
  const best = new Map<string, { person: P; state: State }>();
  for (const list of Object.values(people)) {
    const s = list.find((p) => p.id === me)?.sos;
    for (const p of list) {
      if (p.id === me) continue;
      const state: State = (s?.id === id && s.answers[p.id]?.state) || 'none', was = best.get(p.id);
      if (!was || RANK[state] > RANK[was.state]) best.set(p.id, { person: p, state });
    }
  }
  return [...best.values()].sort((a, b) => RANK[b.state] - RANK[a.state]);
}

// The text message for when there is no net
export function message(at: { lon: number; lat: number } | null, time: string) {
  if (!at) return `I need help. (${time})`;
  const [lat, lon] = [at.lat.toFixed(5), at.lon.toFixed(5)];
  return `I need help. I am here: ${lat}, ${lon} (${time})\nhttps://maps.google.com/?q=${lat},${lon}`;
}

// Opens the phone's messages with it filled in: the last tap is always the person's
export const texting = (ios: boolean, to: string[], text: string) =>
  `sms:${ios ? (to.length ? `/open?addresses=${to.join(',')}&` : '&') : `${to.join(';')}?`}body=${encodeURIComponent(text)}`;

// How long the button has been held. A phone busy with the map can stop for seconds and learn only then that the finger has
// left, so a gap counts as a moment, not as holding; the times of the touches themselves decide when it is let go.
export const HOLD = 1_000;
export class Hold {
  private last: number | null = null;
  private sum = 0;
  constructor(private down: number) {}
  /** Every picture drawn while it is held: 0 to 1, and 1 is enough */
  step(now: number) {
    if (this.last !== null) this.sum += Math.min(100, Math.max(0, now - this.last));
    this.last = now;
    return Math.min(1, this.sum / HOLD);
  }
  /** Let go: was it a whole second? */
  enough(up: number) { return up - this.down >= HOLD; }
}
