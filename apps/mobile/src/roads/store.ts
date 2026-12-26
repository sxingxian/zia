// The app's one Roads and one Trip, wired to this phone. Where someone goes stays here: nothing of a trip is sent, kept or logged.
import { useSyncExternalStore } from 'react';
import { BUS_COUNTRIES, BUS_PLANNED, type LonLat } from '@zia/shared';
import { requireOptionalNativeModule } from 'expo';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { download } from '../api';
import { free } from '../maps/disk';
import { bus } from '../bus/store';
import { countryAt } from '../maps/countries';
import { km } from '../maps/pack';
import { choices, join, running, toAsk } from './bybus';
import { checks, maps, wait } from '../maps/maps';
import { TRIAL, trialSpot } from '../trial';
import { files, path } from './disk';
import engine from './engine.json';
import { index, nameAt, type Names } from './names';
import { forgetPlaces } from './places';
import { areaOf, cellsAway, Roads } from './roads';
import { Trip, type Deps, type Fix } from './trip';
import { parseWay, point, question, sayable, type Mode, type Way } from './way';

const native = requireOptionalNativeModule<{ route(config: string, question: string): Promise<string>; names(path: string): Promise<string>; close(): Promise<void> }>('ZiaRoads');
export const canRoute = !!native; // Android only so far (modules/zia-roads)

export const roads = new Roads({
  get: download, ...checks, free, wait,
  files: { ...files, async remove(name) { await native?.close(); await files.remove(name); } },
});

const AWAKE = 'trip';
const where = (on: (f: Fix) => void) => Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1_000, distanceInterval: 2 },
  ({ coords: { longitude: lon, latitude: lat, accuracy, speed } }) => on({ lon, lat, acc: accuracy ?? 1_000, speed })).then((s) => () => s.remove());

const areaHere = (...places: LonLat[]) => areaOf(places, roads.get().held);
async function route(mode: Exclude<Mode, 'bus'>, from: LonLat, to: LonLat, turn?: number) {
  const area = areaHere(from, to);
  const folder = area && roads.folder(area.code);
  if (!native || !folder) return null;
  const config = JSON.stringify({ ...engine, mjolnir: { ...engine.mjolnir, tile_dir: path(folder) } });
  return parseWay(await native.route(config, question(mode, from, to, turn)), mode);
}
// The server hears of the stops near this phone, as it does when someone opens "Buses near you", and of nothing else
async function byBus(from: LonLat, to: LonLat): Promise<Way | null> {
  const cc = countryAt(from)?.code;
  if (!cc || !(BUS_COUNTRIES.includes(cc) || BUS_PLANNED.includes(cc))) return null;
  bus.around(from);
  await bus.open(cc);
  await bus.route();
  const s = bus.get();
  const all = s.cc === cc && s.routes ? choices(s.routes, s.stops, from, to) : [];
  if (!all.length) return null;
  const foot = (a: LonLat, b: LonLat) => (km(a, b) < 0.03 ? null : route('walk', a, b));
  for (const c of running(all, await bus.timesOf(cc, toAsk(all)), Date.now()).slice(0, 3)) {
    const [on, off] = [c.stops[0]!, c.stops.at(-1)!];
    const [before, after] = [await foot(from, on), await foot(off, to)];
    if ((before || km(from, on) < 0.03) && (after || km(off, to) < 0.03)) return join(cc, c, before, after, from, to);
  }
  return null;
}

export const trip: Trip = new Trip({
  route: (mode, from, to, turn) => (mode === 'bus' ? byBus(from, to) : route(mode, from, to, turn)),
  async watch(on) {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (TRIAL) return trialTrip(on, granted);
    if (!granted) throw new Error('no location');
    return where(on);
  },
  say(text) { void Speech.stop(); if (text) Speech.speak(sayable(text), { language: 'en-GB' }); },
  awake: (on) => void (on ? activateKeepAwakeAsync(AWAKE) : deactivateKeepAwake(AWAKE)).catch(() => undefined),
  now: Date.now,
});

// In a trial build: this phone's true place if the roads reach it, else a pretend walk (or drive) along the way
async function trialTrip(on: (f: Fix) => void, granted: boolean): ReturnType<Deps['watch']> {
  const real = granted ? await Location.getLastKnownPositionAsync().catch(() => null) : null;
  if (real && areaHere({ lon: real.coords.longitude, lat: real.coords.latitude })) return where(on);
  const start = trialSpot(); // the pretend family rides buses: stay where the way begins
  const t = setInterval(() => {
    const { going, along, mode, leg } = trip.get();
    const speed = mode === 'drive' || leg === 1 ? 20 : 6;
    const on1 = trip.way?.bus?.at[0]; // the pretend bus is at the stop as soon as they are
    on({ ...(going && trip.way ? point(trip.way, on1 !== undefined && !leg && along > on1 - 8 ? on1 + 70 : along + speed) : start), acc: 5, speed });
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
// The names in an area, the nearest first; `part` as in index. With `only`, just those around `near`
export async function names(area: string, near: LonLat | null, part?: (n: Names) => boolean, only = false): Promise<Names | null> {
  const folder = roads.folder(area);
  if (!native || !folder) return null;
  const all = (await files.names(`${folder}/names`)).filter((n) => !only || !cellsAway(n, near!))
    .sort((a, b) => (near ? cellsAway(a, near) - cellsAway(b, near) : 0)).map((n) => native.names(path(`${folder}/names/${n}`)));
  const t = Date.now();
  const texts = await Promise.all(all);
  const read = Date.now() - t;
  const n = await index(texts, () => new Promise((r) => setTimeout(r)), part);
  if (TRIAL) console.log(`names: ${n.rows.length} of ${area}, read in ${read} ms, ready after ${Date.now() - t} ms`);
  return n;
}
// What stands at a spot on the map
export async function spotName(p: LonLat) {
  const all = await names(areaHere(p)?.code ?? '', p, undefined, true).catch(() => null);
  return (all && nameAt(all, p)) ?? 'A spot on the map';
}

export const useRoads = () => useSyncExternalStore(roads.subscribe, roads.get, roads.get);
export const useTrip = () => useSyncExternalStore(trip.subscribe, trip.get, trip.get);
