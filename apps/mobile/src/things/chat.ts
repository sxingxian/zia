// The chat, from everything a family keeps. Pure, tested in Node.
import { idOf, POLL, type DataOf, type Papers, type Poll, type Space, type Thing, type Video } from '@zia/shared';
import { spotsOf, type Spot } from './mentions.ts';
import { LATER, type Shelf } from './things.ts';

type Vote = Extract<Thing, { kind: 'vote' }>;
export type Message = {
  id: string; by: string; at: number; rev: number; text: string;
  shut?: true; // it was sent while this phone was not in the lock
  pic: { w: number; h: number; print: string; full?: string; key: string } | null;
  file: Papers | null;
  poll?: Asked;
  plan?: DataOf<'msg'>['plan'];
  video?: Video;
  names?: Spot[]; // whom it mentions
  re: { id: string; by: string | null; text: string } | null; // by null: it is not here any more
  reactions: { e: string; by: string[] }[];
  state: 'sent' | 'making' | 'waiting' | 'failed' | 'full'; // full: there is no room for its photo
};
// A question to the family, with who chose what. mine: what this person chose
export type Asked = { of: { k: string; t: string; by: string[] }[]; many: boolean; over: boolean; mine: string[]; voted: number };
export const choose = (p: Asked, k: string) => (p.mine.includes(k) ? p.mine.filter((x) => x !== k) : p.many ? [...p.mine, k] : [k]);
function asked(p: Poll, by: string, votes: Vote[], me: string | null): Asked {
  const said = votes.map((v) => ({ by: v.by, of: p.of.map((x) => x.k).filter((k) => v.data!.of.includes(k)).slice(0, p.many ? POLL.most : 1) }));
  return { many: p.many, over: votes.some((v) => v.by === by && v.data!.over), mine: said.find((v) => v.by === me)?.of ?? [], voted: said.filter((v) => v.of.length).length, of: p.of.map((x) => ({ ...x, by: said.filter((v) => v.of.includes(x.k)).map((v) => v.by) })) };
}
// Where a message is told in one line
export const inShort = (m: { text: string; video?: { round?: boolean } | null; pic?: unknown; file?: Papers | null }) => m.text || (m.video ? (m.video.round ? 'Video note' : 'Video') : m.pic ? 'Photo' : m.file?.name ?? '');
export type Chat = {
  ready: boolean; end: boolean; loading: boolean;
  messages: Message[]; // oldest first
  moved: { id: string; by: string; at: number; rev: number; phone: string }[]; // someone reads on another phone since then
  unread: number; last: Message | null;
  seen: Record<string, number>; // by person: everything up to this rev
  quiet: number; // until then
  hidden: string[];
  children: Record<string, boolean>; // who may use it
  lacks: boolean; phones: readonly string[]; // that read here now
};

export function chatOf(shelf: Shelf, me: string | null): Chat {
  const messages: Message[] = [], moved: Chat['moved'] = [], reacts: Extract<Thing, { kind: 'react' }>[] = [], seen: Record<string, number> = {}, hidden: string[] = [], children: Record<string, boolean> = {};
  const votes = new Map<string, Vote[]>();
  let quiet = 0;
  const waits = new Map(shelf.waiting.map((w) => [w.id, w.failed === 'full' ? 'full' : w.failed ? 'failed' : 'waiting'] as const));
  for (const t of shelf.things.values()) {
    if (!t.data) continue;
    if (t.kind === 'hide') hidden.push(t.id.slice(t.id.lastIndexOf(':') + 1));
    else if (t.kind === 'seen') seen[t.by] = t.data.rev;
    else if (t.kind === 'quiet') quiet = t.data.until;
    else if (t.kind === 'chat') children[t.id.slice(5)] = t.data.on;
    else if (t.kind === 'react') reacts.push(t);
    else if (t.kind === 'vote') { const id = t.id.slice(0, 36); votes.set(id, [...(votes.get(id) ?? []), t]); }
  }
  const on = new Map<string, Message['reactions']>();
  for (const r of reacts.sort((a, b) => a.rev - b.rev)) {
    if (hidden.includes(r.by)) continue;
    const id = r.id.slice(0, 36), list = on.get(id) ?? on.set(id, []).get(id)!, same = list.find((x) => x.e === r.data!.e);
    if (same) same.by.push(r.by); else list.push({ e: r.data!.e, by: [r.by] });
  }
  for (const t of shelf.things.values()) {
    if (t.kind === 'phone' && !hidden.includes(t.by)) moved.push({ id: t.id, by: t.by, at: t.at, rev: t.rev, phone: t.data.phone });
    if (t.kind === 'shut' && !hidden.includes(t.by)) messages.push({ id: t.id, by: t.by, at: t.at, rev: t.rev, text: '', pic: null, file: null, re: null, reactions: [], state: 'sent', shut: true });
    if (t.kind !== 'msg' || !t.data || hidden.includes(t.by)) continue;
    const to = t.data.re ? shelf.things.get(t.data.re) : undefined;
    const known = to?.kind === 'msg' && to.data && !hidden.includes(to.by) ? to : undefined;
    const names = spotsOf(t.data.text, t.data.names, t.by, me);
    messages.push({
      id: t.id, by: t.by, at: t.at, rev: t.rev, text: t.data.text, pic: t.data.pic ?? null, file: t.data.file ?? null, reactions: on.get(t.id) ?? [], state: waits.get(t.id) ?? 'sent',
      ...(names.length && { names }),
      ...(t.data.video && { video: t.data.video }),
      ...(t.data.plan && { plan: t.data.plan }),
      ...(t.data.poll && { poll: asked(t.data.poll, t.by, (votes.get(t.id) ?? []).filter((v) => !hidden.includes(v.by)).sort((a, b) => a.rev - b.rev), me) }),
      re: t.data.re ? { id: t.data.re, by: known?.by ?? null, text: known?.data ? inShort(known.data) : '' } : null,
    });
  }
  messages.sort((a, b) => a.rev - b.rev || a.at - b.at);
  const mine = me ? seen[me] ?? 0 : 0;
  return {
    ready: shelf.ready, end: shelf.end, loading: shelf.loading, messages, moved: moved.sort((a, b) => a.rev - b.rev), seen, quiet, hidden, children, lacks: shelf.lacks, phones: shelf.phones.map((p) => p.phone),
    unread: messages.filter((m) => m.by !== me && m.rev > mine && !m.shut).length, last: messages.findLast((m) => !m.shut) ?? null,
  };
}

