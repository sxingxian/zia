// Zia Plus: what a purchase in Google Play is worth. A phone only hands over Google's name for its purchase; whether
// it is paid, until when and for whom is asked of Google here. The price is Google's to say, never ours.
// https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2
import { PLUS } from '@zia/shared';
import { KeyMissing, KeyRefused, type WithKey } from './keys';

export type PlayKey = { client_email: string; private_key: string; private_key_id: string };
export type Bought = { state: 'pending' | 'on' | 'unpaid' | 'ended'; until: string | null; renews: boolean; told: boolean; account: string | null };
export type Shop = {
  ready(): Promise<boolean>; // false: nothing may be bought, because we could not check it
  look(token: string): Promise<Bought | null>; // null: Google does not know it, or it is not for Zia Plus
  tell(token: string): Promise<void>; // that we have it
};

const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLUS.app}/purchases`;
const b64 = (b: Uint8Array | string) => btoa(typeof b === 'string' ? b : String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// The file that Google gives for a service account, or null. Only these three fields are kept; where to sign in is
// never taken from it.
export function playKey(text: string): PlayKey | null {
  try {
    const k = JSON.parse(text) as Partial<PlayKey> & { type?: string };
    return /^[\w.-]{1,100}@[\w.-]{1,100}\.iam\.gserviceaccount\.com$/.test(k.client_email ?? '') && /^-----BEGIN PRIVATE KEY-----[A-Za-z0-9+/=\s]{800,3500}-----END PRIVATE KEY-----\s*$/.test(k.private_key ?? '') && /^[0-9a-f]{8,64}$/.test(k.private_key_id ?? '')
      ? { client_email: k.client_email!, private_key: k.private_key!, private_key_id: k.private_key_id! } : null;
  } catch { return null; }
}

// Signs in as the service account, for an hour
export async function playSignIn(key: PlayKey, f: typeof fetch = fetch, now = Date.now()): Promise<string> {
  const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const rsa = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']).catch(() => { throw new KeyRefused('play key'); });
  const iat = Math.floor(now / 1000), url = 'https://oauth2.googleapis.com/token';
  const text = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.private_key_id }))}.${b64(JSON.stringify({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: url, iat, exp: iat + 3600 }))}`;
  const signed = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', rsa, new TextEncoder().encode(text)));
  const res = await f(url, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${text}.${b64(signed)}` }), signal: AbortSignal.timeout(8_000) });
  if (res.status === 400 || res.status === 401) throw new KeyRefused(`google sign-in ${res.status}`);
  if (!res.ok) throw new Error(`google sign-in ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}
export const askPlay = (pass: string, path: string, init: RequestInit = {}, f: typeof fetch = fetch) =>
  f(`${API}/${path}`, { ...init, headers: { authorization: `Bearer ${pass}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(8_000) });

type V2 = {
  subscriptionState?: string; acknowledgementState?: string;
  lineItems?: { productId?: string; expiryTime?: string; autoRenewingPlan?: { autoRenewEnabled?: boolean } }[];
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  outOfAppPurchaseContext?: { expiredExternalAccountIdentifiers?: { obfuscatedExternalAccountId?: string } };
};
const STATES: Record<string, Bought['state']> = {
  PENDING: 'pending', ACTIVE: 'on', CANCELED: 'on', // cancelled, but paid until the end
  IN_GRACE_PERIOD: 'unpaid', ON_HOLD: 'unpaid', PAUSED: 'unpaid',
};

export function playShop(withKey: WithKey, f: typeof fetch = fetch, now = Date.now): Shop {
  let pass: { key: string; text: string; until: number } | undefined;
  const ask = (path: string, init?: RequestInit) => withKey(async (key) => {
    if (pass?.key !== key || pass.until < now()) {
      const k = playKey(key);
      if (!k) throw new KeyRefused('play key');
      pass = { key, text: await playSignIn(k, f, now()), until: now() + 50 * 60_000 };
    }
    const res = await askPlay(pass.text, path, init, f);
    if (res.status === 401 || res.status === 403) { pass = undefined; throw new KeyRefused(`play ${res.status}`); }
    return res;
  });
  return {
    ready: () => withKey(async () => true).catch((e) => { if (e instanceof KeyMissing || e instanceof KeyRefused) return false; throw e; }),
    async look(token) {
      const res = await ask(`subscriptionsv2/tokens/${encodeURIComponent(token)}`);
      if ([400, 404, 410].includes(res.status)) return null;
      if (!res.ok) throw new Error(`play ${res.status}`);
      const v = (await res.json()) as V2, item = v.lineItems?.find((x) => x.productId === PLUS.product);
      if (!item) return null;
      const state = STATES[v.subscriptionState?.replace('SUBSCRIPTION_STATE_', '') ?? ''] ?? 'ended', until = item.expiryTime && !Number.isNaN(Date.parse(item.expiryTime)) ? new Date(item.expiryTime).toISOString() : null;
      return {
        state: state === 'on' && (!until || Date.parse(until) <= now()) && v.subscriptionState === 'SUBSCRIPTION_STATE_CANCELED' ? 'ended' : state, until,
        renews: !!item.autoRenewingPlan?.autoRenewEnabled && v.subscriptionState !== 'SUBSCRIPTION_STATE_CANCELED',
        told: v.acknowledgementState !== 'ACKNOWLEDGEMENT_STATE_PENDING',
        // bought again in Google Play itself: then only the last one says for whom
        account: v.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? v.outOfAppPurchaseContext?.expiredExternalAccountIdentifiers?.obfuscatedExternalAccountId ?? null,
      };
    },
    async tell(token) {
      const res = await ask(`subscriptions/${PLUS.product}/tokens/${encodeURIComponent(token)}:acknowledge`, { method: 'POST', body: '{}' });
      if (!res.ok) throw new Error(`play acknowledge ${res.status}`);
    },
  };
}
