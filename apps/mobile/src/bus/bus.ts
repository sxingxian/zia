// Buses on this phone: the stops of a country, the times at the stops being looked at, and the saved stops.
// Everything it touches (network, storage, clock) comes in through Deps, so it is tested in Node (test/bus.test.ts).
import { BUS_STOPS_AT_ONCE, type BusLine, type BusStop, type BusTimes } from '@zia/shared';

export type Deps = {
  api<T>(path: string): Promise<T>;
  load(name: string): Promise<string | null>;
  save(name: string, text: string): Promise<void>;
  now(): number;
  later(ms: number, f: () => void): () => void; // returns how to cancel
};
export type Times = { lines: BusLine[]; at: number }; // at: when they came
export type Snapshot = {
  cc: string | null;
  stops: BusStop[]; // of this country
  stopsFailed: string | null; // why there are none
  times: Record<string, Times>;
  failed: string | null; // why the last look at the times failed
  saved: string[]; // stop codes in this country
  picked: string | null; // the stop that is open
};

const WEEK = 7 * 86_400_000;
const EVERY = 20_000;
const why = (e: unknown) => (e as Error).message || 'Something went wrong.';

export class Bus {
  private s: Snapshot = { cc: null, stops: [], stopsFailed: null, times: {}, failed: null, saved: [], picked: null };
  private listeners = new Set<() => void>();
  private watched: string[] = [];
  private round = 0; // counts changes of what is watched; answers to an earlier question are kept but start nothing
  private cancel?: () => void;
  private awake = true;
  private opening?: Promise<void>;

  constructor(private d: Deps) {}

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  get = () => this.s;
  private set(p: Partial<Snapshot>) { this.s = { ...this.s, ...p }; for (const f of this.listeners) f(); }

  // The stops of a country: from this phone, and once a week afresh
  open(cc: string) {
    if (this.s.cc === cc && (this.opening || this.s.stops.length)) return this.opening ?? Promise.resolve();
    if (this.s.cc !== cc) this.set({ cc, stops: [], times: {}, saved: [], picked: null });
    this.set({ stopsFailed: null });
    const mine = this.read(cc).finally(() => { if (this.opening === mine) this.opening = undefined; });
    return (this.opening = mine);
  }
  private async read(cc: string) {
    const [kept, saved] = await Promise.all([this.json<{ at: number; stops: BusStop[] }>(`stops-${cc}`), this.json<string[]>(`saved-${cc}`)]);
    if (this.s.cc !== cc) return;
    this.set({ saved: Array.isArray(saved) ? saved : [], stops: kept?.stops ?? [] });
    if (kept?.stops && this.d.now() - kept.at < WEEK) return;
    try {
      const stops: BusStop[] = [];
      for (let page = 0; page < 100; page++) {
        const more = await this.d.api<BusStop[]>(`/bus/${cc}/stops/${page}`);
        if (!more.length) break;
        stops.push(...more);
      }
      if (this.s.cc !== cc || !stops.length) return;
      this.set({ stops });
      await this.d.save(`stops-${cc}`, JSON.stringify({ at: this.d.now(), stops })).catch(() => undefined); // full phone: ask again next time
    } catch (e) {
      if (this.s.cc === cc && !this.s.stops.length) this.set({ stopsFailed: why(e) }); // last week's stops are still good
    }
  }
  private async json<T>(name: string): Promise<T | null> {
    try { return JSON.parse((await this.d.load(name)) ?? 'null') as T | null; } catch { return null; }
  }

  // Keep the times of these stops fresh, until told otherwise
  watch(codes: string[]) {
    const want = codes.slice(0, BUS_STOPS_AT_ONCE);
    if (want.join() === this.watched.join()) return;
    this.watched = want;
    this.again();
  }
  // Nobody is looking while the app is in the background
  wake(on: boolean) { if (on !== this.awake) { this.awake = on; this.again(); } }
  again() {
    this.cancel?.();
    this.cancel = undefined;
    this.round++;
    this.set({ failed: null });
    void this.look(this.round);
  }
  private async look(round: number) {
    const { cc } = this.s;
    if (!cc || !this.watched.length || !this.awake) return;
    let failed: string | null = null;
    try {
      const got = await this.d.api<BusTimes>(`/bus/${cc}/times/${this.watched.join()}`);
      if (this.s.cc !== cc) return;
      const at = this.d.now();
      this.set({ times: { ...this.s.times, ...Object.fromEntries(Object.entries(got).map(([k, lines]) => [k, { lines, at }])) } });
    } catch (e) { failed = why(e); }
    if (round !== this.round) return;
    this.set({ failed });
    this.cancel = this.d.later(EVERY, () => void this.look(round));
  }

  pick(code: string | null) { this.set({ picked: code }); }

  save(code: string) {
    const { cc, saved } = this.s;
    if (!cc) return;
    const now = saved.includes(code) ? saved.filter((c) => c !== code) : [...saved, code];
    this.set({ saved: now });
    void this.d.save(`saved-${cc}`, JSON.stringify(now)).catch(() => undefined);
  }
}
