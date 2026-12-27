// The alarm on this phone when someone in the family sends an SOS: what it sounds like, and where our server sends it.
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import type { AlarmSound } from '@zia/shared';
import { api } from '../api';
import { TRIAL, trialRing } from '../trial';

const android = Platform.OS === 'android';
export const canPush = Platform.OS !== 'web';

// Android asks the channel how loud something is, not the message: a channel that is not there keeps the alarm silent.
// It rings like an alarm clock, so also on silent. Through "Do not disturb" only where the owner of the phone allows it.
async function channels() {
  if (!android) return;
  const { AndroidAudioUsage: Usage, AndroidAudioContentType: Kind, AndroidImportance: Level, AndroidNotificationVisibility: Seen } = Notifications;
  await Notifications.setNotificationChannelAsync('sos', {
    name: 'SOS alarms', description: 'Someone in your family needs help', importance: Level.MAX, sound: 'sos.wav',
    audioAttributes: { usage: Usage.ALARM, contentType: Kind.SONIFICATION, flags: { enforceAudibility: false, requestHardwareAudioVideoSynchronization: false } },
    vibrationPattern: [0, 800, 300, 800, 300, 800], enableVibrate: true, bypassDnd: true, lockscreenVisibility: Seen.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync('sos-over', { name: 'An SOS is over', importance: Level.HIGH, lockscreenVisibility: Seen.PUBLIC });
}

export async function mayRing() {
  const p = await Notifications.getPermissionsAsync();
  if (!p.granted) return { on: false, ask: p.canAskAgain };
  if (!android) return { on: p.ios?.allowsSound !== false, ask: false };
  const channel = await Notifications.getNotificationChannelAsync('sos'); // its owner may have made only this one quiet
  return { on: !channel || (channel.importance >= Notifications.AndroidImportance.DEFAULT && channel.sound !== null), ask: false };
}
export async function askToRing() {
  await channels();
  const ok = (await Notifications.requestPermissionsAsync()).granted;
  await register();
  return ok;
}

let said: string | undefined; // what our server knows since Zia opened
async function register() {
  if (TRIAL) return;
  const projectId = (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;
  if (!projectId) return; // a build without a push service
  const { on } = await mayRing();
  const alarm: AlarmSound = !on ? 'off' : android ? 'loud' : 'sound'; // an iPhone rings on silent only with a special yes from Apple
  const address = on ? (await Notifications.getExpoPushTokenAsync({ projectId })).data : null;
  const now = `${alarm} ${address}`;
  if (now === said) return;
  await api('/me/phone', { method: 'PUT', body: { address, alarm } });
  said = now;
}

export function startPush() {
  if (!canPush) return () => undefined;
  said = undefined;
  // while Zia is in front it still rings for an SOS; its other notices stay quiet then
  Notifications.setNotificationHandler({ handleNotification: async (n) => { const sos = !!n.request.content.data?.sos; return { shouldShowBanner: sos, shouldShowList: sos, shouldPlaySound: sos, shouldSetBadge: false }; } });
  const go = () => void channels().then(register).catch((e) => console.warn('push:', (e as Error).message));
  go();
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') go(); }); // it may have been turned off in the phone's settings
  const moved = Notifications.addPushTokenListener(() => { said = undefined; go(); });
  return () => { sub.remove(); moved.remove(); };
}
// An alarm that was tapped, now or to open Zia: whose it is. A practice leads nowhere: its strip is over every screen.
export function onAlarm(f: (person: string) => void) {
  if (!canPush) return () => undefined;
  const heard = (r: Notifications.NotificationResponse | null) => { const p = r?.notification.request.content.data; if (typeof p?.sos === 'string' && !p.practice && typeof p.person === 'string') f(p.person); };
  const first = Notifications.getLastNotificationResponse();
  if (first?.notification.request.content.data?.sos) { Notifications.clearLastNotificationResponse(); setTimeout(() => heard(first), 0); } // once the screens are there
  const sub = Notifications.addNotificationResponseReceivedListener(heard);
  return () => sub.remove();
}
// Signed out: our server forgets this phone together with the session. Nothing of an alarm stays on the screen.
export async function stopPush() { if (canPush) await Notifications.dismissAllNotificationsAsync().catch(() => undefined); }

// Test app only: there is no server to ring this phone, so it rings itself
if (TRIAL && canPush) trialRing.now = (title, body, sos, person, over, practice) => Notifications.scheduleNotificationAsync({ identifier: sos, content: { title, body, data: { sos, person, practice }, sound: true }, trigger: { channelId: over ? 'sos-over' : 'sos' } }).catch((e) => console.warn('push:', (e as Error).message));
