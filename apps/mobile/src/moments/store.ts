// The family's photos in the app: getting them, sending them, and the one that is being made
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { MESSAGE_KEEP_MS, MOMENT, MOMENTS, PASS_ON_MS, type LonLat } from '@zia/shared';
import { api, download, HttpError, upload } from '../api';
import { useFamily, family } from '../family/store';
import { things, useShelf } from '../things/store';
import { files, type Size } from './files';
import { fit, momentsOf, said, stays, within, type Room } from './moments';

export function useMoments(space: string | undefined) {
  const all = useShelf(space), { me } = useFamily();
  return useMemo(() => momentsOf(all, me), [all, me]);
}

// --- pictures: from this phone, or once from our server. Those of the chat are there only until everyone has them ---

type Chat = { by: string; at: number; full?: boolean }; // the message a photo is in. Without: it is a moment
const gone = new Set<string>(); // what our server does not have any more
const MOST = { small: MOMENT.smallBytes, big: MOMENT.bigBytes, full: MOMENT.fullBytes };
const coming = new Map<string, Promise<string | null>>(), missed = new Map<string, number>(), AGAIN = 30_000, DAY = 86_400_000;
const queue: (() => void)[] = []; let busy = 0; const AT_ONCE = 4;
const turn = async <T,>(f: () => Promise<T>) => { if (busy >= AT_ONCE) await new Promise<void>((go) => queue.push(go)); busy++; try { return await f(); } finally { busy--; queue.shift()?.(); } };
export function picture(space: string, id: string, size: Size, chat?: Chat): Promise<string | null> {
  const has = files.find(id, size);
  if (has) return Promise.resolve(has);
  const key = `${id}.${size}`;
  if (chat && Date.now() - chat.at > PASS_ON_MS + DAY) gone.add(key);
  if (gone.has(key) || Date.now() - (missed.get(key) ?? 0) < AGAIN) return Promise.resolve(null);
  let p = coming.get(key);
  if (!p) {
    p = turn(() => download(`/spaces/${space}/pictures/${id}?size=${size}`, new AbortController().signal, MOST[size]).then((b) => files.write(id, size, b, chat && size !== 'small' ? { space, by: chat.by } : 'copy')))
      .catch((e: unknown) => { if (chat && e instanceof HttpError && e.status === 404) gone.add(key); else missed.set(key, Date.now()); return null; }).finally(() => coming.delete(key));
    coming.set(key, p);
  }
  return p;
}
// The best there is
export const best = async (space: string, id: string, chat?: Chat) => ((!chat || chat.full) && (await picture(space, id, 'full', chat))) || picture(space, id, 'big', chat);
export function usePicture(space: string, id: string, size: Size, chat?: Chat, want = true) {
  const [uri, set] = useState(() => files.find(id, size)), [n, again] = useState(0);
  useEffect(() => {
    if (!want) return;
    let over = false, wait: ReturnType<typeof setTimeout> | undefined;
    void picture(space, id, size, chat).then((u) => { if (over) return; set(u); if (u) return; if (gone.has(`${id}.${size}`)) again(-1); else if (size !== 'full') wait = setTimeout(() => again((x) => x + 1), AGAIN + 500); });
    return () => { over = true; clearTimeout(wait); };
  }, [space, id, size, n, want]);
  return uri;
}
// A photo of the chat. Gone: it is neither on this phone nor on its way
export function useChatPicture(space: string, m: { id: string; by: string; at: number; pic: { full?: true } | null }, close = false) {
  const chat = { by: m.by, at: m.at, full: m.pic?.full };
  const big = usePicture(space, m.id, 'big', chat), small = usePicture(space, m.id, 'small', chat, !big), full = usePicture(space, m.id, 'full', chat, close && !!chat.full);
  return { uri: full ?? big ?? small, sharp: !!(full ?? big), gone: !full && !big && !small && gone.has(`${m.id}.big`) };
}
export const isGone = (id: string) => gone.has(`${id}.big`) && !files.find(id, 'big');
const spaceOf = (id: string) => family.get().spaces.find((x) => x.id === id);

// --- sending: the photo first, then the moment or message itself, which waits with everything else (things/things.ts) ---

