// A browser may be anyone's, so photos are only in its memory
import { printOf } from '../print';
import type { Kept } from './moments';
export type Size = 'small' | 'big' | 'full';
export type From = { space: string; by: string };
const held = new Map<string, { uri: string; data: Uint8Array }>();
const drop = (k: string) => { const h = held.get(k); if (h) URL.revokeObjectURL(h.uri); held.delete(k); };
const waits = new Set<string>(); // larger ones that our server does not have yet
export const files = {
  start(_me: string) { /* nothing is kept */ },
  find: (id: string, size: Size): string | null => held.get(`${id}.${size}`)?.uri ?? null,
  async write(id: string, size: Size, data: Uint8Array, _to: 'waits' | 'copy' | From) {
    const uri = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }));
    held.set(`${id}.${size}`, { uri, data });
    return uri;
  },
  async adopt(id: string, size: Size, uri: string) { const data = new Uint8Array(await (await fetch(uri)).arrayBuffer()); await files.write(id, size, data, 'waits'); waits.add(id); return data.length; },
  unsent: () => [...waits],
  bytes: async (id: string, size: Size) => held.get(`${id}.${size}`)?.data ?? null,
  body: (id: string, size: Size): Blob | null => { const h = held.get(`${id}.${size}`); return h ? new Blob([h.data as Uint8Array<ArrayBuffer>]) : null; },
  restore(_id: string, _size: Size, _uri: string, _from: From) {},
  // only in trials: a browser has no chat, so there is no lock
  locked: async (_space: string, id: string, size: Size, _key: string) => { const body = files.body(id, size); return body && { body, done() {} }; },
  printLocked: (id: string, size: Size, _key: string) => printOf(held.get(`${id}.${size}`)!.data),
  async unlock(id: string, size: Size, b: Uint8Array, _key: string, print: string, from: From) { if ((await printOf(b)) !== print) throw new Error('another photo'); return files.write(id, size, b, from); },
  async drop(id: string, size: Size) { waits.delete(id); drop(`${id}.${size}`); },
  async base64(id: string, size: Size) { const h = held.get(`${id}.${size}`); return h ? btoa(Array.from(h.data, (x) => String.fromCharCode(x)).join('')) : null; },
  async sent(id: string, sizes: readonly Size[], _from?: From) { if (sizes.includes('full')) waits.delete(id); },
  async keep(ids: Set<string>, _stays: (k: Kept) => boolean) { for (const k of [...held.keys()]) if (!ids.has(k.slice(0, 36))) { drop(k); waits.delete(k.slice(0, 36)); } },
  async forget(id: string) { for (const size of ['small', 'big', 'full']) drop(`${id}.${size}`); },
  async clear(_chatToo: boolean) { waits.clear(); for (const k of [...held.keys()]) drop(k); },
};
