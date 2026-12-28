// What the phone itself does with a video (modules/zia-video)
import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import type { How, Seen } from './cut';

export type Shot = { uri: string; w: number; h: number };
type Native = {
  look(uri: string): Promise<Seen>;
  frames(uri: string, times: number[], side: number, folder: string): Promise<Shot[]>;
  make(uri: string, path: string, how: { from: number; until: number; short: number | null; square: boolean; rate: number | null }): Promise<void>;
  stop(): Promise<void>;
  addListener(name: 'step', f: (e: { done: number }) => void): { remove(): void };
};
const native = requireOptionalNativeModule<Native>('ZiaVideo');
const cache = new Directory(Paths.cache, 'films'), waits = new Directory(Paths.document, 'films'), list = new File(waits, 'list.json'), path = (f: { uri: string }) => decodeURIComponent(f.uri.replace(/^file:\/\//, '')).replace(/\/$/, '');
const place = () => { const d = new Directory(cache, Crypto.randomUUID()); d.create({ intermediates: true }); return d; };

export const film = {
  can: !!native,
  look: (uri: string) => native!.look(uri),
  frames: (uri: string, times: number[], side: number) => native!.frames(uri, times, side, path(place())),
  async make(uri: string, cut: { from: number; until: number }, how: How, square: boolean, onStep: (done: number) => void): Promise<string> {
    const to = new File(place(), 'video.mp4'), l = native!.addListener('step', (e) => onStep(e.done));
    try { await native!.make(uri, path(to), { ...cut, ...how, square }); return to.uri; } finally { l.remove(); }
  },
  stop: () => void native?.stop().catch(() => undefined),
  // What was chosen or recorded lies in the cache as a copy, and may be large
  drop(uri: string) { try { const f = new File(uri); if ((uri.startsWith(Paths.cache.uri) || uri.startsWith(waits.uri)) && f.exists) f.delete(); } catch { /* the phone empties its cache itself */ } },
  // One that is to be sent lies where the system never clears, and is written down there, so it goes also when Zia is closed meanwhile
  hold(uri: string, id: string): string {
    if (!uri.startsWith(Paths.cache.uri)) return uri;
    if (!waits.exists) waits.create({ intermediates: true });
    const from = new File(uri), to = new File(waits, `${id}${from.extension}`);
    from.moveSync(to);
    return to.uri;
  },
  note(text: string | null) { try { if (text) { if (!waits.exists) waits.create({ intermediates: true }); list.writeSync(text); } else if (waits.exists) waits.delete(); } catch (e) { console.warn('video:', (e as Error).message); } },
  noted: () => { try { return list.exists ? list.textSync() : null; } catch { return null; } },
  there: (uri: string) => new File(uri).exists,
  clear() { film.note(null); try { if (cache.exists) cache.delete(); } catch { /* the same */ } },
};
