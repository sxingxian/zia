import { createApp, type Deps } from './app';
import { edgeKeep, ltaSource } from './bus';
import { neonDb } from './db';
import { resendMailer, type Mailer } from './email';
import { githubSource, r2Store } from './maps';
import { durableRooms, type FamilyRoom } from './room';

export type Bindings = {
  DATABASE_URL: string; // zia_api role: row-level security applies
  AUTH_PEPPER: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM: string;
  ENVIRONMENT: 'production' | 'development';
  ROOMS: DurableObjectNamespace<FamilyRoom>; // live places, one object per space
  MAPS?: R2Bucket; // 3D map pack cache
  MAPS_REPO: string; // GitHub repo whose releases hold the packs
  MAPS_GITHUB_TOKEN?: string; // optional: raises the GitHub API limit for the version check
  MAPS_CACHE_LIMIT_BYTES: string;
  LTA_ACCOUNT_KEY?: string; // Singapore bus times (LTA DataMall); without it they are off
};

let cached: { env: Bindings; deps: Deps } | undefined;

function deps(env: Bindings): Deps {
  if (cached?.env === env) return cached.deps;
  if (!env.DATABASE_URL || !env.AUTH_PEPPER || env.AUTH_PEPPER.length < 32) throw new Error('Worker secrets missing');
  let mail: Mailer;
  if (env.RESEND_API_KEY) mail = resendMailer(env.RESEND_API_KEY, env.EMAIL_FROM);
  else if (env.ENVIRONMENT === 'development') mail = async (to, code) => console.log(`[dev] sign-in code for ${to}: ${code}`);
  else throw new Error('RESEND_API_KEY missing');
  const maps = env.MAPS
    ? { store: r2Store(env.MAPS), source: githubSource(env.MAPS_REPO, env.MAPS_GITHUB_TOKEN), limitBytes: Number(env.MAPS_CACHE_LIMIT_BYTES) }
    : undefined;
  cached = { env, deps: { db: neonDb(env.DATABASE_URL), mail, pepper: env.AUTH_PEPPER, maps, rooms: durableRooms(env.ROOMS), bus: env.LTA_ACCOUNT_KEY ? { SG: ltaSource(env.LTA_ACCOUNT_KEY, edgeKeep) } : {} } };
  return cached.deps;
}

export { FamilyRoom } from './room';
export default createApp((env) => deps(env as Bindings));
