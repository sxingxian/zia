// Where map files live on a phone. The cache folder, because maps can always be downloaded again:
// it is left out of iCloud and Google backups, and the system may empty it when the phone is nearly full
// (the engine notices and fetches home again). The notes about them go in the documents folder.
import { Directory, File, Paths } from 'expo-file-system';
import { download } from '../api';
import type { Fetch } from './engine';

const folder = (name: string) => {
  const dir = () => new Directory(Paths.cache, name);
  return {
    async list() {
      const d = dir();
      if (!d.exists) d.create({ intermediates: true });
      return d.list().flatMap((f) => (f instanceof File ? [{ name: f.name, bytes: f.size ?? 0 }] : []));
    },
    async read(name: string) {
      const f = new File(dir(), name);
      return f.exists ? f.bytes() : null;
    },
    write: (name: string, b: Uint8Array) => new File(dir(), name).write(b),
    async remove(name: string) {
      const f = new File(dir(), name);
      if (f.exists) f.delete();
    },
  };
};
export const disk = folder('maps');
export const spaceFiles = folder('space'); // the Earth's pictures (space.ts)

// A file straight into the cache, written by the phone itself, so that nothing of it passes through the app. It has a place of its own until it is checked
let parts = 0;
export const fetchTo = (folder: string): Fetch | undefined => async (path, name, signal, max, onBytes, check) => {
  const dir = new Directory(Paths.cache, 'parts');
  if (!parts && dir.exists) dir.delete(); // what a closed app left
  dir.create({ intermediates: true, idempotent: true });
  const at = `${++parts}`, part = new File(dir, at), to = new File(Paths.cache, folder, name);
  try {
    const b = await download(path, signal, max, onBytes, async (url, headers, stop, onBytes) => {
      await File.downloadFileAsync(url, part, { headers, signal: stop, idempotent: true, onProgress: (p) => onBytes(p.bytesWritten) });
      return part.bytes();
    });
    await check(b);
    to.parentDirectory.create({ intermediates: true, idempotent: true });
    if (part.exists) await part.move(to, { overwrite: true });
    else await to.write(b);
  } finally {
    const left = new File(dir, at); // `part` itself goes along when it is moved
    if (left.exists) left.delete();
  }
};
const notes = () => new File(Paths.document, 'maps.json'), fresh = () => new File(Paths.document, 'maps.new.json');

export const free = async () => Paths.availableDiskSpace;
// Zia may be closed in the middle of writing: the new notes take the place of the old ones only once all of them are there
export async function load() {
  for (const f of [notes(), fresh()]) if (f.exists) { const s = await f.text(); try { JSON.parse(s); return s; } catch { /* cut off */ } }
  return null;
}
export async function save(s: string) {
  const f = fresh();
  await f.write(s);
  await f.move(notes(), { overwrite: true });
}
