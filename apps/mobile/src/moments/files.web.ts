// A browser may be anyone's, so photos are only in its memory
export type Size = 'small' | 'big' | 'full';
const held = new Map<string, { uri: string; data: Uint8Array }>();
const drop = (k: string) => { const h = held.get(k); if (h) URL.revokeObjectURL(h.uri); held.delete(k); };
const waits = new Set<string>(); // photos in full size that our server does not have yet
export const files = {
  find: (id: string, size: Size): string | null => held.get(`${id}.${size}`)?.uri ?? null,
  async write(id: string, size: Size, data: Uint8Array, _own: boolean) {
    const uri = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }));
    held.set(`${id}.${size}`, { uri, data });
    return uri;
  },
  async adopt(id: string, size: Size, uri: string) { const data = new Uint8Array(await (await fetch(uri)).arrayBuffer()); await files.write(id, size, data, true); waits.add(id); return data.length; },
  unsent: () => [...waits],
  body: (id: string): Blob | null => { const h = held.get(`${id}.full`); return h ? new Blob([h.data as Uint8Array<ArrayBuffer>]) : null; },
  async sentFull(id: string, ok: boolean) { waits.delete(id); if (!ok) drop(`${id}.full`); },
  async base64(id: string, size: Size) { const h = held.get(`${id}.${size}`); return h ? btoa(Array.from(h.data, (x) => String.fromCharCode(x)).join('')) : null; },
  async sent(_id: string) { /* it stays where it is */ },
  async keep(ids: Set<string>) { for (const k of [...held.keys()]) if (!ids.has(k.slice(0, 36))) { drop(k); waits.delete(k.slice(0, 36)); } },
  async clear() { waits.clear(); for (const k of [...held.keys()]) drop(k); },
};
