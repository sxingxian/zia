import { createApp, type Deps } from './app';
import { edgeKeep, ltaSource } from './bus';
import { neonDb } from './db';
import { resendMailer, type Mailer } from './email';
import { keyring } from './keys';
import { githubSource, r2Store } from './maps';
import { durableRooms, type FamilyRoom } from './room';

export type Bindings = {
  DATABASE_URL: string; // zia_api role: row-level security applies
  AUTH_PEPPER: string;
  KEYS_SECRET: string; // opens the service keys that were added in the admin portal
  EMAIL_FROM: string;
  ENVIRONMENT: 'production' | 'development';
  ROOMS: DurableObjectNamespace<FamilyRoom>; // live places, one object per space
  MAPS?: R2Bucket; // 3D map pack cache
  MAPS_REPO: string; // GitHub repo whose releases hold the packs
  MAPS_CACHE_LIMIT_BYTES: string;
  LTA_ACCOUNT_KEY?: string; // development only: a bus times key without the portal
};

let cached: { env: Bindings; deps: Deps } | undefined;

function deps(env: Bindings): Deps {
  if (cached?.env === env) return cached.deps;
  if (!env.DATABASE_URL || !env.AUTH_PEPPER || env.AUTH_PEPPER.length < 32 || !env.KEYS_SECRET) throw new Error('Worker secrets missing');
  const db = neonDb(env.DATABASE_URL);
  const dev = env.ENVIRONMENT === 'development';
  const key = keyring(db, env.KEYS_SECRET, dev ? { lta: env.LTA_ACCOUNT_KEY } : {});
  const mail: Mailer = dev ? async (to, code, why) => console.log(`[dev] ${why} code for ${to}: ${code}`) : resendMailer(key('resend'), env.EMAIL_FROM);
  const maps = env.MAPS
    ? { store: r2Store(env.MAPS), source: githubSource(env.MAPS_REPO, key('github')), limitBytes: Number(env.MAPS_CACHE_LIMIT_BYTES) }
    : undefined;
  cached = { env, deps: { db, mail, pepper: env.AUTH_PEPPER, maps, rooms: durableRooms(env.ROOMS), bus: { SG: ltaSource(key('lta'), edgeKeep) } } };
  return cached.deps;
}

export { FamilyRoom } from './room';
export default createApp((env) => deps(env as Bindings));
