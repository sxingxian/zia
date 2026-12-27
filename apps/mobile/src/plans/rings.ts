// The reminders that this phone keeps by itself: they ring on time without internet and after a restart
import * as Notifications from 'expo-notifications';
import { canPush } from '../sos/push';
import type { Ring } from './plans';

let turn: Promise<unknown> = Promise.resolve(); // one after the other, so that none is left or doubled
let sure = false; // Android drops them when Zia is forced to stop, and still lists them: once after every start all are set again
const next = (f: () => Promise<unknown>) => (turn = turn.then(f).catch((e) => console.warn('plans:', (e as Error).message)));
const kept = async () => (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => n.identifier.startsWith('plan|'));

let last = '';
export function setRings(want: Ring[]) {
  if (!canPush) return;
  const now = want.map((r) => r.key).join('\n');
  if (now === last) return;
  last = now;
  return next(async () => {
    const have = new Set((await kept()).map((n) => n.identifier)), keys = new Set(want.map((r) => r.key));
    for (const id of have) if (!keys.has(id)) await Notifications.cancelScheduledNotificationAsync(id);
    for (const r of want) {
      if ((sure && have.has(r.key)) || r.at <= Date.now()) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: r.key, content: { title: r.title, body: r.body, sound: true, data: { plan: r.plan, space: r.space, day: r.day } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: 'reminders' },
      });
    }
    sure = true;
  });
}
export function cancelRings() {
  if (!canPush) return;
  last = '';
  return next(async () => { for (const n of await kept()) await Notifications.cancelScheduledNotificationAsync(n.identifier); });
}
