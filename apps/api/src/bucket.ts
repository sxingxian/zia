// Where the photos of moments are: a private bucket at Backblaze B2 (its S3 way of speaking). Each one is locked here before
// it goes there, so Backblaze holds nothing it can open. The key for the bucket is added in the admin portal (keys.ts), the
// lock comes from KEYS_SECRET: if that is lost, so are the photos.
import { AwsClient } from 'aws4fetch';
import { KeyRefused, type WithKey } from './keys';

export type Bucket = { put(name: string, data: Uint8Array): Promise<void>; get(name: string): Promise<Uint8Array | null>; drop(folder: string): Promise<void>; used(): Promise<Used> };
export type Used = { bytes: number; more: boolean }; // more: it holds more than was counted
const NEEDS = ['listFiles', 'readFiles', 'writeFiles', 'deleteFiles'];
const WAIT = 60_000;
const PAGES = 40; // of 1,000 photos each: Cloudflare's free plan lets one request ask 50 times
type Way = { at: string; ask: AwsClient };

// `keyID:applicationKey`, of a key that opens one bucket only: so a mistake cannot reach anything else there
export async function wayTo(key: string, f: typeof fetch = fetch): Promise<Way> {
  const [id, secret, more] = key.split(':');
  if (!id || !secret || more !== undefined) throw new KeyRefused('photos');
  const res = await f('https://api.backblazeb2.com/b2api/v4/b2_authorize_account', { headers: { authorization: `Basic ${btoa(`${id}:${secret}`)}` }, signal: AbortSignal.timeout(8_000) });
  if (res.status === 400 || res.status === 401) throw new KeyRefused('photos');
  if (!res.ok) throw new Error(`Backblaze: ${res.status}`);
  const { s3ApiUrl, allowed } = ((await res.json()) as { apiInfo: { storageApi: { s3ApiUrl: string; allowed: { buckets: { name: string | null }[] | null; capabilities: string[] } } } }).apiInfo.storageApi;
  const only = allowed.buckets?.length === 1 ? allowed.buckets[0]!.name : null;
  if (!only || NEEDS.some((x) => !allowed.capabilities.includes(x)) || !/^https:\/\/s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(s3ApiUrl)) throw new KeyRefused('photos');
  return { at: `${s3ApiUrl}/${only}`, ask: new AwsClient({ accessKeyId: id, secretAccessKey: secret, service: 's3', region: s3ApiUrl.split('.')[1]!, retries: 0 }) };
}

export function photoBucket(withKey: WithKey, secret: string, f: typeof fetch = fetch): Bucket {
  const ways = new Map<string, Promise<Way>>();
  const say = <T,>(path: string, init: RequestInit, then: (res: Response) => Promise<T>) => withKey(async (key) => {
    let way = ways.get(key);
    if (!way) { ways.clear(); ways.set(key, (way = wayTo(key, f))); way.catch(() => ways.delete(key)); }
    const { at, ask } = await way;
    const res = await f(await ask.sign(at + path, { ...init, signal: AbortSignal.timeout(WAIT) }));
    if (res.ok || res.status === 404) return then(res);
    const why = await res.text();
    if (/InvalidAccessKeyId|SignatureDoesNotMatch/.test(why)) throw new KeyRefused('photos');
    throw new Error(`Backblaze: ${res.status} ${/<Code>(\w+)</.exec(why)?.[1] ?? ''}`); // never the address: it says which family
  });

  let made: Promise<CryptoKey> | undefined;
  const lock = () => (made ??= (async () => {
    if (!/^[0-9a-f]{64}$/i.test(secret ?? '')) throw new Error('KEYS_SECRET must be 64 hex characters (openssl rand -hex 32)');
    const raw = await crypto.subtle.importKey('raw', Uint8Array.from(secret.match(/../g)!, (x) => parseInt(x, 16)), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode('zia photos 1') }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  })());
  // the name is part of the lock: one photo put in the place of another does not open
  const params = (iv: Uint8Array<ArrayBuffer>, name: string) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(name) });

  return {
    async put(name, data) {
      const iv = crypto.getRandomValues(new Uint8Array(12)), sealed = new Uint8Array(await crypto.subtle.encrypt(params(iv, name), await lock(), data as Uint8Array<ArrayBuffer>));
      const body = new Uint8Array(iv.length + sealed.length);
      body.set(iv); body.set(sealed, iv.length);
      await say(`/${name}`, { method: 'PUT', body, headers: { 'content-type': 'application/octet-stream' } }, async (res) => { if (!res.ok) throw new Error('Backblaze: 404'); });
    },
    async get(name) {
      const b = await say(`/${name}`, {}, async (res) => (res.ok ? new Uint8Array(await res.arrayBuffer()) : null));
      return b && new Uint8Array(await crypto.subtle.decrypt(params(b.slice(0, 12), name), await lock(), b.subarray(12)));
    },
    async used() {
      let bytes = 0, from = '';
      for (let i = 0; i < PAGES; i++) {
        const text = await say(`?versions${from}`, {}, (res) => { if (!res.ok) throw new Error('Backblaze: 404'); return res.text(); });
        for (const [, n] of text.matchAll(/<Size>(\d+)<\/Size>/g)) bytes += Number(n);
        const [name, version] = ['NextKeyMarker', 'NextVersionIdMarker'].map((x) => new RegExp(`<${x}>([^<]+)</${x}>`).exec(text)?.[1]);
        if (!text.includes('<IsTruncated>true</IsTruncated>') || !name) return { bytes, more: false };
        from = `&key-marker=${encodeURIComponent(name)}${version ? `&version-id-marker=${encodeURIComponent(version)}` : ''}`;
      }
      return { bytes, more: true };
    },
    // All of one photo. A bucket there keeps what was deleted by name, so each version is deleted by its number
    async drop(folder) {
      const all = await say(`?versions&prefix=${folder}/`, {}, async (res) => [...(res.ok ? await res.text() : '').matchAll(/<Key>([^<]+)<\/Key>\s*<VersionId>([^<]+)</g)]);
      if (!all.length) return;
      const body = `<Delete><Quiet>true</Quiet>${all.map(([, name, version]) => `<Object><Key>${name}</Key><VersionId>${version}</VersionId></Object>`).join('')}</Delete>`;
      const { createHash } = await import('node:crypto');
      await say('?delete', { method: 'POST', body, headers: { 'content-md5': createHash('md5').update(body).digest('base64') } }, async (res) => { if (!res.ok || (await res.text()).includes('<Error>')) throw new Error('Backblaze: not deleted'); });
    },
  };
}
