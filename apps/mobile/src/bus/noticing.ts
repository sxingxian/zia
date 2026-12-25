// The app's one Noticer, wired to this phone, and what this person chose about bus rides.
// The choices stay on this phone; a guardian's choice for a child comes with the members of the family.
import { useSyncExternalStore } from 'react';
import { BUS_COUNTRIES, BUS_PLANNED } from '@zia/shared';
import type { Person } from '../family/family';
import { paused } from '../family/say';
import { family } from '../family/store';
import { countryAt } from '../maps/countries';
import { load, save } from './disk';
import { Noticer, type Found } from './notice';
import { nearHome } from './ride';
import { arrivals, fetchWay, rider } from './rider';
import { bus } from './store';

export type Choices = { notice: boolean; ask: boolean; tell: string[] }; // tell: whose arrivals to always tell about
export type Noticed = { choices: Choices; ready: boolean; found: Found | null; began: Found | null }; // began: shared without asking
const NONE: Choices = { notice: true, ask: true, tell: [] };

let s: Noticed = { choices: NONE, ready: false, found: null, began: null };
const listeners = new Set<() => void>();
const set = (p: Partial<Noticed>) => { s = { ...s, ...p }; for (const f of listeners) f(); };
const subscribe = (f: () => void) => { listeners.add(f); return () => void listeners.delete(f); };
export const useNoticed = () => useSyncExternalStore(subscribe, () => s, () => s);

// This person in the families that see where they are
const seenBy = () => { const { me, people } = family.get(); return Object.values(people).flat().filter((p) => p.id === me && p.sharing && !paused(p, Date.now())); };
export const guarded = (mine: Person[]) => mine.some((p) => p.role === 'child' && p.shareRides);

let fetched = 0;
const noticer = new Noticer({
  data: (here) => {
    const cc = countryAt(here)?.code;
    if (!cc || !(BUS_COUNTRIES.includes(cc) || BUS_PLANNED.includes(cc))) return null;
    const b = bus.get();
    // not while someone looks at a stop in another country
    if (Date.now() - fetched > 60_000 && (b.cc === cc || !b.picked)) { fetched = Date.now(); void fetchWay(cc, here).catch(() => undefined); }
    return b.cc === cc && !b.off && b.stops.length && b.routes ? { cc, stops: b.stops, routes: b.routes } : null;
  },
  times: (cc, stops) => bus.timesOf(cc, stops),
  now: Date.now,
});

function begin(f: Found, off: string | null) {
  rider.start({ cc: f.cc, no: f.way.no, from: f.way.stops[0]!.code, off, on: f.on }, f.way);
}
const home = () => family.get().spaces.find((x) => x.home)?.home ?? null;
const choose = (p: Partial<Choices>) => {
  const choices = { ...s.choices, ...p };
  set({ choices });
  const { me } = family.get();
  if (me && s.ready) void save(`choices-${me}`, JSON.stringify(choices)).catch(() => undefined);
};
export const noticing = {
  choose,
  // the yes, with where they get off. `always`: do not ask again
  yes(f: Found, off: string | null = nearHome(f.way, home()), always = false) { if (always) choose({ ask: false }); begin(f, off); },
  no() { set({ began: null }); noticer.no(); if (rider.get().ride) rider.stop(); }, // also "I got off"
  seen() { set({ began: null }); },
};

// Runs while someone is signed in
export function startNoticing(me: string) {
  let gone = false;
  void load(`choices-${me}`).catch(() => null).then((t) => {
    if (gone) return;
    let kept: Partial<Choices> = {};
    try { kept = JSON.parse(t ?? '{}') as Partial<Choices>; } catch { /* as if nothing was chosen */ }
    set({ ready: true, choices: { notice: kept.notice !== false, ask: kept.ask !== false, tell: Array.isArray(kept.tell) ? kept.tell : [] } });
  });
  const told = new Set<string>(); // rides waited for already: "Don't tell me" holds
  let last: unknown;
  function look() {
    const { here, people } = family.get();
    for (const p of Object.values(people).flat()) {
      if (!p.ride || p.ride.done || !s.choices.tell.includes(p.id) || told.has(`${p.id}:${p.ride.on}`)) continue;
      told.add(`${p.id}:${p.ride.on}`);
      if (arrivals.waiting()[p.id] !== p.ride.on) arrivals.wait(p.id, p.ride.on);
    }
    const mine = seenBy();
    if (!s.ready || rider.get().ride || !mine.length || !(s.choices.notice || guarded(mine))) return noticer.drop(); // also forgets where they were
    if (here && here !== last) noticer.moved(here);
    last = here;
  }
  const changed = () => {
    const f = noticer.get();
    if (!f || !(guarded(seenBy()) || !s.choices.ask)) return set({ found: f });
    if (!f.sure) return set({ found: f.open ? f : null }); // it may get surer; if not, only they know
    set({ found: null, began: f });
    noticing.yes(f);
  };
  const offFamily = family.subscribe(look);
  const offFound = noticer.subscribe(changed);
  const offRider = rider.subscribe(() => { if (rider.get().ride) noticer.drop(); else if (s.began) set({ began: null }); });
  const timer = setInterval(() => noticer.check(), 30_000);
  return () => { gone = true; offFamily(); offFound(); offRider(); clearInterval(timer); noticer.forget(); s = { choices: NONE, ready: false, found: null, began: null }; };
}
