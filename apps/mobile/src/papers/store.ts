// Files in the chat: choosing and sending one, and getting those of the others from any phone of the family that has them
// (apps/api/src/post.ts), piece by piece. What came stays, so after a break only the rest is asked for.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { FILE, fileName, piecesOf, type Papers } from '@zia/shared';
import { download } from '../api';
import { family } from '../family/store';
import { newKey } from '../print';
import { things } from '../things/store';
import { papers } from './disk';
import { alone, whyNot, type Paper, type Why } from './papers';

const watching = new Set<() => void>(), tell = () => { for (const f of watching) f(); };
let now: { id: string; bytes: number; halt: AbortController } | null = null;
export const making = new Set<string>(); // they are not in a message yet
const tight = new Set<string>(); // this phone had no room for these
export const calls = { again: (_id: string) => {} }; // set by startMoments, which decides what comes first

export type Is = 'here' | 'coming' | 'waits' | 'tight' | 'ask';
const wanted = (id: string, f: Papers) => alone(f) || papers.got(id) !== null;
const look = (id: string, f: Papers): string => (papers.find(id) ? 'here' : now?.id === id ? `coming ${now.bytes}` : tight.has(id) ? 'tight' : wanted(id, f) ? 'waits' : 'ask');
export function usePaper(id: string, f: Papers): { is: Is; bytes: number } {
  const [is, bytes] = useSyncExternalStore((g) => { watching.add(g); return () => void watching.delete(g); }, () => look(id, f), () => look(id, f)).split(' ');
  return { is: is as Is, bytes: Number(bytes ?? 0) };
}
// True: it is here, so it can be opened. Otherwise a tap asks for a large one, or stops it
export function tap(space: string, m: Pick<Paper, 'id' | 'by' | 'file'>): boolean {
  const is = look(m.id, m.file).split(' ')[0];
  if (is === 'here') return true;
  if (is === 'ask' || is === 'tight') { tight.delete(m.id); papers.begin(m.id, { space, by: m.by }); calls.again(m.id); }
  else if (!alone(m.file)) { if (now?.id === m.id) now.halt.abort(); papers.forget(m.id); }
  tell();
  return false;
}

// False: nobody who is there now has it, or this phone is full. `stop`: something else comes first
export async function bring(space: string, id: string, by: string, f: Papers, stop: () => boolean): Promise<boolean> {
  if (papers.find(id) || !wanted(id, f)) return true;
  if (!papers.fits(f.bytes)) { tight.add(id); tell(); return false; }
  tight.delete(id);
  papers.begin(id, { space, by });
  const halt = new AbortController(), mine = (now = { id, bytes: papers.got(id)!, halt });
  const last = piecesOf(f.bytes);
  let paused = false;
  try {
    for (let n = mine.bytes / FILE.piece; n < last; n++) {
      if (stop()) return (paused = true); // it goes on at once, so nothing changes on the screen
      const start = n * FILE.piece, b = await download(`/spaces/${space}/pictures/${id}?size=p${n}`, halt.signal, FILE.piece + 16, (x) => { if (start + x - mine.bytes > 200_000) { mine.bytes = start + x; tell(); } });
      if (papers.got(id) !== start) return true; // deleted, or not wanted any more
      const bytes = Math.min(FILE.piece, f.bytes - start);
      await papers.add(id, b, f.key, n, bytes, f.name, n === last - 1);
      mine.bytes = start + bytes; tell();
    }
    return true;
  } catch { return halt.signal.aborted; } finally { now = null; if (!paused) tell(); }
}
// Files that belong to a message, and the one that is being sent
export const keep = (stays: Parameters<typeof papers.keep>[0]) => papers.keep((k) => making.has(k.id) || stays(k));

export type Chosen = { uri: string; name: string; bytes: number };
// Null: nothing was chosen. Nothing is read or copied before it is sent
export async function choosePaper(plus: boolean): Promise<(Chosen & { why: Why | null }) | null> {
  const r = await (await import('expo-document-picker')).getDocumentAsync({ copyToCacheDirectory: Platform.OS === 'ios', base64: false }), a = r.assets?.[0];
  if (r.canceled || !a) return null;
  const name = fileName(a.name), bytes = a.size ?? papers.sizeOf(a.uri);
  return { uri: a.uri, name, bytes, why: whyNot(name, bytes, plus) };
}
// Why not, or null when it is on its way. It stays on this phone, and the others ask for it when they see the message
export async function sendPaper(space: string, c: Chosen, plus: boolean, re?: string): Promise<Why | null> {
  const me = family.get().me!, id = Crypto.randomUUID();
  making.add(id);
  try {
    if (!papers.fits(c.bytes)) throw new Error('Zia needs more free space on this phone to send this.');
    const bytes = await papers.take(id, { space, by: me }, c.uri, c.name), why = whyNot(c.name, bytes, plus); // as large as it said?
    if (why) { papers.forget(id); return why; }
    const key = newKey(), parts: string[] = []; // our server passes on only the very pieces that were sent
    for (let n = 0; n < piecesOf(bytes); n++) parts.push(await papers.printLocked(id, n, key));
    things.put(space, 'msg', id, { text: '', file: { name: c.name, bytes, key }, ...(re && { re }) }, false, { p: { parts } });
    return null;
  } catch (e) { papers.forget(id); throw e; } finally { making.delete(id); }
}
export const share = async (id: string) => { const uri = papers.find(id); if (uri) await (await import('expo-sharing')).shareAsync(uri).catch(() => undefined); };
