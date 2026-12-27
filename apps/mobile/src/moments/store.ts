// The family's photos in the app: getting them, sending them, and the one that is being made
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { MOMENT, type LonLat } from '@zia/shared';
import { api, download, HttpError, upload } from '../api';
import { useFamily, family } from '../family/store';
import { things, useShelf } from '../things/store';
import { files, type Size } from './files';
import { fit, momentsOf, said } from './moments';

export function useMoments(space: string | undefined) {
  const all = useShelf(space), { me } = useFamily();
  return useMemo(() => momentsOf(all, me), [all, me]);
}

// --- pictures: from this phone, or once from our server ---

const MOST = { small: MOMENT.smallBytes, big: MOMENT.bigBytes, full: MOMENT.fullBytes };
const coming = new Map<string, Promise<string | null>>(), missed = new Map<string, number>(), AGAIN = 30_000;
const queue: (() => void)[] = []; let busy = 0; const AT_ONCE = 4;
const turn = async <T,>(f: () => Promise<T>) => { if (busy >= AT_ONCE) await new Promise<void>((go) => queue.push(go)); busy++; try { return await f(); } finally { busy--; queue.shift()?.(); } };
export function picture(space: string, id: string, size: Size): Promise<string | null> {
  const has = files.find(id, size);
  if (has) return Promise.resolve(has);
  const key = `${id}.${size}`;
  if (Date.now() - (missed.get(key) ?? 0) < AGAIN) return Promise.resolve(null);
  let p = coming.get(key);
  if (!p) {
    p = turn(() => download(`/spaces/${space}/pictures/${id}?size=${size}`, new AbortController().signal, MOST[size]).then((b) => files.write(id, size, b, false)))
      .catch(() => { missed.set(key, Date.now()); return null; }).finally(() => coming.delete(key));
    coming.set(key, p);
  }
  return p;
}
// The best there is: as it was taken, where the space has that
export const best = async (space: string, id: string) => (hasFull(space) && (await picture(space, id, 'full'))) || picture(space, id, 'big');
export const hasFull = (space: string) => { const s = family.get().spaces.find((x) => x.id === space); return !!s && (s.plus || (s.keep ?? 0) > Date.now()); };
export const makesFull = (space: string) => { const s = family.get().spaces.find((x) => x.id === space); return !!s?.plus && s.full; };
export function usePicture(space: string, id: string, size: Size, want = true) {
  const [uri, set] = useState(() => files.find(id, size)), [n, again] = useState(0);
  useEffect(() => {
    if (!want) return;
    let gone = false, wait: ReturnType<typeof setTimeout> | undefined;
    void picture(space, id, size).then((u) => { if (gone) return; set(u); if (!u && size !== 'full') wait = setTimeout(() => again((x) => x + 1), AGAIN + 500); });
    return () => { gone = true; clearTimeout(wait); };
  }, [space, id, size, n, want]);
  return uri;
}

// --- sending: the photo first, then the moment or message itself, which waits with everything else (things/things.ts) ---

const SLOW = 15_000;
export function startMoments() {
  let going = false, wait: ReturnType<typeof setTimeout> | undefined, over = false, swept = '';
  async function go() {
    if (going || over) return;
    going = true;
    clearTimeout(wait);
    try {
      const { spaces, open, ready } = family.get();
      for (const { id: space } of spaces) for (const w of things.get(space).waiting) {
        if (over || !open[space] || !w.held || w.failed) continue;
        const [small, big] = await Promise.all([files.base64(w.id, 'small'), files.base64(w.id, 'big')]);
        if (!small || !big) { things.release(space, w.id, false); continue; }
        try {
          await api(`/spaces/${space}/pictures/${w.id}`, { method: 'PUT', body: { small, big }, wait: 90_000 });
          await files.sent(w.id);
          things.release(space, w.id, true);
        } catch (e) {
          if (e instanceof HttpError && [400, 403, 409, 413].includes(e.status)) things.release(space, w.id, false, e.code === 'full');
          else { wait = setTimeout(() => void go(), SLOW); break; } // no internet, or our server is busy
        }
      }
      // As they were taken, when everything else is through
      for (const id of files.unsent()) {
        const space = spaces.find((s) => open[s.id] && things.get(s.id).things.has(id) && !things.get(s.id).waiting.some((w) => w.id === id))?.id, body = space && files.body(id);
        if (over || !body) continue;
        try { await upload(`/spaces/${space}/pictures/${id}?size=full`, body); await files.sentFull(id, true); } catch (e) {
          if (e instanceof HttpError && [400, 403, 409, 413].includes(e.status)) await files.sentFull(id, false); // not in this space: the other one is there
          else { wait = setTimeout(() => void go(), 4 * SLOW); break; }
        }
      }
      const all = spaces.map((s) => things.get(s.id));
      if (ready && all.every((x) => x.ready)) {
        const ids = new Set(all.flatMap((x) => [...x.things.values()].filter((t) => t.kind === 'moment' || (t.kind === 'msg' && t.data?.pic)).map((t) => t.id))), now = [...ids].sort().join();
        if (now !== swept) { swept = now; for (const d of [draft.now, letter.now]) if (d) ids.add(d.id); await files.keep(ids); }
      }
    } catch (e) { console.warn('moments:', (e as Error).message); } finally { going = false; }
  }
  const soon = () => { clearTimeout(wait); wait = setTimeout(() => void go(), 300); };
  soon();
  const off = [things.subscribe(soon), family.subscribe(soon)]; // also when a message has arrived, after which its full size goes
  return () => { over = true; clearTimeout(wait); for (const f of off) f(); };
}
export async function forgetMoments() { draft.set(null); letter.now = null; missed.clear(); await files.clear().catch(() => undefined); }

