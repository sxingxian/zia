// The app's one Roads and one Trip, wired to this phone. Where someone goes stays here: nothing of a trip is sent, kept or logged.
import { useSyncExternalStore } from 'react';
import { BUS_COUNTRIES, BUS_PLANNED, BUS_STOPS_AT_ONCE, type LonLat, type TrainAlert } from '@zia/shared';
import { requireOptionalNativeModule } from 'expo';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { download } from '../api';
import { fetchTo, free } from '../maps/disk';
import { bus } from '../bus/store';
import { asks, leaves } from '../rails/live';
import { codeOf } from '../rails/kept';
import { rails } from '../rails/store';
import { stationsAt, trainFor, type Train } from '../rails/times';
import { countryAt } from '../maps/countries';
import { km } from '../maps/pack';
import { checks, maps, wait } from '../maps/maps';
import { TRIAL, trialSpot } from '../trial';
import { beside, lanesOf } from './beside';
import { files, path } from './disk';
import engine from './engine.json';
import { index, nameAt, type Names } from './names';
import { forgetPlaces } from './places';
import { build, shut, type Gone, type Net, type Stop } from './net';
import { best, between, door, ideas, join, notice, timed, toAsk, type Hop, type Idea, type Timed } from './rides';
import { areaOf, cellsAway, Roads } from './roads';
import { Trip, type Deps, type Fix } from './trip';
import { parseWay, point, question, sayable, type Mode, type Way } from './way';

const native = requireOptionalNativeModule<{ route(config: string, question: string): Promise<string>; trace(config: string, question: string): Promise<string>; names(path: string): Promise<string>; close(): Promise<void> }>('ZiaRoads');
export const canRoute = !!native; // Android only so far (modules/zia-roads)