const SLOW = 15_000, SLOWEST = 15 * 60_000;
export function startMoments(me: string) {
  files.start(me);
  const told = new Set<string>(); let pause = AGAIN, bring: ReturnType<typeof setTimeout> | undefined; // photos of others that are safe here
  let going = false, wait: ReturnType<typeof setTimeout> | undefined, over = false, swept = '';
  async function go() {
    if (going || over) return;
    going = true;
    clearTimeout(wait);
    try {
      const { spaces, open, ready, people } = family.get();
      for (const { id: space } of spaces) for (const w of things.get(space).waiting) {
        if (over || !open[space] || !w.held || w.failed) continue;
        const [small, big] = await Promise.all([files.base64(w.id, 'small'), files.base64(w.id, 'big')]);
        if (!small || !big) { things.release(space, w.id, false); continue; }
        try {
          await api(`/spaces/${space}/pictures/${w.id}`, { method: 'PUT', body: { small, big, ...(w.kind === 'msg' && { chat: true, ...(w.data?.pic?.full && { full: true }) }) }, wait: 90_000 });
          await files.sent(w.id, ['small', 'big'], w.kind === 'msg' ? { space, by: me } : undefined);
          things.release(space, w.id, true);
        } catch (e) {
          if (e instanceof HttpError && [400, 403, 409, 413].includes(e.status)) things.release(space, w.id, false, e.code === 'full');
          else { wait = setTimeout(() => void go(), SLOW); break; } // no internet, or our server is busy
        }
      }
      // The larger ones, when everything else is through
      for (const id of files.unsent()) {
        const space = spaces.find((s) => open[s.id] && things.get(s.id).things.has(id) && !things.get(s.id).waiting.some((w) => w.id === id))?.id, body = space && files.body(id);
        if (over || !body) continue;
        const from = things.get(space).things.get(id)!.kind === 'msg' ? { space, by: me } : undefined; // one of the chat stays here in any case
        try { await upload(`/spaces/${space}/pictures/${id}?size=full`, body); await files.sent(id, ['full'], from); } catch (e) {
          if (e instanceof HttpError && [400, 403, 409, 413].includes(e.status)) await (from ? files.sent(id, ['full'], from) : files.drop(id, 'full')); // not in this space: the other one is there
          else { wait = setTimeout(() => void go(), 4 * SLOW); break; }
        }
      }
      const all = spaces.map((s) => things.get(s.id));
      if (ready && all.every((x) => x.ready)) {
        const rooms = new Map<string, Room>(spaces.map((s, i) => [s.id, { ids: new Set([...all[i]!.things.values()].filter((t) => t.kind === 'moment' || (t.kind === 'msg' && t.data?.pic)).map((t) => t.id)), all: all[i]!.end, people: people[s.id]?.map((p) => p.id) ?? null, old: Date.now() - MESSAGE_KEEP_MS[s.plus || (s.keep ?? 0) > Date.now() ? 'plus' : 'free'] }]));
        const ids = new Set([...rooms.values()].flatMap((r) => [...r.ids])), now = JSON.stringify([...rooms].map(([id, r]) => [id, r.all, r.people, [...r.ids].sort()]));
        if (now !== swept) { swept = now; for (const d of [draft.now, letter.now]) if (d) ids.add(d.id); await files.keep(ids, (k) => stays(k, rooms)); }
      }
    } catch (e) { console.warn('moments:', (e as Error).message); } finally { going = false; }
  }
  // Photos of the chat come to this phone by themselves, as our server deletes one when everyone has it, or after 30 days
  let bringing = false;
  async function fetchAll() {
    if (bringing || over || Platform.OS === 'web') return; // a browser keeps nothing
    bringing = true;
    clearTimeout(bring);
    let left = false;
    try {
      const { spaces, open } = family.get();
      for (const { id: space } of spaces) {
        const has: string[] = [], since = Date.now() - PASS_ON_MS;
        for (const t of [...things.get(space).things.values()].sort((a, b) => b.at - a.at)) {
          if (over || !open[space]) break;
          if (t.kind !== 'msg' || !t.data?.pic || t.at < since || told.has(t.id) || things.get(space).waiting.some((w) => w.id === t.id)) continue;
          const chat = { by: t.by, at: t.at, full: t.data.pic.full };
          const here = async (size: Size) => !!(await picture(space, t.id, size, chat)) || gone.has(`${t.id}.${size}`);
          if ((await here('big')) && (!chat.full || (await here('full')))) has.push(t.id); else left = true;
        }
        for (let i = 0; i < has.length; i += 100) {
          const ids = has.slice(i, i + 100);
          await api(`/spaces/${space}/pictures/got`, { body: { ids } }); // what this person sent is not counted
          for (const id of ids) told.add(id);
        }
      }
    } catch { left = true; } finally { bringing = false; }
    if (left && !over) { bring = setTimeout(() => void fetchAll(), pause); pause = Math.min(SLOWEST, pause * 2); } else pause = AGAIN; // no internet, or a larger one is still on its way
  }
  const soon = () => { clearTimeout(wait); wait = setTimeout(() => { void go(); void fetchAll(); }, 300); };
  soon();
  const off = [things.subscribe(soon), family.subscribe(soon)]; // also when a message has arrived, after which its full size goes
  return () => { over = true; clearTimeout(wait); clearTimeout(bring); for (const f of off) f(); };
}
// chatToo: this person signs out. When only the session has ended, their photos of the chat wait for them, as nobody else has them
export async function forgetMoments(chatToo: boolean) { draft.set(null); letter.now = null; missed.clear(); gone.clear(); await files.clear(chatToo).catch(() => undefined); }

