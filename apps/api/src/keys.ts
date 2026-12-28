// Keys for outside services. An admin adds them in the portal (apps/admin), which tests, encrypts and saves them;
// the API reads them here. The secret that opens them (KEYS_SECRET) is only in the two Workers, never in the database.
import { hex, type Db } from './db';
import { wayTo } from './bucket';
import { askPlay, playKey, playSignIn } from './plus';

export const KEY_NAMES = ['lta', 'tfl', 'resend', 'play', 'photos', 'passkeys', 'review', 'github'] as const;
export type KeyName = (typeof KEY_NAMES)[number];
export class KeyMissing extends Error {}
export class KeyRefused extends Error {} // the service does not take the key
export type WithKey = <T>(ask: (key: string) => Promise<T>) => Promise<T>;

const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

async function lock(secret: string) {
  const raw = /^[0-9a-f]{64}$/i.test(secret ?? '') ? unhex(secret) : null;
  if (!raw) throw new Error('KEYS_SECRET must be 64 hex characters (openssl rand -hex 32)');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
// the name is part of the lock: one key's row copied over another's does not open
type Sealed = KeyName | 'purchase'; // a purchase of Zia Plus (plus.ts) is sealed the same way
const params = (iv: Uint8Array<ArrayBuffer>, name: Sealed) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`zia-key:${name}`) });

export async function seal(secret: string, name: Sealed, key: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(params(iv, name), await lock(secret), new TextEncoder().encode(key));
  return { iv: hex(iv), sealed: hex(new Uint8Array(sealed)) };
}
export async function open(secret: string, name: Sealed, iv: string, sealed: string) {
  return new TextDecoder().decode(await crypto.subtle.decrypt(params(unhex(iv), name), await lock(secret), unhex(sealed)));
}

const KEPT = 3_600_000; // a key is read once an hour, so that using it does not keep the database awake
const AGAIN = 60_000; // and one that is missing or refused once a minute, so that a new one works soon

// Hands out the keys. `local` are the ones from .dev.vars, for development without a portal.
export function keyring(db: Db, secret: string, local: Partial<Record<KeyName, string>> = {}, now = Date.now) {
  type Held = { version: number; key: string | null; until: number };
  const held = new Map<KeyName, Held>();

  const works = (name: KeyName, version: number, ok: boolean) =>
    db.run(null, 'select app.service_key_works($1, $2, $3)', [name, version, ok]).catch((e) => console.error('keys:', (e as Error).message));

  async function read(name: KeyName) {
    const [r] = await db.run<{ version: number; iv: string; sealed: string; refused: boolean }>(null,
      "select version, encode(iv, 'hex') as iv, encode(sealed, 'hex') as sealed, refused from app.service_key($1)", [name]);
    if (!r) return null;
    const key = await open(secret, name, r.iv, r.sealed).catch(() => null); // another KEYS_SECRET than the portal's
    if (key === null) { console.error(`keys: ${name} does not open`); await works(name, r.version, false); }
    return { ...r, key };
  }

  return (name: KeyName): WithKey => async (ask) => {
    if (local[name]) return ask(local[name]);
    let h = held.get(name);
    let wasRefused = false;
    if (!h || h.until <= now()) {
      const r = await read(name);
      wasRefused = !!r?.refused;
      h = { version: r?.version ?? 0, key: r?.key ?? null, until: now() + (r?.key ? KEPT : AGAIN) };
      held.set(name, h);
    }
    if (!h.version) throw new KeyMissing(name);
    if (h.key === null) throw new KeyRefused(name);
    try {
      const answer = await ask(h.key);
      if (wasRefused) await works(name, h.version, true);
      return answer;
    } catch (e) {
      if (!(e instanceof KeyRefused)) throw e;
      const r = await read(name); // perhaps it was replaced a moment ago
      if (r?.key && r.version !== h.version) {
        held.set(name, { version: r.version, key: r.key, until: now() + KEPT });
        return ask(r.key);
      }
      held.set(name, { ...h, key: null, until: now() + AGAIN });
      await works(name, h.version, false);
      throw e;
    }
  };
}

// Transport for London says "too many" (429) to a wrong key as well, so only the words tell
export const tflRefuses = async (res: Response) => res.status === 401 || (res.status === 429 && /invalid app_?key/i.test(await res.text()));

// The SHA-256 fingerprints of the certificates that sign Zia for Android (passkeys.ts); null if it is anything else
const PRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
export const printsIn = (text: string) => { const all = text.toUpperCase().split(/[\s,;]+/).filter(Boolean); return all.length && all.length <= 5 && all.every((p) => PRINT.test(p)) ? all : null; };

// Google's reviewers must be able to sign in, and they have no inbox of ours. An admin gives them one address and a code
// that stays the same. The address ends in what no real address can end in, so this never opens a person's account; all
// limits of codes sent by email count here too.
const NOWHERE = '@zia.invalid';
export const reviewIn = (text: string) => { const m = /^(\d{6}):([a-z0-9._-]{8,60}@zia\.invalid)$/.exec(text); return m && { code: m[1]!, email: m[2]! }; };
export const goesNowhere = (email: string) => email.endsWith(NOWHERE);
export const reviewer = (key: WithKey) => (email: string): Promise<string | null> =>
  key(async (text) => { const r = reviewIn(text); return r?.email === email ? r.code : null; }).catch((e) => { if (e instanceof KeyMissing) return null; throw e; });

// Tries a key before it is saved, with a question that changes nothing
export async function tryKey(name: KeyName, key: string, f: typeof fetch = fetch): Promise<'works' | 'refused' | 'down'> {
  const ask = {
    lta: () => f('https://datamall2.mytransport.sg/ltaodataservice/BusStops', { headers: { AccountKey: key, accept: 'application/json' }, signal: AbortSignal.timeout(8_000) }),
    tfl: () => f('https://api.tfl.gov.uk/Line/Meta/Modes', { headers: { app_key: key, accept: 'application/json', 'user-agent': 'bus-times/1.0' }, signal: AbortSignal.timeout(8_000) }),
    resend: () => f('https://api.resend.com/domains', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8_000) }),
    // nobody's purchase: the answer only tells whether this account may ask
    play: async () => { const k = playKey(key); return k ? askPlay(await playSignIn(k, f), 'subscriptionsv2/tokens/none', {}, f) : new Response(null, { status: 401 }); },
    photos: async () => { await wayTo(key, f); return new Response(null); },
    passkeys: async () => new Response(null, { status: printsIn(key) ? 200 : 401 }), // no key but fingerprints: only their form can be wrong
    review: async () => new Response(null, { status: reviewIn(key) ? 200 : 401 }), // ours, so only its form can be wrong
    github: () => f('https://api.github.com/rate_limit', { headers: { authorization: `Bearer ${key}`, 'user-agent': 'zia-admin' }, signal: AbortSignal.timeout(8_000) }),
  }[name];
  try {
    const res = await ask();
    if (res.ok) return 'works';
    if (name === 'play') return res.status === 401 || res.status === 403 ? 'refused' : [400, 404, 410].includes(res.status) ? 'works' : 'down';
    if (name === 'tfl') return (await tflRefuses(res)) ? 'refused' : 'down'; // its other refusals are not about the key
    // a key that may only send emails, the best kind, is told so when it asks for anything else
    if (name === 'resend' && res.status === 401 && /only send emails/i.test(await res.text())) return 'works';
    return res.status < 500 && res.status !== 408 && res.status !== 429 ? 'refused' : 'down';
  } catch (e) {
    return e instanceof KeyRefused ? 'refused' : 'down';
  }
}
