// The alarm on this phone when someone in the family sends an SOS: what it sounds like, and where our server sends it.
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import type { AlarmSound } from '@zia/shared';
import { api } from '../api';
import { TRIAL, trialRing } from '../trial';

const android = Platform.OS === 'android';
export const PHOTOS = 'zia.photos'; // the task that hears, without a notice, that someone waits for a photo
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
  await Notifications.setNotificationChannelAsync('chat', { name: 'Messages', description: 'Someone in your family wrote', importance: Level.HIGH, lockscreenVisibility: Seen.PUBLIC }); // it says who, never what
  await Notifications.setNotificationChannelAsync('moments', { name: 'New photos', description: 'Someone in your family added a moment', importance: Level.DEFAULT, lockscreenVisibility: Seen.PUBLIC });
  await Notifications.setNotificationChannelAsync('notes', { name: 'Notes', description: 'Someone in your family put a note on the fridge door', importance: Level.DEFAULT, lockscreenVisibility: Seen.PUBLIC });
  await Notifications.setNotificationChannelAsync('plans', { name: 'Changed plans', description: 'Someone in your family planned something', importance: Level.DEFAULT, lockscreenVisibility: Seen.PUBLIC });
  await Notifications.setNotificationChannelAsync('reminders', { name: 'Reminders', description: 'A plan is coming up', importance: Level.HIGH, lockscreenVisibility: Seen.PRIVATE }); // it says what: the phone's own setting decides who may read it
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
  // shortcut: Android only. An iPhone wakes for this once its build has the background mode for it
  if (address && android) await Notifications.registerTaskAsync(PHOTOS);
}

export function startPush() {
  if (!canPush) return () => undefined;
  said = undefined;
  // while Zia is in front it still rings for an SOS and for a reminder; its other notices stay quiet then
  Notifications.setNotificationHandler({ handleNotification: async (n) => { const { sos, plan } = n.request.content.data ?? {}, on = !!sos || !!plan; return { shouldShowBanner: on, shouldShowList: on, shouldPlaySound: on, shouldSetBadge: false }; } });
  const go = () => void channels().then(register).catch((e) => console.warn('push:', (e as Error).message));
  go();
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') go(); }); // it may have been turned off in the phone's settings
  const moved = Notifications.addPushTokenListener(() => { said = undefined; go(); });
  return () => { sub.remove(); moved.remove(); };
}
// An alarm that was tapped, now or to open Zia: whose it is. A practice leads nowhere: its strip is over every screen
export const onAlarm = (f: (person: string) => void) => onTap('sos', (d) => { if (!d.practice && typeof d.person === 'string') f(d.person); });
export const onMessage = (f: (person: string) => void) => onTap('chat', (d) => { if (typeof d.person === 'string') f(d.person); }); // who wrote
// Someone asks this person to take a space over. While Zia is in front the notice stays quiet, and the question comes up by itself
export function onAsked(tapped: () => void, heard: () => void) {
  if (!canPush) return () => undefined;
  const off = onTap('asks', tapped), sub = Notifications.addNotificationReceivedListener((n) => { if (n.request.content.data?.asks) heard(); });
  return () => { off(); sub.remove(); };
}
export const onMoments = (f: (person: string) => void) => onTap('moments', (d) => { if (typeof d.person === 'string') f(d.person); }); // who added a photo
export const onNotes = (f: (person: string) => void) => onTap('notes', (d) => { if (typeof d.person === 'string') f(d.person); }); // who put it up
export const onPlans = (f: (person: string) => void) => onTap('plans', (d) => { if (typeof d.person === 'string') f(d.person); }); // who changed them
export const onReminder = (f: (plan: string, space: string, day: string) => void) => onTap('plan', (d) => f(String(d.plan), String(d.space), String(d.day)));
function onTap(what: 'sos' | 'chat' | 'asks' | 'moments' | 'notes' | 'plans' | 'plan', f: (data: Record<string, unknown>) => void) {
  if (!canPush) return () => undefined;
  const heard = (r: Notifications.NotificationResponse | null) => { const p = r?.notification.request.content.data; if (p?.[what]) f(p); };
  const first = Notifications.getLastNotificationResponse();
  if (first?.notification.request.content.data?.[what]) { Notifications.clearLastNotificationResponse(); setTimeout(() => heard(first), 0); } // once the screens are there
  const sub = Notifications.addNotificationResponseReceivedListener(heard);
  return () => sub.remove();
}
// Signed out: our server forgets this phone together with the session. Nothing of an alarm stays on the screen.
export async function stopPush() { if (canPush) await Notifications.dismissAllNotificationsAsync().catch(() => undefined); }

// Test app only: there is no server to ring this phone, so it rings itself
if (TRIAL && canPush) trialRing.now = (title, body, sos, person, over, practice) => Notifications.scheduleNotificationAsync({ identifier: sos, content: { title, body, data: { sos, person, practice }, sound: true }, trigger: { channelId: over ? 'sos-over' : 'sos' } }).catch((e) => console.warn('push:', (e as Error).message));