// A child needs a guardian's yes. Our server decides it too; this only says what to show.
export const mayChat = (role: Space['role'] | undefined, chat: Chat, me: string | null) => role !== 'child' || (!!me && chat.children[me] === true);
export const seenBy = (m: Message, chat: Chat, people: string[]) => people.filter((p) => p !== m.by && m.rev !== LATER && (chat.seen[p] ?? 0) >= m.rev);
export const meant = (m: Message) => !!m.names?.some((s) => s.you);
export const myReaction = (m: Message, me: string | null) => m.reactions.find((r) => !!me && r.by.includes(me))?.e ?? null;
export { idOf };

export type Line = { day: string } | { note: string; shut?: number; by?: string; phone?: string } | { m: Message; name: boolean; face: boolean; foot: boolean };
const GAP = 5 * 60_000;
// Messages of one person close together stand together: the name above the first, the face and the time by the last
// Between them, in one line: messages that this phone cannot open, and who reads on another phone now
export function lines(messages: Message[], me: string | null, moved: Chat['moved'] = []): Line[] {
  const out: Line[] = [], left = [...moved];
  const dayOf = (t: number) => new Date(t).toDateString();
  let latest = -Infinity; // a day is named once. What was written offline yesterday and came today stands under today
  messages.forEach((m, i) => {
    const before = messages[i - 1], after = messages[i + 1];
    const starts = !before || (m.at > latest && dayOf(latest) !== dayOf(m.at));
    latest = Math.max(latest, m.at);
    while (left[0] && left[0].rev < m.rev) { const { id, by, phone } = left.shift()!; out.push({ note: id, by, phone }); }
    if (starts) out.push({ day: dayOf(m.at) });
    if (m.shut) { const l = out.at(-1); if (l && 'shut' in l && l.shut) l.shut++; else out.push({ note: m.id, shut: 1 }); return; }
    const joined = (a: Message | undefined, b: Message | undefined) => !!a && !!b && !a.shut && !b.shut && a.by === b.by && dayOf(a.at) === dayOf(b.at) && Math.abs(b.at - a.at) < GAP;
    const last = !joined(m, after);
    out.push({ m, name: m.by !== me && !joined(before, m), face: m.by !== me && last, foot: last || m.state !== 'sent' });
  });
  for (const p of left) out.push({ note: p.id, by: p.by, phone: p.phone });
  return out;
}
export function dayName(day: string, now: number) {
  const d = new Date(day), days = Math.round((new Date(new Date(now).toDateString()).getTime() - d.getTime()) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: days < 7 ? 'long' : undefined, day: days < 7 ? undefined : 'numeric', month: days < 7 ? undefined : 'long' });
}
// The same inside a sentence
export const dayIn = (at: number, now: number) => { const d = dayName(new Date(at).toDateString(), now); return d === 'Today' || d === 'Yesterday' ? d.toLowerCase() : d; };