export const roads = new Roads({
  get: download, fetch: fetchTo('roads'), ...checks, free, wait,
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
  const way = parseWay(await native.route(config, question(mode, from, to, turn)), mode);
  const ask = way && lanesOf(way);
  if (!ask) return way;
  const line = await native.trace(config, ask).then((a) => beside(way, a)).catch((e: Error) => { console.warn('line:', e.message); return null; });
  return line ? { ...way, line } : way;
}
// The stops and lines of a country as one net; built again when they are others
let net: { from: unknown[]; net: Net; gone: Gone[] } | undefined;
async function netOf(cc: string, alert: TrainAlert | null | undefined) {
  await bus.open(cc);
  await bus.route();
  const trains = await bus.trains(cc);
  const { stops, routes, cc: now } = bus.get();
  const from = now === cc ? [stops, routes, trains, JSON.stringify(alert?.parts)] : [trains, JSON.stringify(alert?.parts)];
  if (!net || from.some((x, i) => x !== net!.from[i])) {
    const open = trains && alert ? shut(trains, alert.parts) : { trains, gone: [] };
    net = { from, gone: open.gone, net: now === cc ? build(stops, routes ?? [], open.trains) : build([], [], open.trains) };
  }
  return net;
}
// When the trains come: live at the stations near this phone where someone tells, else by the timetable on this phone. Undefined:
// neither, or its file is slow to come: then the usual waits do, and it is there the next time
const SLOW = 4_000;
async function trainsOf(cc: string, all: Idea[]): Promise<((h: Hop, ready: number, i: number) => Train | null | undefined) | undefined> {
  const { cc: open } = rails.get();
  if (!all.some((x) => x.hops.some((h) => h.line.train)) || (open && open !== codeOf(cc))) return; // the map looks at another country
  await Promise.race([rails.open(cc).then(() => rails.timed()), new Promise((r) => setTimeout(r, SLOW))]);
  const { rails: r, times } = rails.get();
  if (!r) return;
  const ask = [...new Set(all.flatMap(({ hops: [h] }) => (h!.line.train ? stationsAt(r, h!.stops[0]!).flatMap((i) => asks(cc, r, i)) : [])))].slice(0, BUS_STOPS_AT_ONCE);
  const live = ask.length ? await bus.timesOf(cc, ask).catch(() => ({})) : {};
  return (h, ready, i) => {
    const at = i ? undefined : leaves(r, h.stops, live, ready);
    return at === undefined ? times ? trainFor(r, times, h.stops, ready) : undefined : { leaves: at, by: 'live' };
  };
}
// By train and bus. The server hears of the stops near this phone, as it does when someone opens "Buses near you", and of
// nothing else: not where they change, nor where they get off
async function byRide(from: LonLat, to: LonLat): ReturnType<Deps['rides']> {
  const cc = countryAt(from)?.code;
  if (!cc || !(BUS_COUNTRIES.includes(cc) || BUS_PLANNED.includes(cc))) return { ways: [], notice: null };
  bus.around(from);
  const alert = await bus.alert(cc);
  const { net: lines, gone } = await netOf(cc, alert);
  const told = notice(alert, gone);
  const all = await ideas(lines, from, to, new Date(), () => new Promise((r) => setTimeout(r)));
  if (!all.length) return { ways: [], notice: told };
  const ask = toAsk(all);
  const times = ask.length ? await bus.timesOf(cc, ask).catch((e: Error) => { console.warn('times:', e.message); return {}; }) : {};
  const trains = await trainsOf(cc, all);
  const now = Date.now();
  const planned = (h: Hop, ready: number) => bus.planned(h.stops[0]!.code, h.line.no, h.line.route!.stops.at(-1)!, ready);
  const good = best(all.flatMap((x) => timed(x, now, times, planned, trains) ?? []), now);
  const foot = async (a: LonLat, b: LonLat) => (km(a, b) < 0.03 ? null : (await route('walk', a, b)) ?? undefined);
  const real: { x: Timed; feet: (Way | null)[] }[] = []; // with the true ways on foot, which can change what is best
  for (const x of good) {
    const first = x.hops[0]!.stops[0]!;
    const last = x.hops.at(-1)!.stops.at(-1)!;
    const ends: [LonLat, LonLat][] = [[from, near(first, from)], ...x.hops.slice(1).map((h, i): [LonLat, LonLat] => between(x.hops[i]!.stops.at(-1)!, h.stops[0]!)), [near(last, to), to]];
    const feet: (Way | null | undefined)[] = [];
    for (const [i, [a, b]] of ends.entries()) feet.push(i && i < x.hops.length && x.hops[i - 1]!.stops.at(-1) === x.hops[i]!.stops[0] ? null : await foot(a, b));
    if (feet.includes(undefined)) continue;
    const y = timed({ hops: x.hops, feet: feet.map((f) => f?.seconds ?? 0) }, now, times, planned, trains);
    if (y) real.push({ x: y, feet: feet as (Way | null)[] });
  }
  return { notice: told, ways: best(real.map((y) => y.x), now).map((x) => join(cc, x, real.find((y) => y.x === x)!.feet, from, to)) };
}
const near = (s: Stop, p: LonLat) => door(s, p) ?? s;

export const trip: Trip = new Trip({
  route, rides: byRide,
  async watch(on) {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (TRIAL) return trialTrip(on, granted);
    if (!granted) throw new Error('no location');
    return where(on);
  },
  say(text) { void Speech.stop(); if (text) Speech.speak(sayable(text), { language: 'en-GB' }); },
  awake: (on) => void (on ? activateKeepAwakeAsync(AWAKE) : deactivateKeepAwake(AWAKE)).catch(() => undefined),
  now: Date.now,
  later: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
});

// In a trial build: this phone's true place if the roads reach it, else a pretend walk (or drive) along the way
async function trialTrip(on: (f: Fix) => void, granted: boolean): ReturnType<Deps['watch']> {
  const real = granted ? await Location.getLastKnownPositionAsync().catch(() => null) : null;
  if (real && areaHere({ lon: real.coords.longitude, lat: real.coords.latitude })) return where(on);
  const start = trialSpot(); // the pretend family rides buses: stay where the way begins
  let waits = 0; // seconds on the platform
  const t = setInterval(() => {
    const { going, along, mode, leg } = trip.get();
    const speed = mode === 'drive' || leg % 2 ? 20 : 6;
    const r = leg % 2 ? undefined : trip.way?.rides?.[leg >> 1];
    const there = !!r && along > r.at[0]! - 8;
    waits = there ? waits + 1 : 0;
    // the pretend bus is at the stop as soon as they are; the train takes two minutes, to tap "I'm on the train" before
    const to = there ? r.at[0]! + (r.train && waits < 120 ? 0 : 70) : along + speed;
    on({ ...(going && trip.way ? point(trip.way, to) : start), acc: 5, speed: there && r.train && waits < 120 ? 0 : speed });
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
const held = () => roads.get().held;
export const useRoadsHeld = () => useSyncExternalStore(roads.subscribe, held, held); // without how far a download is
export const useTrip = () => useSyncExternalStore(trip.subscribe, trip.get, trip.get);
