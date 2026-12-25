// NASA's sharp pictures of the Earth, square by square, for the globe. They come and are checked like a country's map (its
// code is XE), but are kept apart from the maps: nobody chooses them, and the oldest make room.
import type { Archive } from './pack';
import { spaceFiles as files } from './disk';
import { maps } from './maps';
import { openBlock } from '../map/tile';
import { name, type Square } from '../map/squares';

const KEPT = 60; // squares on the phone, some 20 MB
let opened: { at: Map<string, Archive>; get(a: Archive): Promise<Uint8Array> } | null = null;
let opening: Promise<void> | null = null;
let kept: string[] | null = null; // file names, the latest last

export const space = {
  // Learns what there is, once. Without a connection the globe keeps its own picture.
  open: () => (opening ??= maps.pack('XE').then((p) => { opened = { get: p.get, at: new Map(p.archives.map((a) => [a.file.slice(3, -4), a])) }; })
    .catch((e) => { opening = null; throw e; })),
  has: (s: Square) => !!opened?.at.has(name(s)),
  async get(s: Square): Promise<{ day: Uint8Array; night: Uint8Array | null } | null> {
    const a = opened?.at.get(name(s));
    if (!a) return null;
    kept ??= (await files.list()).map((f) => f.name);
    let zip: Uint8Array | null = await files.read(a.sha256);
    if (!zip) {
      zip = await opened!.get(a);
      await files.write(a.sha256, zip).catch(() => undefined); // full phone: it is shown all the same
    }
    kept = [...kept.filter((n) => n !== a.sha256), a.sha256];
    while (kept.length > KEPT) await files.remove(kept.shift()!);
    const b = openBlock(zip);
    let night: Uint8Array | null = null;
    try { night = b.entry('night.webp'); } catch { /* nobody lives there */ }
    return { day: b.entry('day.webp'), night };
  },
};
