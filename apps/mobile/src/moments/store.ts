// The family's photos in the app: getting them, sending them, and the one that is being made
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { MESSAGE_KEEP_MS, MOMENT, MOMENTS, partOf, type LonLat, type Me, type Want } from '@zia/shared';
import { api, download, HttpError, socket, tokenStore, upload } from '../api';
import { useFamily, family } from '../family/store';
import { papers } from '../papers/disk';
import { bring as bringPaper, calls, keep as keepPapers } from '../papers/store';
import { filmOf } from '../papers/papers';
import { newKey, printOf } from '../print';
import { takeChat } from '../things/bring';
import { keyOf } from '../things/lock';
import type { OnWay } from '../things/pack';
import { post, saying, things, useShelf } from '../things/store';
import { shelf } from '../things/disk';
import { files, type Size } from './files';
import { fit, momentsOf, said, stays, within, type Room } from './moments';
import { handOn } from './woken';

export function useMoments(space: string | undefined) {
  const all = useShelf(space), { me } = useFamily();
  return useMemo(() => momentsOf(all, me), [all, me]);
}

// --- pictures: from this phone, or once from elsewhere: of moments from our server, of the chat from another phone ---

type Chat = { by: string; print: string; full?: string; key: string }; // the message a photo is in. Without: it is a moment
const MOST = { small: MOMENT.smallBytes, big: MOMENT.bigBytes, full: MOMENT.fullBytes };
const coming = new Map<string, Promise<string | null>>(), missed = new Map<string, number>(), AGAIN = 30_000;
const queue: (() => void)[] = []; let busy = 0; const AT_ONCE = 4;
const turn = async <T,>(f: () => Promise<T>) => { if (busy >= AT_ONCE) await new Promise<void>((go) => queue.push(go)); busy++; try { return await f(); } finally { busy--; queue.shift()?.(); } };
const watching = new Set<() => void>(), tell = () => { for (const f of watching) f(); };
export function picture(space: string, id: string, size: Size, chat?: Chat): Promise<string | null> {
  const has = files.find(id, size);
  if (has) return Promise.resolve(has);
  const key = `${id}.${size}`;
  if (Date.now() - (missed.get(key) ?? 0) < AGAIN) return Promise.resolve(null);
  let p = coming.get(key);
  if (!p) {
    p = turn(async () => {
      const b = await download(`/spaces/${space}/pictures/${id}?size=${size}`, new AbortController().signal, MOST[size] + (chat ? 16 : 0));
      return chat ? files.unlock(id, size, b, chat.key, (size === 'full' ? chat.full : chat.print)!, { space, by: chat.by }) : files.write(id, size, b, 'copy');
    }).catch(() => { missed.set(key, Date.now()); return null; }).finally(() => { coming.delete(key); tell(); });
    coming.set(key, p);
    tell();
  }
  return p;
}
// The best there is
export const best = async (space: string, id: string, chat?: Chat) => ((!chat || chat.full) && (await picture(space, id, 'full', chat))) || picture(space, id, 'big', chat);
export function usePicture(space: string, id: string, size: Size) {
  const [uri, set] = useState(() => files.find(id, size)), [n, again] = useState(0);
  useEffect(() => {
    let over = false, wait: ReturnType<typeof setTimeout> | undefined;
    void picture(space, id, size).then((u) => { if (over) return; set(u); if (!u) wait = setTimeout(() => again((x) => x + 1), AGAIN + 500); });
    return () => { over = true; clearTimeout(wait); };
  }, [space, id, size, n]);
  return uri;
}
// A photo of the chat, which comes by itself (startMoments). Null: 'coming' now, or it 'waits' for a phone that has it
const now = (id: string) => files.find(id, 'full') ?? files.find(id, 'big') ?? (coming.has(`${id}.big`) ? 'coming' : 'waits');
export function useChatPicture(id: string) {
  const is = useSyncExternalStore((f) => { watching.add(f); return () => void watching.delete(f); }, () => now(id), () => now(id));
  return is === 'coming' || is === 'waits' ? { uri: null, waits: is === 'waits' } : { uri: is, waits: false };
}
export const isHere = (id: string) => !!files.find(id, 'big');
// What another phone asks for: a photo, or a piece of a file
async function handed(space: string, id: string, size: Want['size']): Promise<OnWay | null> {
  const n = partOf(size), key = await keyOf(space, id, n !== null).catch(() => null);
  return !key ? null : (n !== null ? papers.locked(space, id, n, key) : files.locked(space, id, size as Size, key));
}
const give = (space: string, w: Want, body: Blob) => upload(`/spaces/${space}/pictures/${w.id}?ask=${encodeURIComponent(w.ask)}`, body);
// The same while Zia is closed (tasks.ts)
export const handOnClosed = (space: string) => handOn(space, {
  me: async () => { const [text, token] = await Promise.all([shelf.load('me'), tokenStore.get()]); return text && token ? (JSON.parse(text) as Me).id : null; },
  open: (me) => { files.start(me); papers.start(me); }, body: handed, give,
  line: (s, on) => socket(`/spaces/${s}/live`, on),
  wait: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
});
const spaceOf = (id: string) => family.get().spaces.find((x) => x.id === id);

