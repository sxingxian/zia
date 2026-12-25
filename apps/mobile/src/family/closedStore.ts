// The app's one Closed, wired to this phone. index.js loads this file first, because the phone starts Zia without
// any screen when it has a new position.
import { useSyncExternalStore } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import type { Pass } from '@zia/shared';
import { api, sendHere } from '../api';
import { BACKGROUND } from '../background';
import { TRIAL } from '../trial';
import { Closed, EVERY, type Notice, type Saved, type Sharing } from './closed';
import type { Family } from './family';

const TASK = 'zia.here';
const KEY = 'zia.here';
// The phone is locked most of the time when this is read
const LOCKED_TOO = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const closed = new Closed({
  load: async () => { const text = await SecureStore.getItemAsync(KEY, LOCKED_TOO); return text ? (JSON.parse(text) as Saved) : null; },
  save: (s) => (s ? SecureStore.setItemAsync(KEY, JSON.stringify(s), LOCKED_TOO) : SecureStore.deleteItemAsync(KEY, LOCKED_TOO)),
  newPass: (space) => api<Pass>(`/spaces/${space}/pass`, { body: {} }),
  send: sendHere,
  allowed: async () => (await Location.getForegroundPermissionsAsync()).granted && (await Location.getBackgroundPermissionsAsync()).granted,
  begin: (n: Notice) => Location.startLocationUpdatesAsync(TASK, {
    // Cell towers and Wi-Fi: about a street, and easy on the battery. An emulator has neither, so the trial uses satellites
    accuracy: TRIAL ? Location.Accuracy.High : Location.Accuracy.Balanced,
    timeInterval: EVERY,
    distanceInterval: 0, // or a phone that lies still would say nothing (Expo asks for 100 m otherwise)
    deferredUpdatesInterval: EVERY - 10_000, // a little less, or a position that comes a moment early waits for the next one
    pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true, // iPhone
    foregroundService: { notificationTitle: n.title, notificationBody: n.body }, // Android
  }),
  end: async () => { if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK); },
  battery: async () => { const n = await Battery.getBatteryLevelAsync(); return n >= 0 && n <= 1 ? Math.round(n * 100) : null; },
  now: Date.now,
});

if (BACKGROUND) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
    const at = data?.locations?.at(-1);
    // while Zia is open its live line says where this phone is
    if (error || !at || AppState.currentState === 'active') return;
    const { longitude: lon, latitude: lat, accuracy, speed } = at.coords;
    await closed.report({ lon, lat, acc: accuracy ?? 1_000, speed }).catch(() => undefined);
  });
}

// Keeps it in line with the family's rules while Zia is open. Returns how to stop that; the sharing goes on.
export function startClosed(me: string, family: Family) {
  if (!BACKGROUND) return () => undefined;
  let was = '';
  let retry: ReturnType<typeof setTimeout> | undefined;
  const go = (again = false) => {
    const { ready, me: known, spaces, people } = family.get();
    if (!ready || known !== me || AppState.currentState !== 'active') return;
    const shared = spaces.flatMap((s): Sharing[] => { const p = people[s.id]?.find((q) => q.id === me); return p?.sharing ? [{ id: s.id, name: s.name, me: p, people: people[s.id]! }] : []; });
    const text = JSON.stringify([closed.get().on, shared.map((s) => [s.id, s.name, (s.me.pausedUntil ?? 0) > Date.now() && s.me.pausedUntil, s.me.pauseLocked, s.people.map((p) => [p.displayName, p.role])])]);
    if (!again && text === was) return;
    was = text;
    clearTimeout(retry);
    const soon = () => { clearTimeout(retry); retry = setTimeout(() => go(true), 60_000); };
    closed.arrange(me, shared).then((ok) => { if (!ok) soon(); }).catch((e) => { console.warn('closed:', (e as Error).message); soon(); });
  };
  go();
  const offs = [family.subscribe(go), closed.subscribe(go)];
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') go(true); }); // back from the phone's settings
  return () => { clearTimeout(retry); sub.remove(); for (const off of offs) off(); };
}

export const forgetClosed = async () => { if (BACKGROUND) await closed.forget().catch((e) => console.warn('closed:', (e as Error).message)); };

// The phone's own questions, after ours. False: it is set to less than "all the time".
export async function askPhone() {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return false;
  if (!(await Location.requestBackgroundPermissionsAsync()).granted) return false;
  // so that the notice can be seen. Sharing works without it, and Android then lists Zia among the active apps
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
  return true;
}

export const useClosed = () => useSyncExternalStore(closed.subscribe, closed.get, closed.get);
