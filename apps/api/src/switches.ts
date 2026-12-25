// The places where an admin turned bus times off (packages/shared/src/places.ts).
import type { BusSwitches } from '@zia/shared';
import type { Keep } from './bus';
import type { Db } from './db';

const FOR = 300; // seconds. No shorter, or people looking at buses would keep the database awake

export function busSwitches(db: Db, keep: Keep) {
  let last: BusSwitches = {}; // the database is away: as it was
  return async (): Promise<BusSwitches> => {
    try {
      last = await keep('switches', FOR, async () =>
        Object.fromEntries((await db.run<{ place: string; why: string }>(null, 'select * from app.bus_switches_off()')).map((r) => [r.place, r.why])) as BusSwitches);
    } catch (e) { console.error('switches:', (e as Error).message); }
    return last;
  };
}
