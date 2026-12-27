// The chat, from everything a family keeps. Pure, tested in Node.
import { idOf, type Papers, type Space, type Thing } from '@zia/shared';
import { LATER, type Shelf } from './things.ts';

export type Message = {
  id: string; by: string; at: number; rev: number; text: string;
  pic: { w: number; h: number; print: string; full?: string } | null;
  file: Papers | null;
  re: { id: string; by: string | null; text: string } | null; // by null: it is not here any more
  reactions: { e: string; by: string[] }[];
  state: 'sent' | 'waiting' | 'failed' | 'full'; // full: there is no room for its photo
};
// Where a message is told in one line
export const inShort = (m: { text: string; pic?: unknown; file?: Papers | null }) => m.text || (m.pic ? 'Photo' : m.file?.name ?? '');
export type Chat = {
  ready: boolean; end: boolean; loading: boolean;
  messages: Message[]; // oldest first
  unread: number; last: Message | null;
  seen: Record<string, number>; // by person: everything up to this rev
  quiet: number; // until then
  hidden: string[];
  children: Record<string, boolean>; // who may use it
};

export function chatOf(shelf: Shelf, me: string | null): Chat {
  const messages: Message[] = [], reacts: Extract<Thing, { kind: 'react' }>[] = [], seen: Record<string, number> = {}, hidden: string[] = [], children: Record<string, boolean> = {};
  let quiet = 0;
  const waits = new Map(shelf.waiting.map((w) => [w.id, w.failed === 'full' ? 'full' : w.failed ? 'failed' : 'waiting'] as const));
  for (const t of shelf.things.values()) {
    if (!t.data) continue;
    if (t.kind === 'hide') hidden.push(t.id.slice(t.id.lastIndexOf(':') + 1));
    else if (t.kind === 'seen') seen[t.by] = t.data.rev;
    else if (t.kind === 'quiet') quiet = t.data.until;
    else if (t.kind === 'chat') children[t.id.slice(5)] = t.data.on;
    else if (t.kind === 'react') reacts.push(t);
  }
  const on = new Map<string, Message['reactions']>();
  for (const r of reacts.sort((a, b) => a.rev - b.rev)) {
    if (hidden.includes(r.by)) continue;
    const id = r.id.slice(0, 36), list = on.get(id) ?? on.set(id, []).get(id)!, same = list.find((x) => x.e === r.data!.e);
    if (same) same.by.push(r.by); else list.push({ e: r.data!.e, by: [r.by] });
  }
  for (const t of shelf.things.values()) {
    if (t.kind !== 'msg' || !t.data || hidden.includes(t.by)) continue;
    const to = t.data.re ? shelf.things.get(t.data.re) : undefined;
    const known = to?.kind === 'msg' && to.data && !hidden.includes(to.by) ? to : undefined;
    messages.push({
      id: t.id, by: t.by, at: t.at, rev: t.rev, text: t.data.text, pic: t.data.pic ?? null, file: t.data.file ?? null, reactions: on.get(t.id) ?? [], state: waits.get(t.id) ?? 'sent',
      re: t.data.re ? { id: t.data.re, by: known?.by ?? null, text: known?.data ? inShort(known.data) : '' } : null,
    });
  }
  messages.sort((a, b) => a.rev - b.rev || a.at - b.at);
  const mine = me ? seen[me] ?? 0 : 0;
  return {
    ready: shelf.ready, end: shelf.end, loading: shelf.loading, messages, seen, quiet, hidden, children,
    unread: messages.filter((m) => m.by !== me && m.rev > mine).length, last: messages.at(-1) ?? null,
  };
}

// A child needs a guardian's yes. Our server decides it too; this only says what to show.
export const mayChat = (role: Space['role'] | undefined, chat: Chat, me: string | null) => role !== 'child' || (!!me && chat.children[me] === true);
export const seenBy = (m: Message, chat: Chat, people: string[]) => people.filter((p) => p !== m.by && m.rev !== LATER && (chat.seen[p] ?? 0) >= m.rev);
export const myReaction = (m: Message, me: string | null) => m.reactions.find((r) => !!me && r.by.includes(me))?.e ?? null;
export { idOf };

export type Line = { day: string } | { m: Message; name: boolean; face: boolean; foot: boolean };
const GAP = 5 * 60_000;
// Messages of one person close together stand together: the name above the first, the face and the time by the last
export function lines(messages: Message[], me: string | null): Line[] {
  const out: Line[] = [];
  const dayOf = (t: number) => new Date(t).toDateString();
  messages.forEach((m, i) => {
    const before = messages[i - 1], after = messages[i + 1];
    const starts = !before || dayOf(before.at) !== dayOf(m.at);
    if (starts) out.push({ day: dayOf(m.at) });
    const joined = (a: Message | undefined, b: Message | undefined) => !!a && !!b && a.by === b.by && dayOf(a.at) === dayOf(b.at) && Math.abs(b.at - a.at) < GAP;
    const last = !joined(m, after);
    out.push({ m, name: m.by !== me && !joined(before, m), face: m.by !== me && last, foot: last || m.state !== 'sent' });
  });
  return out;
}
export function dayName(day: string, now: number) {
  const d = new Date(day), days = Math.round((new Date(new Date(now).toDateString()).getTime() - d.getTime()) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: days < 7 ? 'long' : undefined, day: days < 7 ? undefined : 'numeric', month: days < 7 ? undefined : 'long' });
}
// The same inside a sentence
export const dayIn = (at: number, now: number) => { const d = dayName(new Date(at).toDateString(), now); return d === 'Today' || d === 'Yesterday' ? d.toLowerCase() : d; };
