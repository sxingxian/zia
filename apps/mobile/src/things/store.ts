// The app's one Things, on the live line of each family
import { useMemo, useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { clean, idOf, MESSAGE_KEEP_MS, type Poll, type Want } from '@zia/shared';
import { family, useFamily } from '../family/store';
import { files } from '../moments/files';
import { papers } from '../papers/disk';
import { chatOf, choose, mayChat, type Chat, type Message } from './chat';
import { lock } from './lock';
import { mentionsIn } from './mentions';
import { TRIAL } from '../trial';
import { shelf } from './disk';
import { Things, type Shelf } from './things';

export const things = new Things({
  load: shelf.load, save: shelf.save, lock,
  send: (space, text) => family.sayTo(space, text),
  now: Date.now, id: () => Crypto.randomUUID(),
  keep: (space) => { const s = family.get().spaces.find((x) => x.id === space); return MESSAGE_KEEP_MS[!s || s.plus || (s.keep ?? 0) > Date.now() ? 'plus' : 'free']; },
  gone: (id) => { papers.forget(id); void files.forget(id).catch(() => undefined); },
  later: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
});
// Photos and files of the chat, which phones hand to each other (moments/store.ts)
export const post = { want: async (_space: string, _w: Want) => {}, back: (_space: string) => {}, say: (space: string, m: { have: string } | { lack: string }) => family.sayTo(space, JSON.stringify(m)) };
family.rider = {
  opened: (space) => { void things.opened(space); post.back(space); },
  heard: (space, m) => { if ('want' in m) void post.want(space, m.want as Want); else if ('back' in m) post.back(space); else return things.heard(space, m); return true; },
};

// Runs while someone is signed in
export function startThings(me: string) {
  if (TRIAL) void import('./lockTest').then((t) => t.tryLock()).then(() => import('../videos/filmTest')).then((t) => t.tryFilm());
  things.start(me);
  const go = () => { const f = family.get(); if (f.ready && f.me === me) things.spaces(f.spaces.map((s) => s.id)); };
  go();
  return family.subscribe(go);
}
// all: this person signs out. When only the session has ended, their messages wait for them: they are nowhere else
export async function forgetThings(all: boolean) { things.forget(); if (all) await lock?.({ do: 'forget' }).catch(() => undefined); await shelf.clear().catch(() => undefined); }

export const useShelf = (space: string | undefined) => useSyncExternalStore(things.subscribe, () => things.get(space ?? ''), () => things.get(space ?? ''));
export function useChat(space: string | undefined) {
  const all = useShelf(space), { me } = useFamily();
  return chatFor(all, me);
}
// Made once for each state of a shelf: the numbers on the bottom bar are asked for at every step of anyone in the family
const made = new WeakMap<Shelf, { me: string | null; chat: Chat }>();
function chatFor(all: Shelf, me: string | null) {
  let m = made.get(all);
  if (!m || m.me !== me) made.set(all, (m = { me, chat: chatOf(all, me) }));
  return m.chat;
}

// Those one can write to: everyone else here but a child who may not use the chat
const readers = (space: string | undefined, all: Chat) => { const f = family.get(); return (f.people[space ?? ''] ?? []).filter((p) => p.id !== f.me && (p.role !== 'child' || all.children[p.id])).map((p) => ({ id: p.id, name: p.displayName ?? '', avatar: p.avatar })); };
export function useReaders(space: string | undefined) {
  const all = useChat(space), { people, me } = useFamily();
  return useMemo(() => readers(space, all), [space, all, people, me]);
}
// The words of a message, with whom they mention
export function saying(space: string, words: string) {
  const text = clean(words), names = mentionsIn(text, readers(space, chatFor(things.get(space), family.get().me)));
  return { text, ...(names.length && { names }) };
}

export const chat = {
  write: (space: string, text: string, re?: string) => things.put(space, 'msg', Crypto.randomUUID(), { ...saying(space, text), ...(re && { re }) }),
  ask: (space: string, text: string, poll: Poll) => things.put(space, 'msg', Crypto.randomUUID(), { text, poll }),
  plan: (space: string, text: string, plan: { id: string; day: string }) => things.put(space, 'msg', Crypto.randomUUID(), { text, plan }),
  remove: (space: string, id: string) => things.put(space, 'msg', id, null),
  again: (space: string, id: string) => things.again(space, id),
  react: (space: string, id: string, e: string | null) => { const me = family.get().me; if (me) things.put(space, 'react', idOf.react(id, me), e as never && { e: e as never }); },
  // chosen, or taken back. over: whoever asked closes it, or opens it again
  vote: (space: string, m: Message, k: string) => { const me = family.get().me; if (me && m.poll && !m.poll.over) things.put(space, 'vote', idOf.vote(m.id, me), { of: choose(m.poll, k) }); },
  close: (space: string, m: Message, over: boolean) => { const me = family.get().me; if (me && m.poll && m.by === me) things.put(space, 'vote', idOf.vote(m.id, me), { of: m.poll.mine, ...(over && { over: true as const }) }); },
  like: (space: string, id: string, e: string | null) => { const me = family.get().me; if (me) things.put(space, 'like', idOf.like(id, me), e as never && { e: e as never }); },
  seen: (space: string, rev: number) => { const me = family.get().me; if (me) things.put(space, 'seen', idOf.seen(me), { rev }); },
  quiet: (space: string, until: number) => { const me = family.get().me; if (me) things.put(space, 'quiet', idOf.quiet(me), { until }); },
  hide: (space: string, person: string, on: boolean) => { const me = family.get().me; if (me) things.put(space, 'hide', idOf.hide(me, person), on ? {} : null); },
  allow: (space: string, child: string, on: boolean) => things.put(space, 'chat', idOf.chat(child), { on }),
  older: (space: string) => things.older(space),
};

// New messages in each family, for the numbers on the bottom bar and in the list of spaces
let counted: Record<string, number> = {};
function count() {
  const { me, spaces } = family.get();
  const next = Object.fromEntries(spaces.map((s) => { const all = chatFor(things.get(s.id), me); return [s.id, lock && mayChat(s.role, all, me) ? all.unread : 0]; }));
  if (JSON.stringify(next) !== JSON.stringify(counted)) counted = next;
  return counted;
}
const both = (f: () => void) => { const off = [things.subscribe(f), family.subscribe(f)]; return () => off.forEach((x) => x()); };
export const useUnread = () => useSyncExternalStore(both, count, count);