// --- the one that is being made ---

export type Letter = { id: string; space: string; w: number; h: number };
export const letter = { now: null as Letter | null }; // for the chat, before it goes out

export type Draft = { id: string; w: number; h: number; taken: number; text: string; at: LonLat | null; where: 'here' | 'photo' | 'map' | 'none'; placing: boolean };
const told = new Set<() => void>();
export const draft = {
  now: null as Draft | null,
  set(d: Draft | null) { draft.now = d; for (const f of told) f(); },
  change(p: Partial<Draft>) { if (draft.now) draft.set({ ...draft.now, ...p }); },
};
export const useDraft = () => useSyncExternalStore((f) => { told.add(f); return () => void told.delete(f); }, () => draft.now, () => draft.now);

const small = async (image: Awaited<ReturnType<ReturnType<typeof ImageManipulator.manipulate>['renderAsync']>>, most: number, from: number) => {
  for (const compress of [from, 0.6, 0.4, 0.25]) {
    const { base64 } = await image.saveAsync({ base64: true, compress, format: SaveFormat.JPEG });
    if (base64 && base64.length * 0.75 <= most) return Uint8Array.from(atob(base64), (x) => x.charCodeAt(0));
  }
  throw new Error('too big');
};
const QUALITY = [0.95, 0.85, 0.7];
// As it was taken: saved anew, so that nothing is written inside it, and turned the right way
async function whole(id: string, a: ImagePicker.ImagePickerAsset) {
  if (Math.max(a.width, a.height) <= MOMENT.big) return; // the other one is as good
  const image = await ImageManipulator.manipulate(a.uri).resize(fit(a.width, a.height, MOMENT.full)).renderAsync();
  for (const compress of QUALITY) {
    const { uri } = await image.saveAsync({ compress, format: SaveFormat.JPEG });
    if ((await files.adopt(id, 'full', uri)) <= MOMENT.fullBytes) return;
  }
  await files.sentFull(id, false);
}
// Take one, or choose one: made smaller, and saved anew without what is written inside it. Null: nothing was chosen.
async function make(from: 'camera' | 'photos', full: boolean) {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: true };
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Zia may not use the camera. You can allow it in the phone’s settings.');
  const r = await (from === 'camera' ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options)), a = r.assets?.[0];
  if (r.canceled || !a) return null;
  const id = Crypto.randomUUID();
  const big = await ImageManipulator.manipulate(a.uri).resize(fit(a.width, a.height, MOMENT.big)).renderAsync();
  const side = Math.min(big.width, big.height);
  const square = await ImageManipulator.manipulate(big).crop({ originX: Math.floor((big.width - side) / 2), originY: Math.floor((big.height - side) / 2), width: side, height: side }).resize(fit(side, side, MOMENT.small)).renderAsync();
  await files.write(id, 'big', await small(big, MOMENT.bigBytes, 0.8), true);
  await files.write(id, 'small', await small(square, MOMENT.smallBytes, 0.75), true);
  if (full) await whole(id, a).catch((e: Error) => { console.warn('full size:', e.message); return files.sentFull(id, false); }); // the smaller one goes all the same
  return { id, w: big.width, h: big.height, about: said(a.exif, Date.now()) };
}
// False: nothing was chosen
export async function choose(space: string, from: 'camera' | 'photos', here: LonLat | null): Promise<boolean> {
  const m = await make(from, makesFull(space));
  if (!m) return false;
  const at = from === 'camera' ? here : m.about.at; // one from the phone may be from anywhere: only it can tell
  draft.set({ id: m.id, w: m.w, h: m.h, taken: from === 'camera' ? Date.now() : m.about.taken, text: '', at, where: from === 'camera' ? (here ? 'here' : 'none') : at ? 'photo' : 'none', placing: false });
  return true;
}
export async function chooseForChat(space: string, from: 'camera' | 'photos'): Promise<boolean> {
  const m = await make(from, makesFull(space));
  if (m) letter.now = { id: m.id, space, w: m.w, h: m.h };
  return !!m;
}
export function sendLetter(l: Letter, text: string, re?: string) {
  things.put(l.space, 'msg', l.id, { text: text.trim(), pic: { w: l.w, h: l.h }, ...(re && { re }) }, true);
  letter.now = null;
}
export function share(space: string, d: Draft) {
  const text = d.text.trim();
  things.put(space, 'moment', d.id, { ...(text && { text }), at: d.at && { lon: d.at.lon, lat: d.at.lat }, taken: Math.round(d.taken), w: d.w, h: d.h }, true);
  draft.set(null);
}
export const remove = (space: string, id: string) => things.put(space, 'moment', id, null);
export const again = (space: string, id: string) => things.again(space, id);
