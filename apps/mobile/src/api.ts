import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { fetch as streamingFetch } from 'expo/fetch';
import type { ApiError } from '@zia/shared';
import { TRIAL, trialApi, trialUrl } from './trial';

// Web runs on the same origin as the API and signs in with an http-only cookie.
// The phone app keeps a bearer token in the Keychain / Keystore.
const native = Platform.OS !== 'web';
const base = native ? String(Constants.expoConfig?.extra?.apiUrl ?? '') : '';
const KEY = 'zia.session';

export const tokenStore = {
  get: () => (native ? SecureStore.getItemAsync(KEY) : Promise.resolve(null)),
  set: (t: string) => (native ? SecureStore.setItemAsync(KEY, t) : Promise.resolve()),
  clear: () => (native ? SecureStore.deleteItemAsync(KEY) : Promise.resolve()),
};

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

async function auth(): Promise<Record<string, string>> {
  if (!native) return {};
  const t = await tokenStore.get();
  return { 'x-zia-client': 'native', ...(t ? { authorization: `Bearer ${t}` } : {}) };
}

const offline = () => new HttpError(0, 'offline', 'Can’t reach Zia. Check your connection.');
const refused = (status: number, json: unknown) => {
  const e = (json as ApiError | null)?.error;
  return new HttpError(status, e?.code ?? 'server', e?.message ?? 'Something went wrong.');
};

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (TRIAL) return trialApi<T>(path);
  const headers: Record<string, string> = { 'x-zia-csrf': '1', ...(await auth()) };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    throw offline();
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw refused(res.status, json);
  return json as T;
}

// A file, with progress. Gives up as soon as more than `max` bytes arrive.
export async function download(path: string, signal: AbortSignal, max: number, onBytes?: (n: number) => void) {
  let [url, headers] = [`${base}/api/v1${path}`, await auth()];
  if (TRIAL) {
    const t = await trialUrl(path, signal);
    if ('json' in t) return new TextEncoder().encode(JSON.stringify(t.json));
    [url, headers] = [t.url, t.headers ?? {}];
  }
  const res = await streamingFetch(url, { headers, credentials: 'same-origin', signal });
  if (!res.ok || !res.body) throw refused(res.status, await res.json().catch(() => null));
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    if (size > max) {
      void reader.cancel();
      throw new Error('more data than expected');
    }
    parts.push(r.value);
    onBytes?.(size);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
