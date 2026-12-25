// Where map files live on a phone. The cache folder, because maps can always be downloaded again:
// it is left out of iCloud and Google backups, and the system may empty it when the phone is nearly full
// (the engine notices and fetches home again). The notes about them go in the documents folder.
import { Directory, File, Paths } from 'expo-file-system';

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
const notes = () => new File(Paths.document, 'maps.json');

export const free = async () => Paths.availableDiskSpace;
export const load = async () => (notes().exists ? notes().text() : null);
export const save = (s: string) => notes().write(s);
