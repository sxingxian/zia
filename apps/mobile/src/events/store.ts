// The event that is being made, the code that is being looked at, and whether the space on the screen is over
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform, Share } from 'react-native';
import type { LonLat, Space } from '@zia/shared';
import { family } from '../family/store';
import { api } from '../api';
import { isOver, when } from './events';

export type Making = { name: string; night: number; place: (LonLat & { name: string }) | null; placing: boolean }; // night: which of the choices
const told = new Set<() => void>();
export const making = {
  now: null as Making | null,
  set(m: Making | null) { making.now = m; for (const f of told) f(); },
  change(p: Partial<Making>) { if (making.now) making.set({ ...making.now, ...p }); },
};
export const useMaking = () => useSyncExternalStore((f) => { told.add(f); return () => void told.delete(f); }, () => making.now, () => making.now);

// True from the very second it ends
export function useOver(space: Space | undefined) {
  const ends = space?.ends, [, again] = useState(0);
  useEffect(() => { const left = (ends ?? 0) - Date.now(); if (left > 0) { const t = setTimeout(() => again((n) => n + 1), left + 50); return () => clearTimeout(t); } }, [ends]);
  return isOver(space, Date.now());
}

// What stands after # never reaches a server or the preview of a chat app
const PAGE = 'https://ziaapp.midnightpoetry.studio/join#';
export const linkOf = (code: string) => PAGE + code;
export const sendEvent = (s: Pick<Space, 'name'>, ends: number, code: string) =>
  void Share.share({ message: `Join ${s.name} on Zia. It ends ${when(ends, Date.now())}: ${linkOf(code)}` }).catch(() => undefined);

export async function endAt(space: string, ends: number | null) {
  await api(`/spaces/${space}/end`, { body: { ends } });
  await family.refresh();
}

// A code from a link, kept while its owner signs in first
const KEY = 'zia.join';
let code: string | null = null;
export const invited = {
  set(v: string | null) { code = v; if (Platform.OS === 'web') { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } },
  get: () => code ?? (Platform.OS === 'web' ? sessionStorage.getItem(KEY) : null),
};
