// What the phone starts Zia for while it is closed. index.js loads this file first, because then there is no screen,
// only a new position or a tapped button. Off unless the build has it (background.ts), but for an SOS, for handing on
// a photo of the chat and for a link to a trip, which every build has.
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { BACKGROUND } from './background';
import { PLACE } from './bus/pocket';
import { ANSWERS, answered, pocket } from './bus/pocketStore';
import { CLOSE, closed, TASK } from './family/closedStore';
import { handOnClosed } from './moments/store';
import { trip } from './roads/store';
import { PHOTOS } from './sos/push';
import { fixOf, own, SOS_TASK } from './sos/store';
import { TRIAL, trialHere } from './trial';
import { moved, TRIP_TASK } from './trips/store';

if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(SOS_TASK, async ({ data, error }) => {
    const at = data?.locations?.at(-1);
    if (error || !at || AppState.currentState === 'active') return; // in front the live line says where this phone is
    const { longitude: lon, latitude: lat, accuracy, speed } = at.coords;
    await own.moved(await fixOf({ lon, lat, acc: accuracy ?? 1_000, speed })).catch((e) => console.warn('sos:', (e as Error).message));
  });
  // Someone waits for a photo of the chat that is on this phone. While Zia is open its live line hears that
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(PHOTOS, async ({ data, error }) => {
    if (error || !data || 'actionIdentifier' in data || AppState.currentState === 'active') return;
    const said = JSON.parse(data.data?.dataString ?? '{}') as { photos?: unknown };
    if (typeof said.photos === 'string') await handOnClosed(said.photos).catch((e) => console.warn('photos:', (e as Error).message));
  });
  // A link to a trip: here in front too, as this also comes when nobody moves
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TRIP_TASK, async ({ data, error }) => {
    const at = data?.locations?.at(-1);
    if (error || !at || TRIAL) return;
    const { longitude: lon, latitude: lat, accuracy, speed } = at.coords, here = { lon, lat, acc: accuracy ?? 1_000, speed };
    if (AppState.currentState !== 'active') trip.behind(here);
    await moved(here).catch((e) => console.warn('trip:', (e as Error).message));
  });
}
if (BACKGROUND) {
  for (const task of [TASK, CLOSE]) {
    TaskManager.defineTask<{ locations: Location.LocationObject[] }>(task, async ({ data, error }) => {
      const at = data?.locations?.at(-1);
      // while Zia is open its live line says where this phone is
      if (error || !at || AppState.currentState === 'active') return;
      const { longitude: lon, latitude: lat, accuracy, speed } = at.coords;
      const here = { lon, lat, acc: accuracy ?? 1_000, speed };
      if (TRIAL) trialHere(here);
      const riding = await pocket.moved(here).catch((e) => { console.warn('pocket:', (e as Error).message); return false; });
      await closed.report(here, riding ? PLACE : undefined).catch(() => undefined);
    });
  }
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(ANSWERS, async ({ data, error }) => {
    if (!error && data && 'actionIdentifier' in data) await answered(data).catch(() => undefined);
  });
  // the same buttons, when Zia is still running behind other apps, or on an iPhone. Twice does no harm
  Notifications.addNotificationResponseReceivedListener((r) => void answered(r).catch(() => undefined));
}
