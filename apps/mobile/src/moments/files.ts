// The photos on this phone. Copies are in the cache folder, which the phone may empty: our server has them. One that still
// waits to be sent is nowhere else, so it is kept where the system never clears.
import { Directory, File, Paths } from 'expo-file-system';

export type Size = 'small' | 'big' | 'full';
const folder = (own: boolean) => new Directory(own ? Paths.document : Paths.cache, 'moments');
const file = (own: boolean, id: string, size: Size) => { if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('name'); return new File(folder(own), `${id}.${size}.jpg`); };

export const files = {
  find(id: string, size: Size): string | null { for (const own of [true, false]) { const f = file(own, id, size); if (f.exists) return f.uri; } return null; },
  async write(id: string, size: Size, data: Uint8Array, own: boolean) {
    const d = folder(own);
    if (!d.exists) d.create({ intermediates: true });
    const f = file(own, id, size);
    f.write(data);
    return f.uri;
  },
  // A file that was just made, moved here without reading it: photos in full size are large
  async adopt(id: string, size: Size, uri: string) { const d = folder(true); if (!d.exists) d.create({ intermediates: true }); const f = file(true, id, size); if (f.exists) f.delete(); new File(uri).move(f); return f.size; },
  // Photos in full size that our server does not have yet
  unsent() { const d = folder(true); return d.exists ? d.list().filter((f) => f.name.endsWith('.full.jpg')).map((f) => f.name.slice(0, 36)) : []; },
  body(id: string): Blob | null { const f = file(true, id, 'full'); return f.exists ? (f as unknown as Blob) : null; },
  async sentFull(id: string, ok: boolean) { const f = file(true, id, 'full'), to = folder(false); if (!f.exists) return; if (!ok) return f.delete(); if (!to.exists) to.create({ intermediates: true }); const there = file(false, id, 'full'); if (there.exists) there.delete(); f.move(there); },
  async base64(id: string, size: Size) { const f = file(true, id, size); return f.exists ? f.base64() : null; },
  // It is with our server now
  async sent(id: string) { for (const size of ['small', 'big'] as const) { const f = file(true, id, size), to = folder(false); if (!f.exists) continue; if (!to.exists) to.create({ intermediates: true }); const there = file(false, id, size); if (there.exists) there.delete(); f.move(there); } },
  // Photos that were deleted, or are from a family this person has left, go from here too
  async keep(ids: Set<string>) { for (const own of [true, false]) { const d = folder(own); if (d.exists) for (const f of d.list()) if (f instanceof File && !ids.has(f.name.slice(0, 36))) f.delete(); } },
  async clear() { for (const own of [true, false]) { const d = folder(own); if (d.exists) d.delete(); } },
};
