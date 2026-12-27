// The chat so far, for a new phone: another phone of the family packs what it has into one file, locks it for that phone alone and hands
// it over like any other file. What comes counts only as far as our server still has it, word for word (Things.merge).
import { useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { piecesOf } from '@zia/shared';
import { family } from '../family/store';
import { papers } from '../papers/disk';
import { bring as fetchPaper } from '../papers/store';
import { newKey } from '../print';
import { ask } from './lock';
import { out } from './pack';
import { things } from './store';

export type Coming = { is: 'coming' } | { is: 'done'; n: number } | { is: 'failed' };
let now: Record<string, Coming> = {};
const watching = new Set<() => void>();
export const setComing = (space: string, c: Coming) => { now = { ...now, [space]: c }; for (const f of watching) f(); };
export const useComing = (space: string): Coming | undefined => useSyncExternalStore((f) => { watching.add(f); return () => void watching.delete(f); }, () => now[space], () => now[space]);

export const codeOf = async (space: string, phone: string) => (await ask<{ code: string }>({ do: 'code', space, phone })).code.replace(/(\d{4})(?=\d)/g, '$1 ');

export async function giveChat(space: string, phone: string) {
  const id = Crypto.randomUUID(), key = newKey(), inner = newKey(), file = out(), me = family.get().me!;
  try {
    await ask({ do: 'save', to: file.path, space, key: inner });
    const bytes = await papers.take(id, { space, by: me }, file.uri, 'chat.zia'), parts: string[] = [];
    for (let n = 0; n < piecesOf(bytes); n++) parts.push(await papers.printLocked(id, n, key));
    things.put(space, 'hand', id, { to: phone, key, inner, bytes }, false, { to: phone, p: { parts } });
  } finally { file.done(); }
}
// For this phone. False: whoever gives it is not there now
export async function takeChat(space: string, stop: () => boolean): Promise<boolean> {
  const mine = await things.myPhone(), t = [...things.get(space).things.values()].find((x) => x.kind === 'hand' && x.data?.to === mine);
  if (t?.kind !== 'hand' || !t.data) return true;
  setComing(space, { is: 'coming' });
  papers.begin(t.id, { space, by: t.by });
  if (!(await fetchPaper(space, t.id, t.by, { name: 'chat.zia', bytes: t.data.bytes, key: t.data.key }, stop))) return false;
  const path = papers.pathOf(t.id);
  if (!path) return true; // something else came first
  try {
    await ask({ do: 'load', from: path, key: t.data.inner });
    setComing(space, { is: 'done', n: await things.merge(space) });
  } catch (e) { console.warn('bring:', (e as Error).message); setComing(space, { is: 'failed' }); }
  await ask({ do: 'loaded' }).catch(() => undefined);
  things.put(space, 'hand', t.id, null);
  papers.forget(t.id);
  return true;
}
