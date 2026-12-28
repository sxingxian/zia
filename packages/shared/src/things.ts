// What a family keeps together: messages, plans, moments (photos on the map) and notes on the fridge door. It lives in the family's
// room (apps/api/src/things.ts), and each phone holds a copy. A phone writes to its copy first and sends that when it
// can, so every id is made on the phone: the same thing sent twice counts once.
import { z } from 'zod';
import { clockTime, day, zoneName } from './plans';

const uuid = z.uuid();
const HEARTS = ['❤️', '👍', '😂', '😮', '😢', '🙏'] as const;
export const REACTIONS: readonly string[] = HEARTS;
export const MESSAGE_MAX = 2_000;
// Letters that turn the reading direction round can make a message look like another one
export const clean = (v: string) => v.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
const words = (max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().min(1).max(max));

const person = z.string().min(1).max(40);
export const PLAN = { days: 60, step: 99, reminders: 5 } as const;
const minutes = z.number().int().min(0).max(20_160);
export const REPEATS = ['day', 'week', 'month', 'year'] as const;
export const plan = z.object({
  title: words(80),
  day, from: clockTime.nullable(), to: clockTime.nullable(), // from null: the whole day. `to` before `from`: it ends on the next day
  days: z.number().int().min(1).max(PLAN.days).optional(), // how many days it lasts, the first and the last included. With a time it ends on the last one, at `to`
  zone: zoneName, // where that clock stands
  who: z.array(person).max(30), // nobody named: everyone
  every: z.enum(REPEATS).nullable(), until: day.nullable(), skip: z.array(day).max(200).optional(), // days it does not happen
  step: z.number().int().min(1).max(PLAN.step).optional(), // 2: every other day, week, month or year
  on: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine((a) => a.every((n, i) => !i || n > a[i - 1]!)).optional(), // the days of the week, Monday is 0. Without it: that of `day`
  remind: minutes.nullable(), also: z.array(minutes).max(PLAN.reminders - 1).optional(), // before. also: more of them
  edit: z.array(person).max(30).optional(), // who may change it (mayEdit)
  place: words(80).optional(), note: words(500).optional(),
});
export type Plan = z.infer<typeof plan>;

