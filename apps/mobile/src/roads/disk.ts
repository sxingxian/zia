// Where the roads live on a phone: the cache folder, as the maps, because they can always be downloaded again.
import { Directory, File, Paths } from 'expo-file-system';

const root = () => new Directory(Paths.cache, 'roads');
export const path = (name: string) => decodeURIComponent(new Directory(root(), name).uri.replace(/^file:\/\//, ''));
export const files = {
  async list(folder: string) { const d = new Directory(root(), folder); return d.exists ? d.list().flatMap((x) => (x instanceof Directory ? [x.name] : [])) : []; },
  async names(folder: string) { const d = new Directory(root(), folder); return d.exists ? d.list().flatMap((x) => (x instanceof File ? [x.name] : [])) : []; },
  async size(name: string) { const f = new File(root(), name); return f.exists ? f.size : null; },
  async read(name: string) { const f = new File(root(), name); return f.exists ? f.bytes() : null; },
  async write(name: string, b: Uint8Array) {
    const f = new File(root(), name);
    f.create({ intermediates: true, overwrite: true });
    await f.write(b);
  },
  async remove(name: string) {
    for (const x of [new File(root(), name), new Directory(root(), name)]) if (x.exists) x.delete();
  },
};