// --- sending: the photo first, then the moment itself, which waits with everything else (things/things.ts) ---

const SLOW = 15_000, SLOWEST = 15 * 60_000, TRIES = 20; // photos that nobody has now: then the rest can wait a little
export function startMoments(me: string) {
  files.start(me);
  papers.start(me);
  let pause = AGAIN, bring: ReturnType<typeof setTimeout> | undefined;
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
          await api(`/spaces/${space}/pictures/${w.id}`, { method: 'PUT', body: { small, big }, wait: 90_000 });
          await files.sent(w.id, ['small', 'big']);
          things.release(space, w.id, true);
        } catch (e) {
          if (e instanceof HttpError && [400, 403, 409, 413].includes(e.status)) things.release(space, w.id, false, e.code === 'full');
          else { wait = setTimeout(() => void go(), SLOW); break; } // no internet, or our server is busy
        }
      }
      // The larger ones, when everything else is through
      for (const id of files.unsent()) {
        const space = spaces.find((s) => open[s.id] && things.get(s.id).things.get(id)?.kind === 'moment' && !things.get(s.id).waiting.some((w) => w.id === id))?.id, body = space && files.body(id, 'full');
        if (over || !body) continue;
        try { await upload(`/spaces/${space}/pictures/${id}?size=full`, body); await files.sent(id, ['full']); } catch (e) {
          if (e instanceof HttpError && [400, 403, 409, 413].includes(e.status)) await files.drop(id, 'full'); // not in this space: the other one is there
          else { wait = setTimeout(() => void go(), 4 * SLOW); break; }
        }
      }
      const all = spaces.map((s) => things.get(s.id));
      if (ready && all.every((x) => x.ready)) {
        const rooms = new Map<string, Room>(spaces.map((s, i) => [s.id, { ids: new Set([...all[i]!.things.values()].filter((t) => t.kind === 'moment' || t.kind === 'hand' || (t.kind === 'msg' && (t.data?.pic || t.data?.file))).map((t) => t.id)), all: all[i]!.end, people: people[s.id]?.map((p) => p.id) ?? null, old: Date.now() - MESSAGE_KEEP_MS[s.plus || (s.keep ?? 0) > Date.now() ? 'plus' : 'free'] }]));
        const ids = new Set([...rooms.values()].flatMap((r) => [...r.ids])), now = JSON.stringify([...rooms].map(([id, r]) => [id, r.all, r.people, [...r.ids].sort()]));
        if (now !== swept) { swept = now; for (const d of [draft.now, letter.now, ...filming]) if (d) ids.add(d.id); keepPapers((k) => stays(k, rooms)); /* at once: one that is sent meanwhile is not in these rooms */ await files.keep(ids, (k) => stays(k, rooms)); }
      }
    } catch (e) { console.warn('moments:', (e as Error).message); } finally { going = false; }
  }
  // Photos of the chat come to this phone by themselves, from any phone of the family that has them and is there now
  let bringing = false, more = false;
  const asked = new Set<string>(); // nobody who is there now has these
  async function fetchAll() {
    if (over) return;
    if (bringing) { more = true; return; }
    bringing = true;
    let tries = 0;
    do {
      more = false;
      const { spaces, open } = family.get();
      for (const s of spaces) if (open[s.id] && !asked.has(`hand ${s.id}`) && !(await takeChat(s.id, () => over || more))) { asked.add(`hand ${s.id}`); tries++; } // what was said before this phone came
      for (const s of spaces) {
        const all = [...things.get(s.id).things.values()].flatMap((t) => (t.kind === 'msg' && t.data?.pic ? [{ id: t.id, at: t.at, by: t.by, ...t.data.pic }] : [])).sort((a, b) => b.at - a.at);
        for (const m of all) for (const size of ['big', ...(m.full && s.plus && s.full ? ['full' as const] : [])] as const) {
          if (over || more || !open[s.id] || tries >= TRIES) break; // a new message comes first
          if (asked.has(`${m.id}.${size}`) || files.find(m.id, size)) continue;
          if (!(await picture(s.id, m.id, size, m))) { asked.add(`${m.id}.${size}`); tries++; }
        }
      }
      // files after all photos, as they may be large
      for (const s of spaces) {
        const all = [...things.get(s.id).things.values()].flatMap((t) => { const file = t.kind === 'msg' && t.data && (t.data.file ?? (t.data.video && filmOf(t.data.video))); return file ? [{ id: t.id, at: t.at, by: t.by, file }] : []; }).sort((a, b) => b.at - a.at);
        for (const m of all) {
          if (over || more || !open[s.id] || tries >= TRIES) break;
          if (!asked.has(m.id) && !(await bringPaper(s.id, m.id, m.by, m.file, () => over || more))) { asked.add(m.id); tries++; }
        }
      }
    } while (more && !over);
    bringing = false;
    if (over || !asked.size || bring) return; // it is set already: this runs at every step of anyone in the family
    const all = tries < TRIES; // then from the start again, but less and less often
    bring = setTimeout(() => { bring = undefined; if (all) asked.clear(); void fetchAll(); }, all ? pause : AGAIN);
    if (all) pause = Math.min(SLOWEST, pause * 2);
  }
  // And this phone hands on what it has
  post.want = async (space, { ask, id, size }) => {
    const it = await handed(space, id, size).catch(() => null);
    if (post.say(space, it ? { have: ask } : { lack: ask }) && it) await give(space, { ask, id, size }, it.body).catch(() => undefined); // whoever waits asks again
    it?.done();
  };
  post.back = () => { missed.clear(); asked.clear(); clearTimeout(bring); bring = undefined; pause = AGAIN; soon(); };
  calls.again = (id) => { asked.delete(id); soon(); };
  const soon = () => { clearTimeout(wait); wait = setTimeout(() => { void go(); void fetchAll(); }, 300); };
  soon();
  const off = [things.subscribe(soon), family.subscribe(soon)]; // also when a message has arrived, after which its full size goes
  return () => { over = true; clearTimeout(wait); clearTimeout(bring); for (const f of off) f(); };
}
// chatToo: this person signs out. When only the session has ended, their photos of the chat wait for them
export async function forgetMoments(chatToo: boolean) { draft.set(null); letter.now = null; missed.clear(); if (chatToo) papers.clear(); await files.clear(chatToo).catch(() => undefined); }

