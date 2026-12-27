// The photos on this phone, in three places. One that still waits to be sent is nowhere else. Those of the chat are only
// on the phones of the family, which hand them to each other. Both are where the system never clears. Copies of moments are
// in the cache, which the phone may empty: our server has them.
import { Directory, File, Paths } from 'expo-file-system';
import { clearWay, pack, printLocked, spare, unpack } from '../things/pack';
import { printOf } from '../print';
import type { Kept } from './moments';

export type Size = 'small' | 'big' | 'full';
export type From = { space: string; by: string }; // where a photo of the chat belongs
type Place = 'waits' | 'copy' | From;

const NTH = { big: 0, full: 1, small: 2 } as const; // which one of the key of its message
const ID = /^[0-9a-f-]{36}$/, WHO = /^[0-9a-z-]{1,36}$/; // the pretend family of the test app has short names
const [waits, copies, kept] = [new Directory(Paths.document, 'moments'), new Directory(Paths.cache, 'moments'), new Directory(Paths.document, 'chat')];
const made = (d: Directory) => { if (!d.exists) d.create({ intermediates: true }); return d; };
const all = (d: Directory) => (d.exists ? d.list().filter((f): f is File => f instanceof File) : []);
const file = (d: Directory, id: string, size: Size) => { if (!ID.test(id)) throw new Error('name'); return new File(d, `${id}.${size}.jpg`); };
let mine: Directory | null = null; // of whoever is signed in
let known: Map<string, File> | null = null; // `id.size` to its file: the name also says from which space and whom
const chat = () => (known ??= new Map(mine ? all(mine).flatMap((f) => { const [, , id, size, end] = f.name.split('.'); return end === 'jpg' ? [[`${id}.${size}`, f] as const] : []; }) : []));
const place = (to: Place, id: string, size: Size) => {
  if (typeof to === 'string') return file(made(to === 'waits' ? waits : copies), id, size);
  if (!mine || !ID.test(id) || !WHO.test(to.space) || !WHO.test(to.by)) throw new Error('name');
  return new File(made(mine), `${to.space}.${to.by}.${id}.${size}.jpg`);
};
const found = (id: string, size: Size) => [file(waits, id, size), chat().get(`${id}.${size}`), file(copies, id, size)].find((f) => f?.exists) ?? null;
const move = (f: File, to: Place, id: string, size: Size) => { const there = place(to, id, size); if (there.exists) there.delete(); f.moveSync(there); if (typeof to !== 'string') chat().set(`${id}.${size}`, there); };

export const files = {
  // Those of the chat are this person's alone: another one who signs in here does not find them
  start(me: string) {
    if (!WHO.test(me)) throw new Error('name');
    if (mine?.name === me) return;
    mine = new Directory(kept, me); known = null; clearWay();
    if (kept.exists) for (const d of kept.list()) if (d.name !== me) d.delete();
    for (const f of all(mine)) if (!f.name.endsWith('.jpg')) f.delete(); // half a photo, from when Zia was closed in the middle
  },
  find: (id: string, size: Size): string | null => found(id, size)?.uri ?? null,
  async write(id: string, size: Size, data: Uint8Array, to: Place) {
    const f = place(to, id, size), half = new File(f.parentDirectory, `${f.name}.part`);
    await half.write(data); // whole, or not there at all
    move(half, to, id, size);
    return f.uri;
  },
  // A file that was just made, moved here without reading it: large photos are large
  async adopt(id: string, size: Size, uri: string) { const f = new File(uri), n = f.size; move(f, 'waits', id, size); return n; },
  // Larger ones that our server does not have yet
  unsent: () => all(waits).filter((f) => f.name.endsWith('.full.jpg')).map((f) => f.name.slice(0, 36)),
  body: (id: string, size: Size): Blob | null => found(id, size) as unknown as Blob | null,
  // One from a backup
  restore(id: string, size: Size, uri: string, from: From) { if (!found(id, size)) move(new File(uri), from, id, size); },
  // One of the chat of this very space, locked for another phone there
  locked: async (space: string, id: string, size: Size, key: string) => { const f = chat().get(`${id}.${size}`); return f?.exists && f.name.startsWith(`${space}.`) ? pack(f, key, NTH[size]) : null; },
  printLocked: (id: string, size: Size, key: string) => printLocked(found(id, size)!, key, NTH[size]),
  // One that came from another phone
  async unlock(id: string, size: Size, b: Uint8Array, key: string, print: string, from: From) {
    const f = spare();
    try {
      await unpack(b, f, key, NTH[size]);
      if ((await printOf(await f.bytes())) !== print) throw new Error('another photo');
    } catch (e) { if (f.exists) f.delete(); throw e; }
    move(f, from, id, size); // after this `f` is the photo where it stays, so nothing may tidy it up
    return found(id, size)!.uri;
  },
  bytes: async (id: string, size: Size) => found(id, size)?.bytes() ?? null,
  async drop(id: string, size: Size) { const f = file(waits, id, size); if (f.exists) f.delete(); },
  async base64(id: string, size: Size) { return found(id, size)?.base64() ?? null; },
  // It is with our server now, or on its way to the others
  async sent(id: string, sizes: readonly Size[], from?: From) { for (const size of sizes) { const f = file(waits, id, size); if (f.exists) move(f, from && size !== 'small' ? from : 'copy', id, size); } },
  // Photos that were deleted, or are from a family this person has left, go from here too
  async keep(ids: Set<string>, stays: (k: Kept) => boolean) {
    for (const d of [waits, copies]) for (const f of all(d)) if (!ids.has(f.name.slice(0, 36))) f.delete();
    if (mine) for (const f of all(mine)) { const [space, by, id, size] = f.name.split('.') as [string, string, string, string]; if (!stays({ space, by, id, at: f.modificationTime ?? Date.now() })) { f.delete(); chat().delete(`${id}.${size}`); } }
  },
  async forget(id: string) { for (const size of ['big', 'full'] as const) { const f = chat().get(`${id}.${size}`); if (f?.exists) f.delete(); chat().delete(`${id}.${size}`); } },
  async clear(chatToo: boolean) { for (const d of chatToo ? [waits, copies, kept] : [waits, copies]) if (d.exists) d.delete(); if (chatToo) known = mine = null; },
};
