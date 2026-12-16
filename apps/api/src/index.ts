import { createApp, type Deps } from './app';
import { neonDb } from './db';
import { resendMailer, type Mailer } from './email';

export type Bindings = {
  DATABASE_URL: string; // zia_api role: row-level security applies
  AUTH_PEPPER: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM: string;
  ENVIRONMENT: 'production' | 'development';
};

let cached: { env: Bindings; deps: Deps } | undefined;

function deps(env: Bindings): Deps {
  if (cached?.env === env) return cached.deps;
  if (!env.DATABASE_URL || !env.AUTH_PEPPER || env.AUTH_PEPPER.length < 32) throw new Error('Worker secrets missing');
  let mail: Mailer;
  if (env.RESEND_API_KEY) mail = resendMailer(env.RESEND_API_KEY, env.EMAIL_FROM);
  else if (env.ENVIRONMENT === 'development') mail = async (to, code) => console.log(`[dev] sign-in code for ${to}: ${code}`);
  else throw new Error('RESEND_API_KEY missing');
  cached = { env, deps: { db: neonDb(env.DATABASE_URL), mail, pepper: env.AUTH_PEPPER } };
  return cached.deps;
}

export default createApp((env) => deps(env as Bindings));
