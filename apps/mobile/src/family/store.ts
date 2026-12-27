// The app's one Family, wired to this phone
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import { api, socket } from '../api';
import { countryAt } from '../maps/countries';
import { maps } from '../maps/maps';
import { shelf } from '../things/disk';
import { TRIAL, trialWatch } from '../trial';
import { Family, type Known } from './family';

export const family = new Family({
  api, socket,
  allowed: async (ask) => TRIAL || (await (ask ? Location.requestForegroundPermissionsAsync() : Location.getForegroundPermissionsAsync())).granted,
  watch: async (on) => {
    if (TRIAL) return trialWatch(on);
    const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 5_000, distanceInterval: 5 },
      ({ coords }) => on({ lon: coords.longitude, lat: coords.latitude, acc: coords.accuracy ?? 1_000, speed: coords.speed }));
    return () => sub.remove();
  },
  battery: async () => { const n = await Battery.getBatteryLevelAsync(); return n >= 0 && n <= 1 ? Math.round(n * 100) : null; },
  now: Date.now,
  later: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
  load: async () => { const text = await shelf.load('families'); return text ? (JSON.parse(text) as Known) : null; },
  save: (k) => shelf.save('families', k && JSON.stringify(k)),
});

// Runs while someone is signed in and the app is in front. In the background nothing is read or sent.
export function startFamily(me: string) {
  const go = (state: string) => { if (state === 'active') void family.start(me); else if (state === 'background' || Platform.OS === 'web') family.stop(); };
  go(AppState.currentState ?? 'active');
  const sub = AppState.addEventListener('change', go);
  const net = Network.addNetworkStateListener((n) => { if (n.isConnected && n.isInternetReachable !== false) family.nudge(); });
  let was = '';
  const off = family.subscribe(() => {
    const { ready, people } = family.get();
    const codes = Object.values(people).flat().flatMap((p) => (p.place ? [countryAt(p.place)?.code ?? ''] : [])).filter(Boolean).sort().join();
    // someone without a place now may still be there, so an empty list changes nothing
    if (ready && codes && codes !== was) { was = codes; void maps.family(codes.split(',')); }
  });
  return () => { sub.remove(); net.remove(); off(); family.stop(true); };
}

export const useFamily = () => useSyncExternalStore(family.subscribe, family.get, family.get);

// The time, looked at again every half minute (or as often as needed), for "4 min ago"
export function useNow(every = 30_000) {
  const [now, set] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => set(Date.now()), every); return () => clearInterval(t); }, [every]);
  return now;
}
