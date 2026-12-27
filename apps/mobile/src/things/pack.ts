// Photos and files of the chat, locked for the way from phone to phone: by the lock itself (modules/zia-lock), from file to file, so
// that large ones never pass through JavaScript. The same one always comes out the same, whichever phone hands it on.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { printOf } from '../print';
import { TRIAL } from '../trial';
import { ask } from './lock';

export const pathOf = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));
const way = new Directory(Paths.cache, 'way'), TAG = TRIAL ? 0 : 16; // what the lock adds
const path = (f: File) => pathOf(f.uri);
export const spare = () => { if (!way.exists) way.create({ intermediates: true }); return new File(way, Crypto.randomUUID()); };
export const clearWay = () => { if (way.exists) way.delete(); };
type Part = { at: number; most: number };
const slice = (f: File, { at, most }: Part) => { const h = f.open(FileMode.ReadOnly); try { h.offset = at; return h.readBytesSync(most); } finally { h.close(); } };

export type OnWay = { body: Blob; done(): void };
export async function pack(from: File, key: string, n: number, part?: Part): Promise<OnWay> {
  const to = spare();
  if (TRIAL) await to.write(part ? slice(from, part) : await from.bytes()); else await ask({ do: 'pack', from: path(from), to: path(to), key, n, ...part });
  return { body: to as unknown as Blob, done: () => { if (to.exists) to.delete(); } };
}
export const printLocked = async (from: File, key: string, n: number, part?: Part) =>
  TRIAL ? printOf(part ? slice(from, part) : await from.bytes()) : (await ask<{ print: string }>({ do: 'pack', from: path(from), key, n, ...part })).print;
// Into `to`, from `at` on. It fails when it is not the very one that was sent
export async function unpack(b: Uint8Array, to: File, key: string, n: number, at = 0, bytes?: number) {
  if (bytes !== undefined && b.length !== bytes + TAG) throw new Error('another file');
  if (TRIAL) { if (!to.exists) to.create(); const h = to.open(FileMode.ReadWrite); try { h.offset = at; await h.writeBytes(b as Uint8Array<ArrayBuffer>); } finally { h.close(); } return; }
  const from = spare();
  try { await from.write(b); await ask({ do: 'unpack', from: path(from), to: path(to), key, n, at }); } finally { if (from.exists) from.delete(); }
}
// A file that is made on the way to somewhere else
export function out() { const f = spare(); return { uri: f.uri, path: path(f), done: () => { if (f.exists) f.delete(); } }; }
