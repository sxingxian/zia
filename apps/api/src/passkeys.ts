// Signing in with a fingerprint, a face or the screen lock. The phone makes a pair of keys and gives us the public one;
// to sign in, it signs a question of ours. What it signed is checked by @simplewebauthn/server.
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from '@simplewebauthn/server';
import { hmac, sha256 } from './crypto';
import { hex } from './db';
import { KeyMissing, printsIn, type WithKey } from './keys';

const GOOD_FOR = 5 * 60; // seconds to answer a question
export const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// A question carries its own end and our mark, so nothing is written down for people who only open the sign-in screen.
// `who`: '' to sign in, or the person who adds a phone. That it is answered once only is seen to in the database.
export async function ask(pepper: string, who: string, now = Date.now()) {
  const head = crypto.getRandomValues(new Uint8Array(20));
  new DataView(head.buffer).setUint32(16, Math.floor(now / 1000) + GOOD_FOR);
  const out = new Uint8Array(52);
  out.set(head); out.set(await mark(pepper, who, head), 20);
  return out;
}
const mark = (pepper: string, who: string, head: Uint8Array) => hmac(pepper, `passkey:${who}:${b64(head)}`);
async function ours(pepper: string, who: string, said: string, now = Date.now()) {
  let q: Uint8Array;
  try { q = unb64(said); } catch { return false; }
  if (q.length !== 52 || new DataView(q.buffer).getUint32(16) < now / 1000) return false;
  const good = await mark(pepper, who, q.subarray(0, 20));
  return q.subarray(20).reduce((d, x, i) => d | (x ^ good[i]!), 0) === 0;
}

// Which apps may ask in our name: those signed with a certificate that the portal knows
export const signers = (key: WithKey) => (): Promise<string[]> => key(async (text) => printsIn(text) ?? []).catch((e) => { if (e instanceof KeyMissing) return []; throw e; });
const origins = (prints: string[]) => prints.map((p) => `android:apk-key-hash:${b64(Uint8Array.from(p.split(':'), (x) => parseInt(x, 16)))}`);
// Android asks our address for this before it lets the app use our passkeys
export const assetLinks = (app: string, prints: string[]) => (prints.length ? [{ relation: ['delegate_permission/common.get_login_creds', 'delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: app, sha256_cert_fingerprints: prints } }] : []);

const site = (url: string, prints: string[]) => ({ expectedRPID: new URL(url).hostname, expectedOrigin: [new URL(url).origin, ...origins(prints)], requireUserVerification: true });

export async function toSignIn(url: string, pepper: string) {
  return generateAuthenticationOptions({ rpID: new URL(url).hostname, challenge: (await ask(pepper, '')) as Uint8Array<ArrayBuffer>, userVerification: 'required', timeout: GOOD_FOR * 1000 });
}
export async function toAdd(url: string, pepper: string, me: { id: string; email: string; name: string | null }, have: string[]) {
  return generateRegistrationOptions({
    rpName: 'Zia', rpID: new URL(url).hostname, userID: new TextEncoder().encode(me.id), userName: me.email, userDisplayName: me.name ?? me.email,
    challenge: (await ask(pepper, me.id)) as Uint8Array<ArrayBuffer>, attestationType: 'none', timeout: GOOD_FOR * 1000,
    excludeCredentials: have.map((id) => ({ id })), authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
}

export type Known = { user: string; key: Uint8Array<ArrayBuffer>; counter: number };
// Both checks answer with the question's hash too, so that the database takes each question once. Null: this was not
// signed by that phone, not for us, or too late.
export async function signedBy(url: string, prints: string[], pepper: string, response: AuthenticationResponseJSON, k: Known) {
  let asked = '';
  const whose = response.response.userHandle; // the phone also says whose passkey it is; it must be the one we know
  try {
    if (whose && new TextDecoder().decode(unb64(whose)) !== k.user) return null;
    const r = await verifyAuthenticationResponse({ ...site(url, prints), response, expectedChallenge: (q) => ours(pepper, '', (asked = q)), credential: { id: response.id, publicKey: k.key, counter: k.counter } });
    return r.verified ? { counter: r.authenticationInfo.newCounter, ask: hex(await sha256(asked)) } : null;
  } catch { return null; }
}
export async function madeBy(url: string, prints: string[], pepper: string, user: string, response: RegistrationResponseJSON) {
  let asked = '';
  try {
    const r = await verifyRegistrationResponse({ ...site(url, prints), response, expectedChallenge: (q) => ours(pepper, user, (asked = q)) });
    return r.verified ? { ...r.registrationInfo.credential, ask: hex(await sha256(asked)) } : null;
  } catch { return null; }
}
