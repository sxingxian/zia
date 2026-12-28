// Videos on their way out: cut, made smaller and cleaned on this phone one after the other, then locked and told to the family.
// Until then they stand in the chat with how far they are. Getting those of the others is the same as for files (papers/store.ts)
import { useSyncExternalStore } from 'react';
import { FILM, piecesOf, VIDEO, type Video } from '@zia/shared';
import { family } from '../family/store';
import { files } from '../moments/files';
import { filming, pictureOf } from '../moments/store';
import { papers } from '../papers/disk';
import { making as busyPapers } from '../papers/store';
import { newKey, printOf } from '../print';
import type { Message } from '../things/chat';
import { saying, things } from '../things/store';
import { LATER } from '../things/things';
import { howFor, type Cut, type How, type Seen } from './cut';
import { film } from './native';

export type Reel = { uri: string; seen: Seen; space: string }; // chosen, and not sent yet
export const reel = { now: null as Reel | null };
// Throws when this phone cannot read it
export async function take(space: string, uri: string): Promise<Reel> {
  const seen = await film.look(uri);
  if (!seen.ms || !seen.w || !seen.h || !seen.bytes) throw new Error('video');
  return (reel.now = { uri, seen, space });
}

type Job = Reel & { id: string; by: string; plus: boolean; cut: Cut; round: boolean; text: string; re?: string; at: number; done: number; failed: boolean; w: number; h: number };
let jobs: Job[] = [], chain: Promise<unknown> = Promise.resolve(), told: Message[] = [];
const watching = new Set<() => void>();
const set = (next: Job[]) => { jobs = next; told = jobs.map(asMessage); for (const f of watching) f(); };
const change = (id: string, p: Partial<Job>) => set(jobs.map((j) => (j.id === id ? { ...j, ...p } : j)));
const asMessage = (j: Job): Message => ({
  id: j.id, by: j.by, at: j.at, rev: LATER, text: j.text, pic: { w: j.w, h: j.h, print: '', key: '' }, file: null, re: null, reactions: [], state: j.failed ? 'failed' : 'making',
  video: { ms: j.cut.until - j.cut.from, bytes: 1, key: '', ...(j.round && { round: true as const }) },
});
const watch = (f: () => void) => { watching.add(f); return () => void watching.delete(f); };
export const useMaking = () => useSyncExternalStore(watch, () => told, () => told);
export const useDone = (id: string) => useSyncExternalStore(watch, () => jobs.find((j) => j.id === id)?.done ?? null, () => null);
export const spaceOf = (id: string) => jobs.find((j) => j.id === id)?.space;

// The first picture is there at once, so it stands in the chat before anything is made
export async function send(r: Reel, cut: Cut, round: boolean, text: string, re?: string) {
  const [first] = await film.frames(r.uri, [cut.from + Math.min(200, (cut.until - cut.from) / 2)], 1_600);
  if (!first) throw new Error('video');
  const p = await pictureOf({ uri: first.uri, width: first.w, height: first.h }, null);
  film.drop(first.uri);
  filming.add(p); busyPapers.add(p.id);
  if (reel.now === r) reel.now = null;
  set([...jobs, { ...r, uri: film.hold(r.uri, p.id), by: family.get().me!, plus: !!family.get().spaces.find((s) => s.id === r.space)?.plus, id: p.id, w: p.w, h: p.h, cut, round, text: text.trim(), re, at: Date.now(), done: 0, failed: false }]);
  note();
  start(p.id);
}
const note = () => film.note(jobs.length ? JSON.stringify(jobs) : null);
// Zia was closed before these were made. Called before anything is cleared up (startMoments)
export function resumeVideos(me: string) {
  if (jobs.length) return;
  let old: Job[] = [];
  try { old = (JSON.parse(film.noted() ?? '[]') as Job[]).filter((j) => j.by === me && film.there(j.uri)); } catch { /* half written: nothing to go by */ }
  for (const j of old) { filming.add({ id: j.id }); busyPapers.add(j.id); }
  set(old.map((j) => ({ ...j, done: 0, failed: false })));
  note();
  for (const j of old) start(j.id);
}
const start = (id: string) => { chain = chain.then(() => run(id)); };
async function run(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  let made: string | null = null;
  const there = () => jobs.some((x) => x.id === id), ms = j.cut.until - j.cut.from;
  const make = async (how: How) => { made = await film.make(j.uri, j.cut, how, j.round, (done) => change(id, { done: done * 0.95 })); return film.look(made); };
  try {
    const how: How = j.round ? { short: VIDEO.note.side, rate: VIDEO.note.rate } : howFor(j.seen, j.plus, ms);
    let seen = await make(how);
    if (seen.bytes > VIDEO.most && there()) { film.drop(made!); seen = await make({ short: Math.min(VIDEO.short, j.seen.w, j.seen.h), rate: Math.floor((VIDEO.most * 7_200) / ms) - VIDEO.sound }); }
    if (!there()) return;
    if (seen.bytes > VIDEO.most || !papers.fits(seen.bytes)) throw new Error('room');
    const from = { space: j.space, by: j.by }, bytes = await papers.take(id, from, made!, FILM), key = newKey(), pic = newKey(), parts: string[] = [];
    for (let n = 0; n < piecesOf(bytes); n++) parts.push(await papers.printLocked(id, n, key));
    const big = await files.printLocked(id, 'big', pic), print = await printOf((await files.bytes(id, 'big'))!);
    if (!there()) return;
    await files.sent(id, ['big'], from);
    const video: Video = { ms: Math.max(1, Math.round(seen.ms)), bytes, key, ...(j.round && { round: true }) };
    things.put(j.space, 'msg', id, { ...saying(j.space, j.text), pic: { w: j.w, h: j.h, print, key: pic }, video, ...(j.re && { re: j.re }) }, false, { p: { big, parts } });
    away(id);
    film.drop(j.uri);
  } catch (e) {
    console.warn('video:', (e as Error).message);
    papers.forget(id);
    if (there()) change(id, { failed: true, done: 0 });
  } finally { if (made) film.drop(made); }
}
const away = (id: string) => { for (const p of filming) if (p.id === id) filming.delete(p); busyPapers.delete(id); set(jobs.filter((j) => j.id !== id)); note(); };
export const again = (id: string) => { change(id, { failed: false }); start(id); };
// Not to be sent after all
export function stop(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  if (j.done && !j.failed) film.stop();
  away(id); papers.forget(id); film.drop(j.uri);
}
export function forgetVideos() { reel.now = null; for (const j of jobs) stop(j.id); film.clear(); }
