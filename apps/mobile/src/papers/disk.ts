// The chat's files on this phone, where the system never clears: this may be the only phone that has one. Each lies in a
// folder of its own (`space.by.id`), so that other apps see its real name. One that is still coming is called HALF.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { FILE, fileName, refused } from '@zia/shared';
import type { From } from '../moments/files';
import type { Kept } from '../moments/moments';

type One = From & { id: string; dir: Directory; file: File | null; got: number }; // got: whole pieces that are here, in bytes
const ID = /^[0-9a-f-]{36}$/, WHO = /^[0-9a-z-]{1,36}$/, HALF = 'half'; // no file is called that: they all end in .something
const kept = new Directory(Paths.document, 'files');
let mine: Directory | null = null, known: Map<string, One> | null = null;
const whole = (bytes: number) => Math.floor(bytes / FILE.piece) * FILE.piece;
const filesIn = (d: Directory) => d.list().filter((f): f is File => f instanceof File);
function all() {
  if (known) return known;
  known = new Map();
  if (mine?.exists) for (const dir of mine.list()) {
    const [space, by, id] = dir.name.split('.');
    if (!(dir instanceof Directory) || !space || !by || !id || !ID.test(id)) { dir.delete(); continue; }
    const inside = filesIn(dir), file = inside.find((f) => f.name !== HALF) ?? null;
    known.set(id, { space, by, id, dir, file, got: file ? 0 : whole(inside[0]?.size ?? 0) });
  }
  return known;
}
function make(id: string, { space, by }: From) {
  if (!mine || !ID.test(id) || !WHO.test(space) || !WHO.test(by)) throw new Error('name');
  const dir = new Directory(mine, `${space}.${by}.${id}`), one: One = { space, by, id, dir, file: null, got: 0 };
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  all().set(id, one);
  return one;
}
const safe = (name: string) => { if (name !== fileName(name) || refused(name)) throw new Error('name'); return name; };
const slice = (f: File, n: number) => {
  const h = f.open(FileMode.ReadOnly);
  try { h.offset = n * FILE.piece; return h.readBytesSync(FILE.piece); } finally { h.close(); }
};

export const papers = {
  // This person's alone: another one who signs in here does not find them
  start(me: string) {
    if (!WHO.test(me)) throw new Error('name');
    if (mine?.name === me) return;
    mine = new Directory(kept, me); known = null;
    if (kept.exists) for (const d of kept.list()) if (d.name !== me) d.delete();
  },
  find: (id: string): string | null => all().get(id)?.file?.uri ?? null,
  got: (id: string): number | null => { const o = all().get(id); return o && !o.file ? o.got : null; }, // null: nobody asked for it yet, or it is here
  fits: (bytes: number) => Paths.availableDiskSpace > bytes + 100_000_000, // the phone needs some for itself
  begin(id: string, from: From) { if (!all().has(id)) make(id, from); },
  async add(id: string, b: Uint8Array, name: string, last: boolean) {
    const o = all().get(id);
    if (!o || o.file) return;
    const f = new File(o.dir, HALF);
    if (!f.exists) f.create();
    const h = f.open(FileMode.ReadWrite);
    try { h.offset = o.got; await h.writeBytes(b); } finally { h.close(); } // half a piece, from when Zia was closed, is written over
    if (all().get(id) !== o) return; // deleted meanwhile
    o.got += b.length;
    if (last) { const there = new File(o.dir, safe(name)); f.moveSync(there); o.file = there; }
  },
  // One that was chosen on this phone: how large it is
  async take(id: string, from: From, uri: string, name: string) {
    const o = make(id, from), there = new File(o.dir, safe(name));
    await new File(uri).copy(there);
    o.file = there;
    return there.size;
  },
  piece: (id: string, n: number): Uint8Array | null => { const f = all().get(id)?.file; return f?.exists ? slice(f, n) : null; },
  // For another phone of this very space
  handed: (space: string, id: string, n: number) => (all().get(id)?.space === space ? papers.piece(id, n) : null),
  forget(id: string) { const o = all().get(id); all().delete(id); if (o?.dir.exists) o.dir.delete(); },
  keep(stays: (k: Kept) => boolean) { for (const o of [...all().values()]) if (!stays({ space: o.space, by: o.by, id: o.id, at: o.file?.modificationTime ?? Date.now() })) papers.forget(o.id); },
  anyKept: () => [...all().values()].some((o) => o.file),
  clear() { if (kept.exists) kept.delete(); known = mine = null; },
  sizeOf: (uri: string) => new File(uri).size,
  open: (id: string) => all().get(id)!.file!.preview(),
  // Into a folder that this person chooses. False: none was chosen
  async save(id: string) {
    const f = all().get(id)!.file!;
    let to: Directory;
    try { to = await Directory.pickDirectoryAsync(); } catch { return false; }
    await f.copy(to.createFile(f.name, f.type || 'application/octet-stream'), { overwrite: true });
    return true;
  },
};
