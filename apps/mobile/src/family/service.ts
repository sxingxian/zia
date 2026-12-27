// Android gives Zia one service for everything that goes on behind other apps, and it goes as soon as one of them is done.
// So whoever stops says so here, and the others ask for it again.
import * as Location from 'expo-location';

const others = new Map<string, () => void>();
export const whenFreed = (task: string, again: () => void) => void others.set(task, again);

export const stopTask = async (t: string) => { if (await Location.hasStartedLocationUpdatesAsync(t)) await Location.stopLocationUpdatesAsync(t); };
export async function letGo(task: string) {
  if (!(await Location.hasStartedLocationUpdatesAsync(task))) return;
  await stopTask(task);
  for (const [t, again] of others) if (t !== task) again();
}
