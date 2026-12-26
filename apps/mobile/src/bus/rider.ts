// The app's one Rider, wired to this phone, and who is waited for
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { LonLat, Ride, Riding } from '@zia/shared';
import { paused } from '../family/say';
import { closed } from '../family/closedStore';
import { BACKGROUND } from '../background';
import { family } from '../family/store';
import { news, Rider, way, type Waiting } from './ride';
import { load, save } from './disk';
import { bus } from './store';

// Zia is closed, in a build that goes on then (bus/pocketStore.ts)
export const inPocket = () => BACKGROUND && AppState.currentState !== 'active';

export const rider = new Rider({
  times: (cc, stops) => bus.timesOf(cc, stops),
  say: (r) => { family.ride(r); if (inPocket()) void closed.ride(r).catch(() => undefined); },
  now: Date.now,
  later: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
});

// The ride that is going on, for the next run of this app. Never more than the one
let noted = '';
rider.subscribe(() => {
  const { ride } = rider.get();
  const now = ride ? `${ride.on}:${ride.next}` : '';
  if (now !== noted) { noted = now; void save('ride', ride ? JSON.stringify(ride) : '').catch(() => undefined); }
});
export async function lastRide(): Promise<Ride | null> {
  try { return JSON.parse((await load('ride')) || 'null') as Ride | null; } catch { return null; }
}

// The names and the line of a ride: the stops and routes of its country, if they are not here yet
export function wayOf(r: Ride) {
  const s = bus.get();
  return s.cc === r.cc && s.routes ? way(s.routes, s.stops, r, r.from) : null;
}
export const fetchWay = async (cc: string, at?: LonLat | null) => { if (at) bus.around(at); await bus.open(cc); await bus.route(); };

export type Arrived = { person: string; name: string; avatar: string | null; ride: Riding | null };
let waiting: Waiting = {};
let arrived: Arrived[] = [];
const listeners = new Set<() => void>();
const tell = () => { for (const f of listeners) f(); };
export const arrivals = {
  subscribe: (f: () => void) => { listeners.add(f); return () => void listeners.delete(f); },
  waiting: () => waiting,
  get: () => arrived,
  wait(person: string, on: number) { waiting = { ...waiting }; if (waiting[person] === on) delete waiting[person]; else waiting[person] = on; tell(); },
  close(a: Arrived) { arrived = arrived.filter((x) => x !== a); tell(); },
};
export const useRider = () => useSyncExternalStore(rider.subscribe, rider.get, rider.get);
export const useWaiting = () => useSyncExternalStore(arrivals.subscribe, arrivals.waiting, arrivals.waiting);
export const useArrivals = () => useSyncExternalStore(arrivals.subscribe, arrivals.get, arrivals.get);

// Runs while someone is signed in
export function startRides() {
  // The room may know a ride that began on this phone before the app was closed. One from another phone of the same
  // person is not picked up: that phone follows it.
  let begun: number | null = null;
  void lastRide().then((r) => { begun ??= r?.on ?? null; look(); });
  function look() {
    const { me, here, ready, people } = family.get();
    if (here) rider.moved(here);
    const all = Object.values(people).flat();
    const mine = all.filter((p) => p.id === me);
    const { ride } = rider.get();
    // the ride goes where the place goes: with nobody to see it, it is over
    if (ride && ready && mine.length && !mine.some((p) => p.sharing && !paused(p, Date.now()))) rider.stop();
    else {
      const r = mine.find((p) => p.ride)?.ride;
      if (r?.on === begun) rider.heard(r, wayOf);
    }
    const once = [...new Map([...all].sort((a, b) => (a.ride?.at ?? 0) - (b.ride?.at ?? 0)).map((p) => [p.id, p])).values()]; // in two families: the one with the ride
    const old = news(waiting, once);
    if (!old.length) return;
    waiting = { ...waiting };
    for (const n of old) {
      const p = all.find((q) => q.id === n.person)!;
      delete waiting[n.person];
      arrived = [...arrived, { person: p.id, name: p.displayName ?? 'Someone', avatar: p.avatar, ride: n.ride }];
    }
    tell();
  }
  let last = family.get();
  const offFamily = family.subscribe(() => { if (family.get() !== last) { last = family.get(); look(); } });
  const offBus = bus.subscribe(() => { const { ride, way: w } = rider.get(); if (ride && !w && bus.get().routes) rider.know(wayOf(ride)); });
  // a ride from before the app was closed needs its route
  const offRider = rider.subscribe(() => {
    const { ride, way: w } = rider.get();
    if (ride) begun = ride.on;
    if (ride && !w && !bus.get().routes && !bus.get().routesFailed) void fetchWay(ride.cc, family.get().here);
  });
  const sub = AppState.addEventListener('change', (s) => rider.wake(s === 'active'));
  return () => { offFamily(); offBus(); offRider(); sub.remove(); waiting = {}; arrived = []; if (!inPocket()) rider.forget(); }; // swiped away is not signed out
}
