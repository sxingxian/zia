// The film and what it is made of, only in the cache folder of this phone. Our server never has it.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

type Native = { canSave: boolean; start(uri: string, wide: number, high: number, fps: number): Promise<void>; add(dots: Uint8Array): Promise<void>; finish(): Promise<void>; drop(): Promise<void>; save(uri: string, name: string): Promise<void> };
export const film = requireOptionalNativeModule<Native>('ZiaFilm');
export const canMake = Platform.OS === 'android' && !!film;
const folder = () => new Directory(Paths.cache, 'year');
const inside = (name: string) => { const d = folder(); if (!d.exists) d.create({ intermediates: true }); return new File(d, name); };

export function png(name: string, base64: string) { const f = inside(`${name}.png`); f.writeSync(Uint8Array.from(atob(base64), (x) => x.charCodeAt(0))); return f.uri; }
export const filmUri = (year: number) => inside(`Zia ${year}.mp4`).uri;
export const send = (uri: string) => Sharing.shareAsync(uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' });
export function forgetYear() { if (Platform.OS !== 'web' && folder().exists) folder().delete(); }
