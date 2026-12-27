// The app's one Pocket, wired to this phone: exact places beside the rough ones, and notices of its own. No push
// service is involved, the phone tells itself.
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { BUS_COUNTRIES, BUS_PLANNED, RIDE_MS } from '@zia/shared';
import { BACKGROUND } from '../background';
import { CLOSE, closed } from '../family/closedStore';
import { stopTask } from '../family/service';
import { byBus } from '../family/say';
import { countryAt } from '../maps/countries';
import { km } from '../maps/pack';
import { load, save } from './disk';
import { noticer } from './noticing';
import { PLACE, Pocket, type Asked, type Pace } from './pocket';
import { nearHome, way } from './ride';
import { fetchWay, lastRide, rider, wayOf } from './rider';
import { bus } from './store';

export const ANSWERS = 'zia.answers'; // the task that hears the buttons while Zia is closed
const CHANNEL = 'rides';
const NOTICE = 'ride';
let pace: Pace | null = null; // null: from an earlier run, not known

async function channel() {
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Bus rides', importance: Notifications.AndroidImportance.HIGH, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
}
async function canTell() {
  if (!(await Notifications.getPermissionsAsync()).granted) return false;
  return (await Notifications.getNotificationChannelAsync(CHANNEL))?.importance !== Notifications.AndroidImportance.NONE;
}
// Before the switch is turned on: without notices Zia could not ask. The buttons are set up here, once and for good.
export async function askNotices() {
  await channel();
  const quiet = { opensAppToForeground: false };
  await Notifications.setNotificationCategoryAsync('ask', [{ identifier: 'no', buttonTitle: 'Not on it', options: quiet }, { identifier: 'yes', buttonTitle: 'Yes, share ride', options: quiet }]);
  await Notifications.setNotificationCategoryAsync('shared', [{ identifier: 'no', buttonTitle: 'Not on it', options: quiet }]);
  if (Platform.OS === 'android') await Notifications.registerTaskAsync(ANSWERS);
  return (await Notifications.requestPermissionsAsync()).granted && canTell();
}

export const pocket = new Pocket({
  may: () => closed.rides(),
  pace: async (p) => {
    if (p === pace) return;
    if (p === 'rough') await stopTask(CLOSE);
    // Without a foreground service of its own: Android lets no closed app start one. The one of the rough places is running
    else await Location.startLocationUpdatesAsync(CLOSE, { accuracy: Location.Accuracy.High, timeInterval: p === 'ride' ? PLACE : 5_000, distanceInterval: 0, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true });
    pace = p;
  },
  stopNear: async (at) => {
    const cc = countryAt(at)?.code;
    if (!cc || !(BUS_COUNTRIES.includes(cc) || BUS_PLANNED.includes(cc))) return false;
    await fetchWay(cc, at).catch(() => undefined);
    const b = bus.get();
    // they may have walked to it since: two minutes, or 160 m
    return b.cc === cc && b.stops.some((s) => Math.abs(s.lat - at.lat) < 0.006 && km(s, at) < 0.2 + Math.min(at.acc, 300) / 1000);
  },
  noticer,
  riding: () => rider.get().ride,
  resume: async (here) => {
    rider.wake(false);
    if (rider.get().ride) return;
    const r = await lastRide();
    if (!r || Date.now() - r.on > RIDE_MS) return;
    await fetchWay(r.cc, here).catch(() => undefined);
    rider.heard(r, wayOf);
  },
  follow: (here) => rider.follow(here),
  start: async (a, here, home) => {
    await fetchWay(a.cc, here).catch(() => undefined);
    const b = bus.get();
    const w = b.cc === a.cc && b.routes ? way(b.routes, b.stops, a, a.from) : null;
    if (!w) return;
    rider.wake(false); // no timers: each position moves it on
    rider.moved(here);
    rider.start({ cc: a.cc, no: a.no, from: a.from, off: nearHome(w, home), on: a.on }, w);
  },
  stop: () => rider.stop(),
  canTell,
  tell: async (kind, a) => {
    await Notifications.scheduleNotificationAsync({
      identifier: NOTICE, // one at a time: the next takes its place
      content: {
        ...(kind === 'ask' ? { title: `Are you on ${byBus(a.no)}?`, body: 'Your phone is moving with it. Your family sees nothing yet.' }
          : { title: `Your family sees you on ${byBus(a.no)}`, body: 'It ends by itself when you get off.' }),
        categoryIdentifier: kind, data: { on: a.on }, sound: kind === 'ask' ? 'default' : false,
      },
      trigger: { channelId: CHANNEL },
    });
  },
  hush: () => Notifications.dismissNotificationAsync(NOTICE),
  load: async () => { try { return JSON.parse((await load('asked')) || 'null') as Asked | null; } catch { return null; } },
  save: (a) => save('asked', a ? JSON.stringify(a) : ''),
  now: Date.now,
});

export async function answered(r: Notifications.NotificationResponse) {
  const on = r.notification.request.content.data?.on;
  if (typeof on === 'number' && (r.actionIdentifier === 'yes' || r.actionIdentifier === 'no')) await pocket.answer(r.actionIdentifier === 'yes', on);
}

if (BACKGROUND) AppState.addEventListener('change', (s) => { if (s === 'active') void pocket.opened().catch(() => undefined); });

// Signed out
export async function forgetClosed() {
  if (!BACKGROUND) return;
  await closed.forget().catch((e) => console.warn('closed:', (e as Error).message));
  await pocket.forget().catch((e) => console.warn('pocket:', (e as Error).message));
}