// A photo, where it was taken. The picture itself goes to our server first (PUT /spaces/:id/pictures/:id).
const side = z.number().int().min(1).max(4_000);
export const moment = z.object({
  text: words(200).optional(),
  at: z.object({ lon: z.number().min(-180).max(180), lat: z.number().min(-90).max(90) }).nullable(), // null: no place
  taken: z.number().int().min(0).max(8.64e15),
  w: side, h: side,
});
export type Moment = z.infer<typeof moment>;
// The longest side, and what is taken at most. `full`: a moment as large as the plan allows (`pixels`), or a photo in the
// chat as it was taken, which only goes to the others in a space with Zia Plus
export const MOMENT = { small: 320, big: 1_600, full: 12_000, smallBytes: 40_000, bigBytes: 600_000, fullBytes: 15_000_000 } as const;
export const MOMENTS = { free: { pixels: 4_000_000, bytes: 3_000_000 }, plus: { pixels: 8_000_000, bytes: 6_000_000 } } as const; // of one photo
const jpeg = (bytes: number) => z.string().max(Math.ceil(bytes / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'This is not a photo.');
export const momentPicture = z.object({ small: jpeg(MOMENT.smallBytes), big: jpeg(MOMENT.bigBytes) });

// A note on the fridge door: drawn by hand, typed, or a list to tick off (its text is the title then).
export const PAPERS = ['yellow', 'pink', 'blue', 'green', 'purple'] as const;
export const NOTE = { side: 1_000, points: 6_000, strokes: 400, items: 30, each: 100, wide: 1_000, deep: 40_000 } as const; // each: notes of one family. The door is `wide` on every phone, so it looks the same on all
const spot = z.number().int().min(0).max(NOTE.side);
export const note = z.object({
  paper: z.enum(PAPERS),
  text: words(300).optional(),
  list: z.array(z.object({ k: z.string().regex(/^[a-z0-9]{4,12}$/), t: words(60) })).min(1).max(NOTE.items).optional(), // k: its name, for `tick`
  ink: z.array(z.object({ c: z.number().int().min(0).max(3), p: z.array(spot).min(2).max(4_000).refine((p) => p.length % 2 === 0) })).min(1).max(NOTE.strokes).optional(), // c: which pen. p: x, y, x, y
  last: person.optional(), // who changed it last, when that is not who put it up. Our server says so, never a phone
}).refine((n) => (n.ink ? !n.text && !n.list && n.ink.reduce((s, x) => s + x.p.length, 0) <= 2 * NOTE.points : !!n.text || !!n.list), 'This note is empty.')
  .refine((n) => new Set(n.list?.map((x) => x.k)).size === (n.list?.length ?? 0));
export type Note = z.infer<typeof note>;

// What a photo of the chat must be, so that nobody can pass on another one: SHA-256
const print = z.string().regex(/^[0-9a-f]{64}$/);
const base64 = (min: number, max = min) => z.string().min(min).max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const key = base64(44); // what a photo or file of the chat is locked with. It only travels inside the locked message

// Another file in the chat, such as a PDF. Like photos it is only on the phones of the family, which hand it to each other
// in pieces, each with its own print. alone: up to this size it comes by itself, a larger one when someone taps it.
export const FILE = { piece: 4_000_000, alone: 5_000_000, free: 20_000_000, plus: 100_000_000 } as const;
export const typeOf = (name: string) => /[^.]\.([a-z0-9]{1,8})$/i.exec(name)?.[1]!.toLowerCase() ?? null;
// What can run by itself once it is opened, on a phone or a computer. Zia never passes these on
const RUNS = new Set('apk apks apkm xapk aab ipa app dmg pkg deb rpm run sh bash command jar exe msi msix appx bat cmd com scr pif cpl msc dll sys ps1 psm1 vb vbs vbe js jse mjs wsf wsh ws hta reg lnk url scf inf iso img vhd vhdx html htm xhtml mht mhtml svg docm dotm xlsm xltm xlam xll pptm ppsm potm one'.split(' '));
const PHOTOS = new Set('jpg jpeg jpe png gif webp heic heif avif bmp tif tiff dng raw'.split(' ')); // they say where they were taken, and that goes only when they are sent as a photo
export const refused = (name: string) => { const t = typeOf(name); return !t || RUNS.has(t) ? 'kind' as const : PHOTOS.has(t) ? 'photo' as const : null; };
// A name that is safe on every phone. The end stays, as it says what kind of file it is
export function fileName(v: string) {
  const s = clean(v.normalize('NFC')).replace(/[\u0000-\u001F\\/:*?"<>|\u200B-\u200D\u2028\u2029\u2060\uFEFF]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, ''), t = typeOf(s);
  return t && s.length > 100 ? `${s.slice(0, 99 - t.length).trim()}.${t}` : s;
}
const file = z.object({
  name: z.string().max(400).refine((v) => v === fileName(v) && !refused(v), 'This kind of file cannot be sent.'),
  bytes: z.number().int().min(1).max(FILE.plus),
  key,
});
export const piecesOf = (bytes: number) => Math.ceil(bytes / FILE.piece);
export type Papers = z.infer<typeof file>;

// A video in the chat, or a round note. Its first picture is the photo of its message (`pic`), the film itself goes in pieces
// like a file. Made smaller on the phone: short is the shorter side of what a space without Zia Plus sends
export const VIDEO = { most: FILE.plus, short: 720, rate: 2_000_000, sound: 128_000, note: { side: 400, ms: 60_000, rate: 540_000 } } as const; // a note stays under FILE.alone, so it always comes by itself
export const FILM = 'video.mp4';
const video = z.object({ ms: z.number().int().min(1).max(4 * 3_600_000), bytes: z.number().int().min(1).max(VIDEO.most), key, round: z.literal(true).optional() });
export type Video = z.infer<typeof video>;

export const phoneName = z.string().regex(/^[0-9a-f]{32}$/); // made by the lock of each phone
// Messages and their reactions are locked on the phone (apps/mobile/modules/zia-lock): our server sees who and when, never
// what. What it is given instead of the words:
export const sealed = z.object({
  s: base64(1, 24_000).optional(), // the locked words. Taken out of the room after LOCK_KEEP_MS, as every phone has them by then
  c: base64(44), // a promise about them: with it a report can be proven, and without a report it says nothing
  to: phoneName.optional(), // `hand`: only for the person with this phone
  p: z.object({ big: print.optional(), full: print.optional(), parts: z.array(print).min(1).max(Math.ceil(FILE.plus / FILE.piece)).optional() }).refine((p) => (p.parts ? !p.full : !!p.big)).optional(), // the prints of its photo or its file, locked as they travel. Both: of a video
});
export type Sealed = z.infer<typeof sealed>;
export const LOCKED = ['msg', 'react', 'vote', 'hand'] as const;
export type Locked = (typeof LOCKED)[number];
export const isLocked = (kind: string): kind is Locked => (LOCKED as readonly string[]).includes(kind);
export type Card = { user: string; phone: string };

// A question to the family. The question is the text of its message; k is the name of an answer, for `vote`
export const POLL = { least: 2, most: 10, each: 100 } as const;
const choice = z.string().regex(/^[a-z0-9]{4,12}$/);
const poll = z.object({ of: z.array(z.object({ k: choice, t: words(POLL.each) })).min(POLL.least).max(POLL.most).refine((a) => new Set(a.map((x) => x.k)).size === a.length), many: z.boolean() });
export type Poll = z.infer<typeof poll>;

// Whom a message mentions, and where its text says so. A phone checks that it fits (apps/mobile/src/things/mentions.ts)
export const ALL = 'all', MENTIONS = 40;
const mention = z.object({ who: person, i: z.number().int().min(0).max(MESSAGE_MAX), n: z.number().int().min(2).max(100) });
export type Mention = z.infer<typeof mention>;

export const KINDS = {
  msg: z.object({
    text: z.string().max(2 * MESSAGE_MAX).transform(clean).pipe(z.string().max(MESSAGE_MAX)),
    re: uuid.optional(), // the message it answers
    names: z.array(mention).max(MENTIONS).optional(),
    pic: z.object({ w: side, h: side, print, full: print.optional(), key }).optional(), // it comes with a photo, which is only on the phones of the family
    file: file.optional(),
    video: video.optional(),
    poll: poll.optional(),
    plan: z.object({ id: uuid, day }).optional(), // a plan of the family, and which day of it. The text says it too, for when it is gone
  }).refine((m) => (m.plan ? !!m.text && !m.pic && !m.file && !m.video && !m.poll : m.video ? !!m.pic && !m.file && !m.poll : m.poll ? !!m.text && !m.pic && !m.file : m.pic && m.file ? false : m.text || m.pic || m.file)),
  react: z.object({ e: z.enum(HEARTS) }), // to a message
  vote: z.object({ of: z.array(choice).max(POLL.most), over: z.literal(true).optional() }), // over: whoever asked has closed it. From anyone else it says nothing
  hand: z.object({ to: phoneName, key, inner: key, bytes: z.number().int().min(1).max(FILE.plus) }), // the chat so far, for a new phone: a file that goes from phone to phone (key: of its pieces, inner: of itself)
  like: z.object({ e: z.enum(HEARTS) }), // to a moment
  seen: z.object({ rev: z.number().int().min(0) }), // everything up to here
  quiet: z.object({ until: z.number().int().min(0).max(1e14) }), // no notifications of messages until then. Only its owner sees it
  hide: z.object({}), // does not want to read this person. Only its owner sees it
  plan,
  moment,
  note,
  spot: z.object({ x: z.number().int().min(0).max(NOTE.wide), y: z.number().int().min(0).max(NOTE.deep) }), // where a note hangs. By itself, so that moving it and writing on it do not get in each other's way. The one moved last lies on top
  tick: z.object({ on: z.boolean() }), // one line of a list. By itself, so that two people can tick at the same time
  chat: z.object({ on: z.boolean() }), // whether this child may use the chat: off until a guardian turns it on
} as const;
export type Kind = keyof typeof KINDS;
export type DataOf<K extends Kind> = z.infer<(typeof KINDS)[K]>;
export type Thing<K extends Kind = Kind> = {
  [P in K]: { id: string; kind: P; by: string; at: number; rev: number; data: DataOf<P> | null }; // null: deleted
}[K];
// The same as it is in the room and on the way
type Stamp = { id: string; by: string; at: number; rev: number };
export type LockRow = Stamp & { kind: 'lock'; data: { s: string; phone: string } }; // a phone came in, or phones were taken out
export type Passed = Thing<Exclude<Kind, Locked>> | (Stamp & { kind: Locked; data: Sealed | null }) | LockRow;

// Messages have an id of their own. Of the others there is one for each person, or for each pair, so it is named after them.
export const idOf = {
  react: (message: string, me: string) => `${message}:${me}`,
  vote: (message: string, me: string) => `${message}:${me}:vote`,
  like: (moment: string, me: string) => `${moment}:${me}`,
  tick: (note: string, line: string) => `${note}:${line}`,
  spot: (note: string) => `${note}:@`, // never the name of a line
  seen: (me: string) => `seen:${me}`,
  quiet: (me: string) => `quiet:${me}`,
  hide: (me: string, person: string) => `hide:${me}:${person}`,
  chat: (child: string) => `chat:${child}`,
};

export const put = z.object({ id: z.string().min(1).max(90), kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]), data: z.unknown(), was: z.number().int().min(0).optional() }); // data null: delete it. was: the rev of the note that this one was made from, as anyone may change it
export type Put = { [K in Kind]: { id: string; kind: K; data: DataOf<K> | null } }[Kind];
export const PUTS = 20, PUT_LETTERS = 90_000; // at once
export const thingsSaid = z.union([
  z.object({ since: z.number().int().min(0), afresh: z.literal(true).optional(), phone: phoneName.optional() }), // what is new since then; 0: this phone has nothing. afresh: it has only the messages up to there. phone: it can lock and open
  z.object({ put: z.array(put).min(1).max(PUTS), turn: z.number().int().min(0).optional() }), // turn: the last change of the lock that this phone knew when it locked them
  z.object({ stamps: z.number().int().min(0) }), // which messages there are before this one, for a phone that brings them from elsewhere
  z.object({ door: z.literal(true) }), // it wants to come in: what does it need for that?
  z.object({ lock: z.object({ s: base64(1, 90_000), info: base64(1, 90_000), turn: z.number().int().min(0), v: z.number().int().min(0), tidy: z.boolean() }) }), // it comes in, or takes out those who may not read any more (tidy)
  z.object({ have: z.string().max(40) }), // the photo that was asked for: it comes now (PUT …/pictures/:id?ask=…)
  z.object({ lack: z.string().max(40) }), // or it is not on this phone
  z.object({ awake: z.literal(true) }), // a closed phone that was woken to hand photos on, and wants to hear of nothing else
]);
export type ThingsSaid = { since: number; afresh?: true; phone?: string } | { put: (Omit<Put, 'data'> & { data: unknown; was?: number })[]; turn?: number } | { stamps: number } | { door: true } | { lock: { s: string; info: string; turn: number; v: number; tidy: boolean } } | { have: string } | { lack: string } | { awake: true };
export type Part = `p${number}`; // a piece of a file, counted from 0
export type Want = { ask: string; id: string; size: 'big' | 'full' | Part };
export const partOf = (size: unknown) => { const m = /^p(\d{1,2})$/.exec(String(size)); return m ? Number(m[1]) : null; };
// slow: again in a moment. late: locked before the last change of the lock, so lock it again. The others are final.
// old: someone else changed that note first, so put the two together (it comes along)
export type No = { id: string; why: 'slow' | 'full' | 'late' | 'old' | 'no' };
// The lock as the room knows it. turn: its last change. stay: the phones that may read. tidy: others have to be taken out
// before anyone may write. people: the family, so that nothing is kept of who left
export type Stamped = Stamp & { kind: 'msg' | 'react' | 'vote'; c: string };
export const STAMPS = 500; // at once
export const HAND_KEEP_MS = 2 * 24 * 3_600_000; // the chat for a new phone waits so long to be fetched
export type LockState = { turn: number; v: number; stay: Card[]; tidy: boolean; people: string[] };
export type ThingsMessage =
  | { things: Passed[]; fresh?: true; rev?: number } // fresh: forget what you had, but for the messages. rev: you now have everything up to here
  | { lock: LockState } // after everything that came before
  | { door: { info: string | null; turn: number } } // info null: nobody is in, so begin
  | { stamps: Stamped[]; end: boolean } // the newest first
  | { want: Want } // someone in the family is waiting for a photo of the chat
  | { back: true } // another phone is there now: it may have photos that this one lacks
  | { ok: string[]; no: No[] }; // what became of each `put`, after the things themselves

// Messages, and on the phones their photos. Moments, notes and plans to come stay until someone deletes them
const DAYS = 24 * 3_600_000;
export const MESSAGE_KEEP_MS = { free: 183 * DAYS, plus: 731 * DAYS } as const;
export const LOCK_KEEP_MS = 30 * DAYS; // a phone that was away for longer has to come in anew
export const PLAN_KEEP_MS = 365 * DAYS; // after it is over
export const ALWAYS = 1e14; // quiet until turned on again
export const reportMessage = z.object({ message: uuid, picture: jpeg(MOMENT.bigBytes).optional(), proof: z.object({ data: z.string().max(12_000), k: key }).optional() }); // picture: from the phone, as our server does not keep those of the chat. proof: the words of a message, which only phones can read
