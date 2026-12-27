import { INVITE_ALPHABET, NIKO_CODE } from '@zia/shared';

const enc = new TextEncoder();

export async function sha256(s: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

// keyed hash: a leaked database alone cannot be brute-forced for 6-digit codes
export async function hmac(pepper: string, s: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(s)));
}

// uniform pick from an alphabet (rejection sampling, no modulo bias)
function pick(alphabet: string, n: number) {
  const limit = 256 - (256 % alphabet.length);
  let out = '';
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      if (b < limit && out.length < n) out += alphabet[b % alphabet.length];
    }
  }
  return out;
}

export const newEmailCode = () => pick('0123456789', 6);
export const newInviteCode = () => pick(INVITE_ALPHABET, 10);
// The code of an event: worked out, so that whoever started it can see it again although only its hash is kept
export async function eventCode(pepper: string, space: string, round: number) {
  let out = '';
  for (let n = 0; out.length < 10; n++) for (const b of await hmac(pepper, `event:${space}:${round}:${n}`)) if (b < 256 - (256 % INVITE_ALPHABET.length) && out.length < 10) out += INVITE_ALPHABET[b % INVITE_ALPHABET.length];
  return out;
}
export const newNikoCode = () => pick(INVITE_ALPHABET, NIKO_CODE);

export const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const newSessionToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const newTripId = () => base64url(crypto.getRandomValues(new Uint8Array(16)));

// To know a photo again
export const printOf = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, '0')).join('');

// The promise a phone makes about a message before anyone here can read it (`promise` in apps/mobile/modules/zia-lock/rust/src/lib.rs).
// Each part with its length before it, so that no two messages can look the same
export async function promiseOf(k: string, ...parts: string[]) {
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(k), (c) => c.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const all = parts.flatMap((p) => { const b = enc.encode(p), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, b.length); return [...n, ...b]; });
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new Uint8Array(all)))));
}
