// The ride test wired to the phone. index.js loads this first, like the sharing itself (family/closedStore.ts).
import { useSyncExternalStore } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { requireOptionalNativeModule } from 'expo';
import type { LonLat } from '@zia/shared';
import { EXACT, LONGEST, metres, Mover, ROUGH, sum, text, type Mode, type Note, type Phone } from './ride';

export const RIDE_TEST = process.env.EXPO_PUBLIC_RIDE_TEST === '1' && Platform.OS === 'android';
const TASK: Record<Mode, string> = { rough: 'zia.test.rough', exact: 'zia.test.exact' };
const phone = RIDE_TEST ? requireOptionalNativeModule<{ state(): Phone }>('ZiaPhone') : null;
const { Model = '', Manufacturer = '', Release = '' } = Platform.constants as { Model?: string; Manufacturer?: string; Release?: string };
const EMULATOR = Model.startsWith('sdk_'); // it has satellites only
export const name = `${Manufacturer} ${Model}, Android ${Release}`;

const file = () => new File(Paths.document, 'ride-test.jsonl');
let notes: Note[] = [];
if (RIDE_TEST && file().exists) notes = file().textSync().split('\n').flatMap((l) => { try { return l ? [JSON.parse(l) as Note] : []; } catch { return []; } });
const listeners = new Set<() => void>();
function note(n: Note) {
  notes = [...notes, n];
  file().write(`${JSON.stringify(n)}\n`, { append: true });
  for (const f of listeners) f();
}
export const useNotes = () => useSyncExternalStore((f) => { listeners.add(f); return () => void listeners.delete(f); }, () => notes);
export const running = (n: Note[]) => n.length > 0 && !n.some((x) => x.k === 'end');

let mover = new Mover();
let last: LonLat | undefined;
let queue: Promise<unknown> = Promise.resolve();
const turn = (f: () => Promise<void>) => (queue = queue.then(f).catch((e) => note({ k: 'fail', at: Date.now(), text: (e as Error).message })));
const isOn = () => Location.hasStartedLocationUpdatesAsync(TASK.exact);
const stop = async (m: Mode) => { if (await Location.hasStartedLocationUpdatesAsync(TASK[m])) await Location.stopLocationUpdatesAsync(TASK[m]); };

async function got(from: Mode, all: Location.LocationObject[]) {
  if (!running(notes)) return;
  for (const { coords, timestamp } of all) {
    const now = Date.now();
    const here = { lon: coords.longitude, lat: coords.latitude, acc: coords.accuracy ?? 1_000 };
    const on = await isOn();
    const state = phone?.state() ?? { mah: null, level: 0, charging: false, screen: AppState.currentState === 'active', saver: false, doze: false };
    note({ k: 'fix', at: now, from, on, late: now - timestamp, acc: Math.round(here.acc), went: last ? Math.round(metres(last, here)) : 0, ...state });
    last = here;
    const next = mover.step(here, on, now);
    // the point of the test: this runs while the phone is locked. No foreground service of its own, because Android
    // does not let a closed app start one; the one of the rough places is running
    if (next === 'on') {
      await Location.startLocationUpdatesAsync(TASK.exact, { accuracy: Location.Accuracy.High, timeInterval: EXACT, distanceInterval: 0 });
      note({ k: 'on', at: Date.now() });
    }
    if (next === 'off') { await stop('exact'); note({ k: 'off', at: Date.now() }); }
  }
  if (Date.now() - notes[0]!.at > LONGEST) await finish();
  if (EMULATOR) console.log('ride-test:', JSON.stringify(sum(notes, Date.now())));
}

if (RIDE_TEST) {
  for (const m of ['rough', 'exact'] as const) {
    TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK[m], async ({ data, error }) => {
      await turn(async () => { if (error) throw new Error(error.message); await got(m, data?.locations ?? []); });
    });
  }
}

export async function start() {
  if (!(await Location.requestForegroundPermissionsAsync()).granted || !(await Location.requestBackgroundPermissionsAsync()).granted) {
    throw new Error('The test needs your location “all the time”. You can change it in the phone’s settings.');
  }
  if (Number(Platform.Version) >= 33) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
  await stop('exact');
  if (file().exists) file().delete();
  notes = []; mover = new Mover(); last = undefined;
  await Location.startLocationUpdatesAsync(TASK.rough, {
    accuracy: EMULATOR ? Location.Accuracy.High : Location.Accuracy.Balanced, timeInterval: ROUGH, distanceInterval: 0, deferredUpdatesInterval: ROUGH - 10_000,
    foregroundService: { notificationTitle: 'Ride test is running', notificationBody: 'Nothing leaves this phone. Tap to see it or to stop' },
  });
  note({ k: 'begin', at: Date.now() });
}
async function finish() {
  await stop('exact'); await stop('rough');
  if (running(notes)) note({ k: 'end', at: Date.now() });
}
export const end = () => turn(finish);
export const result = () => text(sum(notes, Date.now()), name);
