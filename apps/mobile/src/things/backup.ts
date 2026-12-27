// The backup of this person's chats: one file, locked with a password, in a place of their own such as their Google Drive. The phone
// writes it by itself each night (modules/zia-lock, Backup.kt), also while Zia is closed.
import { useCallback, useEffect, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { TRIAL } from '../trial';
import { family } from '../family/store';
import { restoreFiles } from './restore';
import { ask } from './lock';
import { things } from './store';

export type Backup = { uri: string; me: string; drive: boolean; photos: boolean; at: number; bytes: number; failed: boolean };
type Native = { newFile(name: string): Promise<string | null>; oldFile(): Promise<string | null>; copyIn(uri: string, path: string): Promise<void>; plan(uri: string | null, photos: boolean, me: string): Promise<void>; backUp(): Promise<boolean>; state(): Promise<string | null> };
const native = pretend() ?? requireOptionalNativeModule<Native>('ZiaLock');
export const canBackUp = !!native?.newFile;
export const PASSWORD = 8; // letters at least

const listeners = new Set<() => void>();
export function useBackup() {
  const [is, set] = useState<Backup | null | undefined>(undefined); // undefined: not looked yet
  const look = useCallback(() => void native?.state?.().then((t) => { const b = t ? (JSON.parse(t) as Backup) : null; set(b?.me === family.get().me ? b : null); }, () => set(null)), []);
  useEffect(() => { look(); listeners.add(look); return () => void listeners.delete(look); }, [look]);
  return is;
}
const tell = () => { for (const f of listeners) f(); };

// False: no place was chosen
export async function turnOn(password: string, photos: boolean): Promise<boolean> {
  const uri = await native!.newFile('Zia chats.zia');
  if (!uri) return false;
  await ask({ do: 'password', password });
  await native!.plan(uri, photos, family.get().me!);
  tell();
  await backUpNow();
  return true;
}
export async function backUpNow() { const ok = await native!.backUp(); tell(); return ok; }
export async function withPhotos(b: Backup, photos: boolean) { await native!.plan(b.uri, photos, b.me); tell(); }
export async function turnOff() { await native?.plan?.(null, false, '').catch(() => undefined); tell(); }

export const chooseOld = () => native!.oldFile();
// How many messages came back. Photos that were not in it come from the other phones, as always
export async function restore(uri: string, password: string): Promise<number> {
  const r = restoreFiles();
  try {
    await native!.copyIn(uri, r.path);
    const { spaces, files } = await ask<{ spaces: { space: string }[]; files: string[] }>({ do: 'load', from: r.path, password, into: r.into });
    let n = 0;
    for (const { space } of spaces) if (family.get().spaces.some((s) => s.id === space)) n += await things.merge(space);
    await r.keep(files);
    return n;
  } catch (e) {
    const why = (e as Error).message;
    throw new Error(why.endsWith(': password') ? 'That is not the password of this backup.' : why.endsWith(': someone else') ? 'This backup belongs to another account.' : /: (no archive|broken|empty)/.test(why) ? 'This is not a backup from Zia, or it is damaged.' : why);
  } finally { await ask({ do: 'loaded' }).catch(() => undefined); r.done(); }
}

function pretend(): Native | null {
  if (!TRIAL) return null;
  let b: Backup | null = null;
  const wait = () => new Promise<void>((go) => setTimeout(go, 900));
  return {
    newFile: async () => 'trial', oldFile: async () => 'trial', copyIn: wait,
    plan: async (uri, photos, me) => { b = uri ? { uri, me, drive: true, photos, at: b?.at ?? 0, bytes: 0, failed: false } : null; },
    backUp: async () => { await wait(); if (b) b = { ...b, at: Date.now(), bytes: 3_400_000 }; return true; },
    state: async () => (b ? JSON.stringify(b) : null),
  };
}
