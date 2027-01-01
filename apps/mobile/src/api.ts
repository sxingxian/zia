import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { fetch as streamingFetch } from 'expo/fetch';
import type { ApiError, Said, Told } from '@zia/shared';
import { TRIAL, trialApi, trialSocket, trialUrl } from './trial';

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

// `as`: other headers than the session's
export async function api<T>(path: string, init: { method?: string; body?: unknown; as?: Record<string, string>; wait?: number } = {}): Promise<T> {
  if (TRIAL) return trialApi<T>(path, init.body);
  const headers: Record<string, string> = { 'x-zia-csrf': '1', ...(init.as ?? (await auth())) };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  const stop = new AbortController(); // a phone in a pocket would wait for ever on a net that comes and goes
  const timer = setTimeout(() => stop.abort(), init.wait ?? 30_000);
  try {
    res = await fetch(`${base}/api/v1${path}`, {
      signal: stop.signal,
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    clearTimeout(timer);
    throw offline();
  }
  const json = await res.json().catch(() => null);
  clearTimeout(timer);
  if (!res.ok) throw refused(res.status, json);
  return json as T;
}

// A large file, as it is
export async function upload(path: string, file: Blob | Uint8Array) {
  if (TRIAL) return void (await trialApi(path));
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 300_000);
  try {
    const res = await streamingFetch(`${base}/api/v1${path}`, { method: 'PUT', headers: { 'x-zia-csrf': '1', 'content-type': file instanceof Uint8Array ? 'application/octet-stream' : 'image/jpeg', ...(await auth()) }, credentials: 'same-origin', signal: stop.signal, body: file as Blob | Uint8Array<ArrayBuffer> }).catch(() => { throw offline(); });
    if (!res.ok) throw refused(res.status, await res.json().catch(() => null));
  } finally { clearTimeout(timer); }
}

// Where this phone is, with a sharing pass instead of the session. Null: the pass has ended.
export const sendHere = (pass: string, said: Said) =>
  api<Told>('/here', { body: said, as: { authorization: `Bearer ${pass}` } }).catch((e) => { if (e instanceof HttpError && e.status === 401) return null; throw e; });

const QUIET = 30_000; // ms without a single byte: the line is dead, as after a while in the background. Nothing else would say so

// Another way for the bytes than through the app, piece by piece (maps/disk.ts)
export type Into = (url: string, headers: Record<string, string>, signal: AbortSignal, onBytes: (n: number) => void) => Promise<Uint8Array>;
// A file, with progress. Gives up as soon as more than `max` bytes arrive, or none any more.
export async function download(path: string, signal: AbortSignal, max: number, onBytes?: (n: number) => void, into?: Into) {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined, give = (_: Error) => {};
  const over = new Promise<never>((_, no) => { give = no; });
  const end = () => { give(offline()); stop.abort(); };
  const alive = () => { clearTimeout(timer); timer = setTimeout(end, QUIET); };
  signal.addEventListener('abort', end, { once: true });
  if (signal.aborted) end(); else alive();
  try {
    return await Promise.race([over, fetchAll(path, stop, max, (n) => { if (stop.signal.aborted) return; alive(); onBytes?.(n); }, into)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', end);
  }
}
async function fetchAll(path: string, stop: AbortController, max: number, onBytes: (n: number) => void, into?: Into) {
  const { signal } = stop;
  let [url, headers] = [`${base}/api/v1${path}`, await auth()];
  if (TRIAL) {
    const t = await trialUrl(path, signal);
    if ('bytes' in t) return t.bytes;
    if ('json' in t) return new TextEncoder().encode(JSON.stringify(t.json));
    [url, headers] = [t.url, t.headers ?? {}];
  }
  if (into) {
    try {
      return await into(url, headers, signal, (n) => { if (n > max) stop.abort(); else onBytes(n); });
    } catch (e) {
      if (signal.aborted || !/status: \d/.test(String(e))) throw e;
      // refused: asked once more below, as only the answer itself says why
    }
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
    onBytes(size);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// The live line of a space. The phone app proves who it is with its token, the web app with its cookie.
export async function socket(path: string, on: { open(): void; message(text: string): void; close(code: number): void }) {
  if (TRIAL) return trialSocket(path, on);
  const url = `${(native ? base : window.location.origin).replace(/^http/, 'ws')}/api/v1${path}`;
  const WithHeaders = WebSocket as unknown as new (url: string, protocols: undefined, o: { headers: Record<string, string> }) => WebSocket;
  const ws = native ? new WithHeaders(url, undefined, { headers: await auth() }) : new WebSocket(url);
  ws.onopen = () => on.open();
  ws.onmessage = (e) => { if (typeof e.data === 'string') on.message(e.data); };
  ws.onclose = (e) => on.close(e.code);
  return { send: (text: string) => { if (ws.readyState === WebSocket.OPEN) ws.send(text); }, close: () => ws.close() };
}
