// The families' things on this phone. The copy is in the cache folder: our server has it all, and that folder stays out
// of iCloud and Google backups. What still waits to be sent is nowhere else, so it is kept where the system never
// clears; it is gone from there as soon as it is sent.
import { Directory, File, Paths } from 'expo-file-system';

const NAME = /^[a-zA-Z0-9.-]{1,60}$/;
const folder = (name: string) => new Directory(name.endsWith('.out') ? Paths.document : Paths.cache, 'things');
const file = (name: string) => { if (!NAME.test(name)) throw new Error('name'); return new File(folder(name), `${name}.json`); };

export const shelf = {
  async load(name: string) { const f = file(name); return f.exists ? f.text() : null; },
  async save(name: string, text: string | null) {
    const f = file(name);
    if (text === null) { if (f.exists) f.delete(); return; }
    const d = folder(name);
    if (!d.exists) d.create({ intermediates: true });
    f.writeSync(text); // at once: write() is done later, and two of them can overtake each other
  },
  // Someone else may use this phone next
  async clear() { for (const n of ['x', 'x.out']) { const d = folder(n); if (d.exists) d.delete(); } },
};
