// The 2D map's files, laid out one by one: MapLibre reads a map as files in a folder, and downloads come as zips.
// Nothing of the phone is in here, so it is tested in Node.
import { unzipSync } from 'fflate';
import type { Archive, FlatLod } from '../maps/pack.ts';

const NAME = /^(wide|near)-\d{1,2}-\d{1,6}-\d{1,6}\.pbf$/;
const MOST = 4e6; // bytes of one tile
const AT_ONCE = 12;

export type Folder = {
  list(): Promise<string[]>;
  write(name: string, b: Uint8Array): Promise<void> | void;
  remove(name: string): Promise<void> | void;
  note(): Promise<string | null>; // what is laid out
  keep(note: string): Promise<void> | void;
};
export type Land = { cc: string; archives: Archive<FlatLod>[] }; // those that are on the phone

// A few at a time, so that the screen stays awake
export async function unpackInto(zip: Uint8Array, name: RegExp, put: (name: string, b: Uint8Array) => Promise<void> | void) {
  const names: string[] = [];
  unzipSync(zip, { filter: (f) => { if (f.name === 'index.json') return false; if (!name.test(f.name) || f.originalSize > MOST) throw new Error('not a file of the map'); names.push(f.name); return false; } });
  for (let i = 0; i < names.length; i += AT_ONCE) {
    const some = new Set(names.slice(i, i + AT_ONCE));
    for (const [n, b] of Object.entries(unzipSync(zip, { filter: (f) => some.has(f.name) }))) await put(n, b);
    await new Promise((r) => setTimeout(r, 0));
  }
  return names.length;
}

type Note = Record<string, Record<string, number>>; // country, file of the download, how many tiles came of it

export function makeTiles(folder: Folder, read: (a: Archive<FlatLod>) => Promise<Uint8Array | null>, spoiled: (a: Archive<FlatLod>) => Promise<unknown> = async () => undefined) {
  let note: Note | null = null;
  let turn = Promise.resolve();

  async function known(): Promise<Note> {
    if (note) return note;
    try { note = JSON.parse((await folder.note()) ?? '{}') as Note; } catch { note = {}; }
    // the system may have cleared some: then that country is laid out again
    const count = new Map<string, number>();
    for (const f of await folder.list()) { const cc = f.replace(/-(wide|near)-.*$/, ''); count.set(cc, (count.get(cc) ?? 0) + 1); }
    for (const [cc, of] of Object.entries(note)) if ((count.get(cc) ?? 0) < Object.values(of).reduce((a, b) => a + b, 0)) delete note[cc];
    return note;
  }

  async function lay(lands: Land[], onNew: (whole: boolean) => void) {
    const has = await known();
    const now = new Map(lands.map((l) => [l.cc, new Set(l.archives.map((a) => a.sha256))]));
    // of a country that went or got a newer map nothing old may stay
    const old = Object.keys(has).filter((cc) => Object.keys(has[cc]!).some((sha) => !now.get(cc)?.has(sha)));
    if (old.length) {
      for (const f of await folder.list()) if (old.some((cc) => f.startsWith(`${cc}-wide-`) || f.startsWith(`${cc}-near-`))) await folder.remove(f);
      for (const cc of old) delete has[cc];
      await folder.keep(JSON.stringify(has));
    }
    const missing = lands.flatMap((l) => l.archives.filter((a) => has[l.cc]?.[a.sha256] === undefined).map((a) => ({ cc: l.cc, a }))).sort((p, q) => Number(p.a.lod === 'near') - Number(q.a.lod === 'near'));
    for (const { cc, a } of missing) {
      const zip = await read(a);
      if (!zip) continue;
      const n = await unpackInto(zip, NAME, (name, b) => folder.write(`${cc}-${name}`, b)).catch(async (e: Error) => { console.warn('map:', a.file, e.message); await spoiled(a); return null; });
      if (n === null) continue; // not written down, so it is tried again
      (has[cc] ??= {})[a.sha256] = n;
      await folder.keep(JSON.stringify(has));
      onNew(false);
    }
    if (old.length || missing.length) onNew(true);
  }

  return {
    // `onNew`: there is more to see; true with the last of it. One call after the other
    lay: (lands: Land[], onNew: (whole: boolean) => void) => (turn = turn.then(() => lay(lands, onNew)).catch((e) => console.warn('map:', e))),
    recount() { note = null; }, // the map opens: the system may have cleared some since the last time
    forget: () => (turn = turn.then(async () => { if (!(await folder.note())) return; note = {}; for (const f of await folder.list()) await folder.remove(f); await folder.keep('{}'); }).catch((e) => console.warn('map:', e))),
  };
}