// --- the one that is being made ---

export type Letter = { id: string; space: string; w: number; h: number; full: boolean };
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
type Most = { pixels: number; bytes: number };
// A larger one: saved anew, so that nothing is written inside it, and turned the right way. False: the other one is as good
async function larger(id: string, a: ImagePicker.ImagePickerAsset, most: Most) {
  if (Math.max(a.width, a.height) <= MOMENT.big) return false;
  const image = await ImageManipulator.manipulate(a.uri).resize(within(a.width, a.height, MOMENT.full, most.pixels)).renderAsync();
  for (const compress of [0.92, 0.85, 0.7, 0.5]) {
    const { uri } = await image.saveAsync({ compress, format: SaveFormat.JPEG });
    if ((await files.adopt(id, 'full', uri)) <= most.bytes) return true;
  }
  throw new Error('too big');
}
// Take one, or choose one: made smaller, and saved anew without what is written inside it. Null: nothing was chosen.
async function make(from: 'camera' | 'photos', most: Most | null) {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: true };
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Zia may not use the camera. You can allow it in the phone’s settings.');
  const r = await (from === 'camera' ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options)), a = r.assets?.[0];
  if (r.canceled || !a) return null;
  const id = Crypto.randomUUID();
  const big = await ImageManipulator.manipulate(a.uri).resize(fit(a.width, a.height, MOMENT.big)).renderAsync();
  const side = Math.min(big.width, big.height);
  const square = await ImageManipulator.manipulate(big).crop({ originX: Math.floor((big.width - side) / 2), originY: Math.floor((big.height - side) / 2), width: side, height: side }).resize(fit(side, side, MOMENT.small)).renderAsync();
  await files.write(id, 'big', await small(big, MOMENT.bigBytes, 0.8), 'waits');
  await files.write(id, 'small', await small(square, MOMENT.smallBytes, 0.75), 'waits');
  const full = !!most && (await larger(id, a, most).catch(async (e: Error) => { console.warn('larger:', e.message); await files.drop(id, 'full'); return false; })); // the smaller one goes all the same
  return { id, full, w: big.width, h: big.height, about: said(a.exif, Date.now()) };
}
// False: nothing was chosen
export async function choose(space: string, from: 'camera' | 'photos', here: LonLat | null): Promise<boolean> {
  const m = await make(from, MOMENTS[spaceOf(space)?.plus ? 'plus' : 'free']);
  if (!m) return false;
  const at = from === 'camera' ? here : m.about.at; // one from the phone may be from anywhere: only it can tell
  draft.set({ id: m.id, w: m.w, h: m.h, taken: from === 'camera' ? Date.now() : m.about.taken, text: '', at, where: from === 'camera' ? (here ? 'here' : 'none') : at ? 'photo' : 'none', placing: false });
  return true;
}
export async function chooseForChat(space: string, from: 'camera' | 'photos'): Promise<boolean> {
  const s = spaceOf(space), m = await make(from, s?.plus && s.full ? { pixels: Infinity, bytes: MOMENT.fullBytes } : null);
  if (m) letter.now = { id: m.id, space, w: m.w, h: m.h, full: m.full };
  return !!m;
}
export function sendLetter(l: Letter, text: string, re?: string) {
  things.put(l.space, 'msg', l.id, { text: text.trim(), pic: { w: l.w, h: l.h, ...(l.full && { full: true as const }) }, ...(re && { re }) }, true);
  letter.now = null;
}
export function share(space: string, d: Draft) {
  const text = d.text.trim();
  things.put(space, 'moment', d.id, { ...(text && { text }), at: d.at && { lon: d.at.lon, lat: d.at.lat }, taken: Math.round(d.taken), w: d.w, h: d.h }, true);
  draft.set(null);
}
export const remove = (space: string, id: string) => things.put(space, 'moment', id, null);
export const again = (space: string, id: string) => things.again(space, id);
