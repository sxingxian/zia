// Where the 2D map's files lie on a phone. In the cache folder, as the downloads they are made of
import { Directory, File, Paths } from 'expo-file-system';
import { asFile } from '../map/asset';
import { maps } from '../maps/maps';
import { makeTiles, unpackInto } from './tiles';

const base = () => new Directory(Paths.cache, 'flat');
const tilesIn = () => new Directory(base(), 'tiles');
const lettersIn = () => new Directory(base(), 'letters-2'); // another number when the letters change, as those of an older app lie there still
const note = () => new File(base(), 'laid.json');
const made = (d: Directory) => { if (!d.exists) d.create({ intermediates: true }); return d; };

export const folder = () => tilesIn().uri.replace(/\/$/, '');
export const tiles = makeTiles({
  list: async () => made(tilesIn()).list().map((f) => f.name),
  write: (name, b) => new File(tilesIn(), name).write(b),
  remove: (name) => { const f = new File(tilesIn(), name); if (f.exists) f.delete(); },
  note: async () => (note().exists ? note().text() : null),
  keep: (text) => { made(base()); note().write(text); },
}, (a) => maps.read(a.sha256), (a) => maps.spoiled(a.sha256));

// The shapes of the letters, the same as everywhere in Zia: they come with the app (scripts/make-letters.mjs)
const FONTS = ['Zia', 'ZiaBold'], EACH = 256;
let laid: Promise<string> | undefined;
export const letters = () => (laid ??= (async () => {
  const at = made(lettersIn()), old = new Directory(base(), 'letters');
  if (old.exists) old.delete();
  if (FONTS.some((f) => { const d = new Directory(at, f); return !d.exists || d.list().length < EACH; })) {
    for (const f of FONTS) made(new Directory(at, f));
    const zip = (await asFile(require('../../assets/map/letters.zip') as number)) as Uint8Array;
    await unpackInto(zip, /^(Zia|ZiaBold)\/\d{1,5}-\d{1,5}\.pbf$/, (name, b) => { const [font, file] = name.split('/') as [string, string]; new File(new Directory(at, font), file).write(b); });
  }
  return at.uri.replace(/\/$/, '');
})().catch((e) => { laid = undefined; throw e; }));
