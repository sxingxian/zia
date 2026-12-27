// What a family keeps together: messages, plans and moments (photos on the map); notes the same way later. It lives in the family's
// room (apps/api/src/things.ts), and each phone holds a copy. A phone writes to its copy first and sends that when it
// can, so every id is made on the phone: the same thing sent twice counts once.
import { z } from 'zod';
import { clockTime, day, zoneName } from './plans';

const uuid = z.uuid();
const HEARTS = ['❤️', '👍', '😂', '😮', '😢', '🙏'] as const;
export const REACTIONS: readonly string[] = HEARTS;
export const MESSAGE_MAX = 2_000;
// Letters that turn the reading direction round can make a message look like another one
const clean = (v: string) => v.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
const words = (max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().min(1).max(max));

const person = z.string().min(1).max(40);
export const REPEATS = ['day', 'week', 'month', 'year'] as const;
export const plan = z.object({
  title: words(80),
  day, from: clockTime.nullable(), to: clockTime.nullable(), // from null: the whole day. `to` before `from`: it ends on the next day
  days: z.number().int().min(1).max(60).optional(), // of a plan for whole days
  zone: zoneName, // where that clock stands
  who: z.array(person).max(30), // nobody named: everyone
  every: z.enum(REPEATS).nullable(), until: day.nullable(), skip: z.array(day).max(200).optional(), // days it does not happen
  remind: z.number().int().min(0).max(20_160).nullable(), // minutes before
  place: words(80).optional(), note: words(500).optional(),
});
export type Plan = z.infer<typeof plan>;

// A photo, where it was taken. The picture itself goes to our server first (PUT /spaces/:id/moments/:moment).
export const moment = z.object({
  text: words(200).optional(),
  at: z.object({ lon: z.number().min(-180).max(180), lat: z.number().min(-90).max(90) }).nullable(), // null: no place
  taken: z.number().int().min(0).max(8.64e15),
  w: z.number().int().min(1).max(4_000), h: z.number().int().min(1).max(4_000),
});
export type Moment = z.infer<typeof moment>;
export const MOMENT = { small: 320, big: 1_600, smallBytes: 40_000, bigBytes: 600_000 } as const; // the longest side, and what is taken at most
const jpeg = (bytes: number) => z.string().max(Math.ceil(bytes / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'This is not a photo.');
export const momentPicture = z.object({ small: jpeg(MOMENT.smallBytes), big: jpeg(MOMENT.bigBytes) });

export const KINDS = {
  msg: z.object({ text: words(MESSAGE_MAX), re: uuid.optional() }), // re: the message it answers
  react: z.object({ e: z.enum(HEARTS) }),
  seen: z.object({ rev: z.number().int().min(0) }), // everything up to here
  quiet: z.object({ until: z.number().int().min(0).max(1e14) }), // no notifications of messages until then. Only its owner sees it
  hide: z.object({}), // does not want to read this person. Only its owner sees it
  plan,
  moment,
  chat: z.object({ on: z.boolean() }), // whether this child may use the chat: off until a guardian turns it on
} as const;
export type Kind = keyof typeof KINDS;
export type DataOf<K extends Kind> = z.infer<(typeof KINDS)[K]>;
export type Thing<K extends Kind = Kind> = {
  [P in K]: { id: string; kind: P; by: string; at: number; rev: number; data: DataOf<P> | null }; // null: deleted
}[K];

// Messages have an id of their own. Of the others there is one for each person, or for each pair, so it is named after them.
export const idOf = {
  react: (message: string, me: string) => `${message}:${me}`,
  seen: (me: string) => `seen:${me}`,
  quiet: (me: string) => `quiet:${me}`,
  hide: (me: string, person: string) => `hide:${me}:${person}`,
  chat: (child: string) => `chat:${child}`,
};

export const put = z.object({ id: z.string().min(1).max(90), kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]), data: z.unknown() }); // data null: delete it
export type Put = { [K in Kind]: { id: string; kind: K; data: DataOf<K> | null } }[Kind];
export const PUTS = 20; // at once
export const thingsSaid = z.union([
  z.object({ since: z.number().int().min(0) }), // what is new since then; 0: this phone has nothing
  z.object({ older: z.number().int().min(1) }), // messages from before that one
  z.object({ put: z.array(put).min(1).max(PUTS) }),
]);
export type ThingsSaid = { since: number } | { older: number } | { put: Put[] };
// slow: again in a moment. The others are final.
export type No = { id: string; why: 'slow' | 'full' | 'no' };
export type ThingsMessage =
  | { things: Thing[]; fresh?: true; rev?: number; end?: boolean } // fresh: forget what you had. rev: you now have everything up to here. end: whether there are no older messages
  | { older: Thing[]; end: boolean }
  | { ok: string[]; no: No[] }; // what became of each `put`, after the things themselves

export const MESSAGE_KEEP_MS = 365 * 24 * 3_600_000;
export const PLAN_KEEP_MS = MESSAGE_KEEP_MS; // after it is over
export const ALWAYS = 1e14; // quiet until turned on again
export const reportMessage = z.object({ message: uuid });
