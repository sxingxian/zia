// The app's one Share, wired to this phone
import { useSyncExternalStore } from 'react';
import { AppState, Platform, Share as Send } from 'react-native';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import type { TripLink, TripTold } from '@zia/shared';
import { api } from '../api';
import { bus } from '../bus/store';
import { avatarOf, isPhoto } from '../family/avatars';
import { letGo, whenFreed } from '../family/service';
import { family } from '../family/store';
import { countryAt } from '../maps/countries';
import { rideOf, timeLeft } from '../roads/rides';
import { trip } from '../roads/store';
import { part } from '../roads/way';
import { TRIAL } from '../trial';
import { around } from './hide';
import { Share, type Ahead, type Fix } from './share';

export const TRIP_TASK = 'zia.trip';
const KEY = 'zia.trip', native = Platform.OS !== 'web';
const LOCKED_TOO = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const by = (key: string) => ({ as: { authorization: `Bearer ${key}`, 'x-zia-client': 'native' }, wait: 10_000 });
const follow = async () => {
  if (!native) return;
  await Location.startLocationUpdatesAsync(TRIP_TASK, {
    accuracy: Location.Accuracy.High, timeInterval: 10_000, distanceInterval: 0, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
    foregroundService: { notificationTitle: 'You are sharing your trip', notificationBody: 'Whoever has the link sees where you are. Open Zia to stop.', notificationColor: '#0F8F78' },
  });
};

export const share: Share = new Share({
  load: async () => { const text = native ? await SecureStore.getItemAsync(KEY, LOCKED_TOO) : sessionStorage.getItem(KEY); return text ? JSON.parse(text) : null; },
  save: async (k) => {
    if (!native) return k ? sessionStorage.setItem(KEY, JSON.stringify(k)) : sessionStorage.removeItem(KEY);
    await (k ? SecureStore.setItemAsync(KEY, JSON.stringify(k), LOCKED_TOO) : SecureStore.deleteItemAsync(KEY, LOCKED_TOO));
  },
  start: (body) => api<TripLink>('/trips', { body }),
  say: (key, body) => api<TripTold>('/trips/at', { body, ...by(key) }),
  end: (key) => api('/trips/end', { body: {}, ...by(key) }),
  allowed: async () => TRIAL || (await Location.requestForegroundPermissionsAsync()).granted,
  begin: async () => { family.need(true, 'trip'); await follow(); },
  stop: async () => { family.need(false, 'trip'); if (native) await letGo(TRIP_TASK); },
  country: (p) => countryAt(p)?.code,
  now: Date.now,
  later: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
});
whenFreed(TRIP_TASK, () => { if (share.get().on) void follow().catch(() => undefined); });

// What is left of the way, as Zia shows it
function ahead(): Ahead | undefined {
  const { goal, along, leg } = trip.get(), way = trip.way, now = Date.now();
  if (!goal || !way) return undefined;
  const r = leg % 2 ? undefined : rideOf(way, leg), { seconds } = timeLeft(way, along, leg, r && !r.train ? bus.get().times[r.stops[0]!.code]?.lines : undefined, now);
  return { way: part(way, along, way.metres).slice(1), eta: now + seconds * 1000, ...(goal.person && { hide: around(goal, goal.person) }) };
}
export const moved = (f: Fix) => share.at(f, share.routed ? ahead() : undefined);

// A link for the trip that is on, or for wherever this person goes next. Then the phone asks whom to send it to.
export async function makeLink() {
  const { me, spaces, people } = family.get(), { goal, going } = trip.get();
  const mine = Object.values(people).flat().find((p) => p.id === me);
  if (!me || !mine) throw new Error('Can’t reach Zia. Check your connection.');
  const to = going ? goal : null, way = to && ahead();
  const plan = {
    avatar: avatarOf({ id: me, avatar: mine.avatar && isPhoto(mine.avatar) ? null : mine.avatar }), // a face does not go to people outside
    home: to?.name === 'Home', goal: to && { lon: to.lon, lat: to.lat }, routed: !!to,
    hide: spaces.flatMap((s) => (s.home && !s.ends ? [around(s.home, s.id)] : [])),
  };
  const url = await share.start(me, plan, way ? Math.round(way.eta) : null);
  const at = trip.get().here ?? family.get().here;
  if (at) void moved(at);
  return url;
}
export const sendLink = (url: string) => Send.share({ message: `Follow my trip, live: ${url}` }).then(() => undefined, () => undefined);

// Runs while someone is signed in
export function startTrips(me: string) {
  void share.open(me);
  let to = trip.get().goal;
  const offTrip = trip.subscribe(() => {
    const { goal, there } = trip.get();
    if (!share.routed) { to = goal; return; }
    if (there) return void share.there();
    // ended, or on the way to somewhere else. Changing the way closes the old one first, so look again after that
    setTimeout(() => { const now = trip.get(); if (share.routed && !now.there && (!now.goal || !to || (now.goal.person ?? now.goal.name) !== (to.person ?? to.name))) void share.end(); to = now.goal; }, 0);
  });
  // A phone tells by itself (tasks.ts). A browser cannot, and in the trial build the family's places are pretend ones
  const tick = !native || TRIAL ? setInterval(() => { const at = trip.get().here ?? family.get().here; if (share.get().on && at) void moved(at); }, 5_000) : undefined;
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void share.open(me); });
  return () => { offTrip(); clearInterval(tick); sub.remove(); };
}

export const useShare = () => useSyncExternalStore(share.subscribe, share.get, share.get);
