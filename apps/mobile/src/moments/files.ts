// The photos on this phone. Copies are in the cache folder, which the phone may empty: our server has them. One that still
// waits to be sent is nowhere else, so it is kept where the system never clears.
import { Directory, File, Paths } from 'expo-file-system';

export type Size = 'small' | 'big';
const folder = (own: boolean) => new Directory(own ? Paths.document : Paths.cache, 'moments');
const file = (own: boolean, id: string, size: Size) => { if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('name'); return new File(folder(own), `${id}.${size}.jpg`); };

export const files = {
  find(id: string, size: Size): string | null { for (const own of [true, false]) { const f = file(own, id, size); if (f.exists) return f.uri; } return null; },
  async write(id: string, size: Size, data: Uint8Array, own: boolean) {
    const d = folder(own);
    if (!d.exists) d.create({ intermediates: true });
    const f = file(own, id, size);
    await f.write(data); // whoever asked reads it next
    return f.uri;
  },
  async base64(id: string, size: Size) { const f = file(true, id, size); return f.exists ? f.base64() : null; },
  // It is with our server now
  async sent(id: string) { for (const size of ['small', 'big'] as const) { const f = file(true, id, size), to = folder(false); if (!f.exists) continue; if (!to.exists) to.create({ intermediates: true }); const there = file(false, id, size); if (there.exists) there.delete(); f.moveSync(there); } },
  // Photos that were deleted, or are from a family this person has left, go from here too
  async keep(ids: Set<string>) { for (const own of [true, false]) { const d = folder(own); if (d.exists) for (const f of d.list()) if (f instanceof File && !ids.has(f.name.slice(0, 36))) f.delete(); } },
  async clear() { for (const own of [true, false]) { const d = folder(own); if (d.exists) d.delete(); } },
};
