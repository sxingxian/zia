// The app's one Roads and one Trip, wired to this phone. Where someone goes stays here: nothing of a trip is sent, kept or logged.
import { useSyncExternalStore } from 'react';
import type { LonLat } from '@zia/shared';
import { requireOptionalNativeModule } from 'expo';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { download } from '../api';
import { free } from '../maps/disk';
import { checks, maps, wait } from '../maps/maps';
import { TRIAL, trialSpot } from '../trial';
import { files, path } from './disk';
import engine from './engine.json';
import { index, nameAt, type Names } from './names';
import { forgetPlaces } from './places';
import { areaOf, Roads } from './roads';
import { Trip, type Deps, type Fix } from './trip';
import { parseWay, point, question } from './way';

const native = requireOptionalNativeModule<{ route(config: string, question: string): Promise<string>; names(path: string): Promise<string>; close(): Promise<void> }>('ZiaRoads');
export const canRoute = !!native; // Android only so far (modules/zia-roads)

export const roads = new Roads({
  get: download, ...checks, free, wait,
  files: { ...files, async remove(name) { await native?.close(); await files.remove(name); } },
});

const AWAKE = 'trip';
const where = (on: (f: Fix) => void) => Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1_000, distanceInterval: 2 },
  ({ coords: { longitude: lon, latitude: lat, accuracy, speed } }) => on({ lon, lat, acc: accuracy ?? 1_000, speed })).then((s) => () => s.remove());

export const trip: Trip = new Trip({
  async route(mode, from, to, turn) {
    const area = areaOf(from, to);
    const folder = area && roads.folder(area.code);
    if (!native || !folder) return null;
    const config = JSON.stringify({ ...engine, mjolnir: { ...engine.mjolnir, tile_dir: path(folder) } });
    return parseWay(await native.route(config, question(mode, from, to, turn)), mode);
  },
  async watch(on) {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (TRIAL) return trialTrip(on, granted);
    if (!granted) throw new Error('no location');
    return where(on);
  },
  say(text) { void Speech.stop(); if (text) Speech.speak(text, { language: 'en-GB' }); },
  awake: (on) => void (on ? activateKeepAwakeAsync(AWAKE) : deactivateKeepAwake(AWAKE)).catch(() => undefined),
  now: Date.now,
});

// In a trial build: this phone's true place if the roads reach it, else a pretend walk (or drive) along the way
async function trialTrip(on: (f: Fix) => void, granted: boolean): ReturnType<Deps['watch']> {
  const real = granted ? await Location.getLastKnownPositionAsync().catch(() => null) : null;
  if (real && areaOf({ lon: real.coords.longitude, lat: real.coords.latitude })) return where(on);
  const start = trialSpot(); // the pretend family rides buses: stay where the way begins
  const t = setInterval(() => {
    const { going, along, mode } = trip.get();
    const speed = mode === 'walk' ? 6 : 20;
    on({ ...(going && trip.way ? point(trip.way, along + speed) : start), acc: 5, speed });
  }, 1_000);
  return () => clearInterval(t);
}

// Newer roads come with newer maps: the same switch, the same question (maps/engine.ts). Not while someone is on their way.
maps.with({
  look: () => roads.check(),
  news() {
    const { news, held } = roads.get();
    return news && held[news.area] && !trip.get().goal ? { codes: [news.area], key: `roads ${news.area} ${news.version}`, bytes: held[news.area]!.bytes } : null;
  },
  begin() { const { news } = roads.get(); if (news && !trip.get().goal) void roads.fetch(news.area); },
  halt: () => void roads.halt(),
  subscribe: (f) => void roads.subscribe(f),
});
export async function forgetRoads() { trip.close(); await forgetPlaces(); await roads.clear(); }

// The names of all places in an area, to look through; null when they are not on this phone
export async function names(area: string): Promise<Names | null> {
  const folder = roads.folder(area);
  if (!native || !folder) return null;
  const all = (await files.names(`${folder}/names`)).map((n) => native.names(path(`${folder}/names/${n}`)));
  return index(await Promise.all(all), () => new Promise((r) => setTimeout(r)));
}
// What stands at a spot on the map
export async function spotName(p: LonLat) {
  const all = await names(areaOf(p)?.code ?? '').catch(() => null);
  return (all && nameAt(all, p)) ?? 'A spot on the map';
}

export const useRoads = () => useSyncExternalStore(roads.subscribe, roads.get, roads.get);
export const useTrip = () => useSyncExternalStore(trip.subscribe, trip.get, trip.get);