// --- the one that is being made ---

export type Letter = { id: string; space: string; w: number; h: number; print: string; full?: string; key: string; p: { big: string; full?: string } }; // p: what they are known by on the way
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
async function larger(id: string, a: { uri: string; width: number; height: number }, most: Most) {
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
  const a = await pick(from, ['images']);
  return a && { ...(await pictureOf(a, most)), about: said(a.exif, Date.now()) };
}
async function pick(from: 'camera' | 'photos', mediaTypes: ImagePicker.MediaType[]) {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes, quality: 1, exif: true, videoExportPreset: ImagePicker.VideoExportPreset.Passthrough };
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Zia may not use the camera. You can allow it in the phone’s settings.');
  const r = await (from === 'camera' ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options)), a = r.assets?.[0];
  return r.canceled || !a ? null : a;
}
export const filming = new Set<{ id: string }>(); // their first picture is here before their message is
export async function pictureOf(a: { uri: string; width: number; height: number }, most: Most | null) {
  const id = Crypto.randomUUID();
  const big = await ImageManipulator.manipulate(a.uri).resize(fit(a.width, a.height, MOMENT.big)).renderAsync();
  const side = Math.min(big.width, big.height);
  const square = await ImageManipulator.manipulate(big).crop({ originX: Math.floor((big.width - side) / 2), originY: Math.floor((big.height - side) / 2), width: side, height: side }).resize(fit(side, side, MOMENT.small)).renderAsync();
  await files.write(id, 'big', await small(big, MOMENT.bigBytes, 0.8), 'waits');
  await files.write(id, 'small', await small(square, MOMENT.smallBytes, 0.75), 'waits');
  const full = !!most && (await larger(id, a, most).catch(async (e: Error) => { console.warn('larger:', e.message); await files.drop(id, 'full'); return false; })); // the smaller one goes all the same
  return { id, full, w: big.width, h: big.height };
}
// False: nothing was chosen
export async function choose(space: string, from: 'camera' | 'photos', here: LonLat | null): Promise<boolean> {
  const m = await make(from, MOMENTS[spaceOf(space)?.plus ? 'plus' : 'free']);
  if (!m) return false;
  const at = from === 'camera' ? here : m.about.at; // one from the phone may be from anywhere: only it can tell
  draft.set({ id: m.id, w: m.w, h: m.h, taken: from === 'camera' ? Date.now() : m.about.taken, text: '', at, where: from === 'camera' ? (here ? 'here' : 'none') : at ? 'photo' : 'none', placing: false });
  return true;
}
// 'video': one was, and `onVideo` has it
export async function chooseForChat(space: string, from: 'camera' | 'photos' | 'video', onVideo: (uri: string) => Promise<unknown>): Promise<boolean | 'video'> {
  const s = spaceOf(space), a = family.get().me && await pick(from === 'photos' ? from : 'camera', from === 'camera' ? ['images'] : from === 'video' ? ['videos'] : ['images', 'videos']);
  if (!a) return false;
  if (a.type === 'video') { await onVideo(a.uri); return 'video'; }
  const m = await pictureOf(a, s?.plus && s.full ? { pixels: Infinity, bytes: MOMENT.fullBytes - 16 } : null);
  const [big, full] = [await files.bytes(m.id, 'big'), m.full && (await files.bytes(m.id, 'full'))];
  const key = newKey(), p = { big: await files.printLocked(m.id, 'big', key), ...(full && { full: await files.printLocked(m.id, 'full', key) }) };
  letter.now = { id: m.id, space, w: m.w, h: m.h, print: await printOf(big!), ...(full && { full: await printOf(full) }), key, p };
  return true;
}
// The photo stays here, and the others ask for it when they see the message
export function sendLetter(l: Letter, text: string, re?: string) {
  void files.sent(l.id, ['big', 'full'], { space: l.space, by: family.get().me! });
  things.put(l.space, 'msg', l.id, { ...saying(l.space, text), pic: { w: l.w, h: l.h, print: l.print, key: l.key, ...(l.full && { full: l.full }) }, ...(re && { re }) }, false, { p: l.p });
  letter.now = null;
}
export function share(space: string, d: Draft) {
  const text = d.text.trim();
  things.put(space, 'moment', d.id, { ...(text && { text }), at: d.at && { lon: d.at.lon, lat: d.at.lat }, taken: Math.round(d.taken), w: d.w, h: d.h }, true);
  draft.set(null);
}
export const remove = (space: string, id: string) => things.put(space, 'moment', id, null);
export const again = (space: string, id: string) => things.again(space, id);
