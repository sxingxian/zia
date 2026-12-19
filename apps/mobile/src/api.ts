import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import type { ApiError } from '@zia/shared';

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

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-zia-csrf': '1' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (native) {
    headers['x-zia-client'] = 'native';
    const t = await tokenStore.get();
    if (t) headers.authorization = `Bearer ${t}`;
  }
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new HttpError(0, 'offline', 'Can’t reach Zia. Check your connection.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = (json as ApiError | null)?.error;
    throw new HttpError(res.status, e?.code ?? 'server', e?.message ?? 'Something went wrong.');
  }
  return json as T;
}
