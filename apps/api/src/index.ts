import { DurableObject } from 'cloudflare:workers';
import { byClock, createApp, type Deps } from './app';
import { edgeKeep, hkSource, ltaSource, tflSource } from './bus';
import { releasePlans } from './plans';
import { releaseRoads } from './roads';
import { liveFeeds, twSource, type LiveFeeds } from './feeds';
import { neonDb } from './db';
import { resendMailer, type Mailer } from './email';
import { keyring, reviewer } from './keys';
import { assetLinks, signers } from './passkeys';
import { busSwitches } from './switches';
import { playShop } from './plus';
import { githubSource, r2Store } from './maps';
import { bucketOf, durableRooms, type FamilyRoom } from './room';
import { durableTrips, type SharedTrip } from './trips';

export type Bindings = {
  DATABASE_URL: string; // zia_api role: row-level security applies
  AUTH_PEPPER: string;
  KEYS_SECRET: string; // opens the service keys that were added in the admin portal
  EMAIL_FROM: string;
  ENVIRONMENT: 'production' | 'development';
  ROOMS: DurableObjectNamespace<FamilyRoom>; // live places, one object per space
  FEEDS: DurableObjectNamespace<LiveFeeds>; // live bus positions, one object per country
  TRIPS: DurableObjectNamespace<SharedTrip>; // trips shared by a link, one object each
  CLOCK: DurableObjectNamespace<Clock>; // one object, which does what is due every few hours
  MAPS?: R2Bucket; // 3D map pack cache
  MAPS_REPO: string; // GitHub repo whose releases hold the packs
  MAPS_CACHE_LIMIT_BYTES: string;
  EXPO_ACCESS_TOKEN?: string; // for the rooms: SOS alarms, once Expo is told to take them from us only
  PHOTOS_KEY?: string; // development only, as well: keyID:applicationKey of the bucket for moments (bucket.ts)
  LTA_ACCOUNT_KEY?: string; // development only: a bus times key without the portal
};

let cached: { env: Bindings; deps: Deps } | undefined;

function deps(env: Bindings): Deps {
  if (cached?.env === env) return cached.deps;
  if (!env.DATABASE_URL || !env.AUTH_PEPPER || env.AUTH_PEPPER.length < 32 || !env.KEYS_SECRET) throw new Error('Worker secrets missing');
  const db = neonDb(env.DATABASE_URL);
  const dev = env.ENVIRONMENT === 'development';
  const key = keyring(db, env.KEYS_SECRET, dev ? { lta: env.LTA_ACCOUNT_KEY, photos: env.PHOTOS_KEY } : {});
  const mail: Mailer = dev ? async (to, code, why) => console.log(`[dev] ${why} code for ${to}: ${code}`) : resendMailer(key('resend'), env.EMAIL_FROM);
  const source = githubSource(env.MAPS_REPO, key('github'));
  const shelf = () => (caches as unknown as { default: Cache }).default;
  const plans = releasePlans(source, edgeKeep, shelf);
  const roads = releaseRoads(source, edgeKeep, shelf);
  const maps = env.MAPS
    ? { store: r2Store(env.MAPS), source, limitBytes: Number(env.MAPS_CACHE_LIMIT_BYTES) }
    : undefined;
  cached = { env, deps: { db, mail, pepper: env.AUTH_PEPPER, maps, rooms: durableRooms(env.ROOMS), trips: durableTrips(env.TRIPS), photos: bucketOf(env, key), bus: { SG: ltaSource(key('lta'), edgeKeep), HK: hkSource(edgeKeep), GB: tflSource(key('tfl'), edgeKeep), TW: twSource(env.FEEDS, plans, edgeKeep) }, feed: liveFeeds(env.FEEDS), plans, roads, switches: busSwitches(db, edgeKeep), shop: playShop(key('play')), secret: env.KEYS_SECRET, signers: signers(key('passkeys')), reviewer: reviewer(key('review')) } };
  return cached.deps;
}

export { FamilyRoom } from './room';
export { LiveFeeds } from './feeds';
export { SharedTrip } from './trips';

// Its own alarm and not a cron trigger: a free Cloudflare account has five of those for all its Workers together.
const EVERY = 6 * 3_600_000;
export class Clock extends DurableObject<Bindings> {
  async start() { if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 60_000); }
  override async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + EVERY); // first, so that whatever goes wrong below, it goes on
    try { await byClock(deps(this.env)); } catch (e) { console.error('clock:', (e as Error).message); } // secrets not there yet
  }
}
let wound = false; // once for each copy of this Worker, so that it starts by itself and never stops for good
function wind(env: Bindings, ctx: ExecutionContext) {
  if (wound) return;
  wound = true;
  ctx.waitUntil(env.CLOCK.get(env.CLOCK.idFromName('clock')).start().catch((e) => { wound = false; console.error('clock:', (e as Error).message); }));
}

const app = createApp((env) => deps(env as Bindings));
export default {
  fetch: async (req, env, ctx) => {
    wind(env, ctx);
    return new URL(req.url).pathname === '/.well-known/assetlinks.json' ? Response.json(assetLinks('studio.midnightpoetry.zia', await deps(env).signers!()), { headers: { 'cache-control': 'public, max-age=3600' } }) : app.fetch(req, env, ctx);
  },
} satisfies ExportedHandler<Bindings>;
