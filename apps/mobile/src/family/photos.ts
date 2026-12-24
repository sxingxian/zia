// Photos people chose as their marker. Kept in memory while the app runs, each fetched once: a photo's name never
// means another photo.
import { useSyncExternalStore } from 'react';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { api, download } from '../api';

const SIDE = 256;
const MOST = 40_000; // bytes, as the server has it
type Photo = { uri: string; bytes: Uint8Array };
const got = new Map<string, Photo>();
const coming = new Map<string, Promise<Photo | undefined>>();
const missed = new Map<string, number>(); // when one could not be had
const AGAIN = 60_000;
const told = new Set<() => void>();

const base64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''));
function keep(id: string, bytes: Uint8Array, text = base64(bytes)) {
  const photo = { uri: `data:image/jpeg;base64,${text}`, bytes };
  got.set(id, photo);
  for (const f of told) f();
  return photo;
}

// undefined: can't be had now, asked for again after a minute
export function photo(id: string): Promise<Photo | undefined> {
  const has = got.get(id);
  if (has) return Promise.resolve(has);
  if (Date.now() - (missed.get(id) ?? 0) < AGAIN) return Promise.resolve(undefined);
  let p = coming.get(id);
  if (!p) {
    p = download(`/photos/${id.slice(6)}`, new AbortController().signal, MOST).then((b) => keep(id, b), () => { missed.set(id, Date.now()); return undefined; }).finally(() => coming.delete(id));
    coming.set(id, p);
  }
  return p;
}

const listen = (f: () => void) => { told.add(f); return () => { told.delete(f); }; };
export const usePhoto = (id: string) => useSyncExternalStore(listen, () => got.get(id)?.uri);

// Someone else may use this phone next
export function forgetPhotos() { got.clear(); coming.clear(); missed.clear(); }

// Choose one from the phone's photos: cut square, made small, and saved anew without place and time.
// Gives a name to show it by before it is sent, or null if nothing was chosen.
let n = 0;
export async function choosePhoto(): Promise<string | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false });
  const a = r.assets?.[0];
  if (r.canceled || !a) return null;
  const side = Math.min(a.width, a.height);
  const image = await ImageManipulator.manipulate(a.uri)
    .crop({ originX: Math.floor((a.width - side) / 2), originY: Math.floor((a.height - side) / 2), width: side, height: side })
    .resize({ width: SIDE, height: SIDE }).renderAsync();
  for (const compress of [0.85, 0.65, 0.45]) {
    const { base64: text } = await image.saveAsync({ base64: true, compress, format: SaveFormat.JPEG });
    if (!text || text.length * 0.75 > MOST) continue;
    const id = `photo:new${++n}`;
    keep(id, Uint8Array.from(atob(text), (x) => x.charCodeAt(0)), text);
    return id;
  }
  throw new Error('This photo can’t be used. Try another one.');
}

export async function sendPhoto(chosen: string) {
  const { bytes } = got.get(chosen)!;
  const { avatar } = await api<{ avatar: string }>('/me/photo', { method: 'PUT', body: { jpeg: base64(bytes) } });
  keep(avatar, bytes);
}
