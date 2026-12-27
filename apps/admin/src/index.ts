import w400 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2';
import w600 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-600-normal.woff2';
import w700 from '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-700-normal.woff2';
import { neonDb } from '@zia/api/src/db';
import { tryKey } from '@zia/api/src/keys';
import mark from '../../landing/public/zia-mark.webp';
import type { FamilyRoom } from '@zia/api/src/room';
import type { SharedTrip } from '@zia/api/src/trips';
import type { Rules } from '@zia/shared';
import { createAdmin } from './app';

type Bindings = { DATABASE_URL: string; KEYS_SECRET: string; ROOMS: DurableObjectNamespace<FamilyRoom>; TRIPS: DurableObjectNamespace<SharedTrip> };

const app = createAdmin((env) => {
  const { DATABASE_URL, KEYS_SECRET, ROOMS, TRIPS } = env as Bindings;
  if (!DATABASE_URL || !KEYS_SECRET) throw new Error('Worker secrets missing');
  const room = (space: string) => ROOMS.get(ROOMS.idFromName(space)); // they run in the Worker zia-app
  return { db: neonDb(DATABASE_URL), rooms: { remove: async (space, id) => { await room(space).removeThing(id); }, signOut: async (space, person, rules) => { await room(space).sync(rules as Rules); await room(space).signOut(person); }, endTrip: async (hash) => { await TRIPS.get(TRIPS.idFromName(hash)).end(); }, stored: () => room('storage').stored() }, secret: KEYS_SECRET, tryKey };
}, { '400.woff2': w400, '600.woff2': w600, '700.woff2': w700, 'mark.webp': mark });

export default {
  fetch: app.fetch,
  // once a day (wrangler.jsonc): old reports and ended sign-ins go, whether or not anyone looks
  scheduled: async (_, env) => { await neonDb(env.DATABASE_URL).run(null, 'select app.tidy()'); },
} satisfies ExportedHandler<Bindings>;
