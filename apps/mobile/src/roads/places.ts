// Places someone saved to go to again. They stay on this phone, locked, and are in no backup.
import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { LonLat } from '@zia/shared';

export type Place = LonLat & { name: string };
const KEY = 'places';
const MOST = 20; // what fits in one locked note
let all: Place[] | null = null;
const listeners = new Set<() => void>();
const none: Place[] = [];

function set(next: Place[]) { all = next; for (const f of listeners) f(); }
async function open() {
  if (all) return;
  const kept = await SecureStore.getItemAsync(KEY).then((s) => (s ? (JSON.parse(s) as Place[]) : none)).catch(() => none);
  if (!all) set(kept);
}
export const samePlace = (a: LonLat, b: LonLat) => Math.abs(a.lon - b.lon) + Math.abs(a.lat - b.lat) < 0.0001;

export async function savePlace({ name, lon, lat }: Place, on: boolean) {
  await open();
  const others = all!.filter((p) => !samePlace(p, { lon, lat }));
  set(on ? [{ name: name.slice(0, 60), lon: +lon.toFixed(5), lat: +lat.toFixed(5) }, ...others].slice(0, MOST) : others);
  await SecureStore.setItemAsync(KEY, JSON.stringify(all));
}
export async function forgetPlaces() { set([]); await SecureStore.deleteItemAsync(KEY); }

const subscribe = (f: () => void) => { listeners.add(f); void open(); return () => void listeners.delete(f); };
const get = () => all ?? none;
export const usePlaces = () => useSyncExternalStore(subscribe, get, get);
