// The app's one SOS, wired to this phone, and the answers to someone else's.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, Platform, Vibration } from 'react-native';
import * as Battery from 'expo-battery';
import * as Crypto from 'expo-crypto';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import type { Fix, Pass, SosAct, Space } from '@zia/shared';
import { api, sendHere } from '../api';
import { load, save } from '../bus/disk';
import type { Here, Person } from '../family/family';
import { letGo, whenFreed } from '../family/service';
import { families, inFamilies } from '../events/events';
import { family, useFamily } from '../family/store';
import { countryAt } from '../maps/countries';
import { useMapsHere } from '../maps/maps';
import { TRIAL } from '../trial';
import { where } from './numbers';
import { startPush, stopPush } from './push';
import { alarms, Own, practices, relatives, type Alarm, type Mine } from './sos';

export const SOS_TASK = 'zia.sos';
const KEY = 'zia.sos';
const native = Platform.OS !== 'web';
const LOCKED_TOO = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const post = (act: SosAct) => api('/sos', { body: act, wait: 10_000 });
const say = (act: SosAct) => family.say(JSON.stringify({ sos: act }));
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export async function fixOf(h: Here): Promise<Fix> {
  const n = await Battery.getBatteryLevelAsync().catch(() => -1);
  return { lon: round(h.lon), lat: round(h.lat), acc: Math.round(Math.min(h.acc, 100_000)), moving: (h.speed ?? 0) > 0.8, battery: n >= 0 && n <= 1 ? Math.round(n * 100) : null };
}
// What the phone knows already: a fresh position may take half a minute, and follows by itself
async function lastPlace(): Promise<Here | null> {
  const { here } = family.get();
  if (here || TRIAL || !native) return here;
  const at = await Promise.race([Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }).catch(() => null), new Promise<null>((r) => { setTimeout(() => r(null), 800); })]);
  return at && { lon: at.coords.longitude, lat: at.coords.latitude, acc: at.coords.accuracy ?? 1_000, speed: at.coords.speed };
}

const follow = () => Location.startLocationUpdatesAsync(SOS_TASK, {
  accuracy: Location.Accuracy.High, timeInterval: 10_000, distanceInterval: 0, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
  foregroundService: { notificationTitle: 'Your SOS is on', notificationBody: 'Your family sees where you are. Open Zia to say you are safe.', notificationColor: '#C8262A' },
});
whenFreed(SOS_TASK, () => { const { mine } = own.get(); if (mine && !mine.ending) void follow().catch(() => undefined); });

export const own = new Own({
  load: async () => { const text = native ? await SecureStore.getItemAsync(KEY, LOCKED_TOO) : sessionStorage.getItem(KEY); return text ? (JSON.parse(text) as Mine) : null; },
  save: async (m) => {
    if (!native) return m ? sessionStorage.setItem(KEY, JSON.stringify(m)) : sessionStorage.removeItem(KEY);
    await (m ? SecureStore.setItemAsync(KEY, JSON.stringify(m), LOCKED_TOO) : SecureStore.deleteItemAsync(KEY, LOCKED_TOO));
  },
  newId: () => Crypto.randomUUID(),
  place: async () => { const h = await lastPlace(); return h && fixOf(h); },
  post, say,
  spaces: async () => { const known = family.get().spaces; return families(known.length ? known : await api<Space[]>('/spaces')).map((s) => s.id); },
  newPass: (space) => api<Pass>(`/spaces/${space}/pass`, { body: {} }),
  send: sendHere,
  // Begun while Zia is in front, this goes on behind other apps and with the screen off, and needs no "all the time"
  // permission. The notice says so for as long as it runs.
  begin: async () => {
    if (!native) return;
    if (!TRIAL && !(await Location.getForegroundPermissionsAsync()).granted) await Location.requestForegroundPermissionsAsync();
    family.need(false); family.need(true); // it may be allowed only now
    await follow();
  },
  end: async () => {
    family.need(false);
    if (native) await letGo(SOS_TASK);
  },
  buzz: () => Vibration.vibrate(400),
  now: Date.now,
  later: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
});

// Said over the live line and by a call of its own, like the SOS itself
export async function reply(id: string, act: 'seen' | 'coming' | 'end') {
  say({ do: act, id });
  await post({ do: act, id });
}

// One alarm on every phone of the family that says "Practice". Nobody's place goes with it.
export const practise = () => post({ do: 'start', id: Crypto.randomUUID(), place: null, practice: true });

// The family's numbers are kept on this phone, because a text message matters most when Zia can't be reached
const NUMBERS = 'zia.numbers';
let numbers = '';
export const familyNumbers = () => numbers.split(',').filter(Boolean);
async function keepNumbers(now: string) {
  if (now === numbers) return;
  numbers = now;
  if (native) await (now ? SecureStore.setItemAsync(NUMBERS, now, LOCKED_TOO) : SecureStore.deleteItemAsync(NUMBERS, LOCKED_TOO));
}

// Runs while someone is signed in
export function startSos(me: string) {
  if (native) void SecureStore.getItemAsync(NUMBERS, LOCKED_TOO).then((t) => { numbers ||= t ?? ''; }).catch(() => undefined);
  const ready = own.open(me);
  void load('sos-done').then((t) => { if (t) { done = JSON.parse(t) as string[]; tell(); } }).catch(() => undefined);
  const hear = () => {
    const { me: known, people, spaces, ready: whole } = family.get();
    if (known === me && whole) void keepNumbers(relatives(inFamilies({ spaces, people }), me).flatMap((p) => p.number ?? []).join()).catch(() => undefined);
    if (known === me) void own.heard(Object.values(people).flatMap((l) => l.flatMap((p) => (p.id === me && p.sos ? [p.sos] : []))));
  };
  void ready.then(hear);
  const off = family.subscribe(hear);
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && own.get().mine) void own.go(); });
  const unpush = startPush();
  return () => { off(); sub.remove(); unpush(); };
}
export async function forgetSos() {
  await own.forget();
  done = []; tell();
  await keepNumbers('').catch(() => undefined);
  await stopPush();
}
export const useOwn = () => useSyncExternalStore(own.subscribe, own.get, own.get);

// The ones that are over and were put away on this phone
let done: string[] = [];
const listeners = new Set<() => void>();
const tell = () => { for (const f of listeners) f(); };
const doneStore = { subscribe: (f: () => void) => { listeners.add(f); return () => void listeners.delete(f); }, get: () => done };
export function putAway(id: string) {
  done = [id, ...done].slice(0, 20); tell();
  void save('sos-done', JSON.stringify(done)).catch(() => undefined);
}
export function useAlarms(): Alarm<Person>[] {
  const f = useFamily();
  const away = useSyncExternalStore(doneStore.subscribe, doneStore.get, doneStore.get);
  return useMemo(() => alarms(f.people, f.me, away), [f.people, f.me, away]);
}
export function usePractices(): Alarm<Person>[] {
  const f = useFamily();
  return useMemo(() => practices(f.people, f.me), [f.people, f.me]);
}
// True once so much time has passed since then
export function useLate(from: number, ms: number) {
  const [late, set] = useState(false);
  useEffect(() => { const left = from + ms - Date.now(); set(left <= 0); if (left > 0) { const t = setTimeout(() => set(true), left); return () => clearTimeout(t); } }, [from, ms]);
  return late;
}

// Whose emergency numbers to show
export function useWhere() {
  const f = useFamily(), { home } = useMapsHere();
  const at = f.here ?? Object.values(f.people).flat().find((p) => p.id === f.me && p.place)?.place;
  const now = at && countryAt(at)?.code;
  return useMemo(() => where(home, now), [home, now]);
}
