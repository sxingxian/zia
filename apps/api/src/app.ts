import { Buffer } from 'node:buffer';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import * as s from '@zia/shared';
import { hex, type Db } from './db';
import { base64url, eventCode, hmac, newEmailCode, newInviteCode, newNikoCode, newSessionToken as newToken, newTripId, printOf, sha256 } from './crypto';
import type { Mailer } from './email';
import { limiter, type BusSource } from './bus';
import type { AskFeed } from './feeds';
import { goesNowhere, KeyMissing, open, seal } from './keys';
import type { Bought, Shop } from './plus';
import { PLAN_FILE, type Plans } from './plans';
import { ROAD_AREAS, ROAD_FILE, type Roads } from './roads';
import { plainJpeg, plainWithin } from './jpeg';
import { madeBy, signedBy, toAdd, toSignIn, unb64 } from './passkeys';
import { inWords, named } from './niko';
import { COUNTRY, FILE, RECHECK_MS, VERSION, archiveOf, key, openArchive, readEntry, readManifest, type MapSource, type MapStore, type Range, type Tiles } from './maps';
import type { Trips } from './trips';
import { isText, type TextName, type TextNews, type TextVersion } from '@zia/shared/texts';

export type Maps = { store: MapStore; source: MapSource; limitBytes: number };
export type Rooms = {
  sync(space: string, rules: s.Rules): Promise<void>;
  connect(space: string, user: string, session: string, req: Request): Promise<Response>;
  // sharing passes, by their hash. `session` is the sign-in a pass came from, and ends with
  grant(space: string, user: string, session: string, pass: string, until: number): Promise<boolean>;
  report(space: string, pass: string, said: s.Said): Promise<s.Told | null>;
  end(space: string, session: string): Promise<void>;
  sos(space: string, user: string, act: s.SosAct): Promise<boolean>; // false: it does not count in this family
  pastSos(space: string): Promise<s.PastSos[]>;
  message(space: string, user: string, id: string, proof?: { data: string; k: string }): Promise<{ by: string; at: number; text: string; picture: Uint8Array | null; print: string | null; drawing: string | null } | 'unproven' | null>; // a message, a moment or a note that they can read
  keepPicture(space: string, user: string, id: string, small: Uint8Array, big: Uint8Array): Promise<'ok' | 'no' | 'slow' | 'full'>;
  give(space: string, user: string, id: string, ask: string, photo: Uint8Array): Promise<boolean>; // a photo of the chat, from a phone that was asked for it (post.ts)
  picture(space: string, user: string, id: string, size: 'small' | s.Want['size']): Promise<Uint8Array | 'later' | null>;
  keepFull(space: string, user: string, id: string, photo: ReadableStream<Uint8Array>): Promise<'ok' | 'no' | 'full' | 'bad'>; // the same photo, larger
  asked(space: string, by: string, whom: string): Promise<void>; // to take the space over: a notification
  live(space: string): Promise<s.Live[]>; // everyone's latest, by the same rules as on the map
  clear?(space: string): Promise<void>; // an event that is long over
};
export type Deps = { db: Db; mail: Mailer; pepper: string; maps?: Maps; rooms?: Rooms; trips?: Trips; bus?: Partial<Record<string, BusSource>>; feed?: AskFeed; plans?: Plans; roads?: Roads; switches?: () => Promise<s.BusSwitches>; texts?: (name: TextName) => Promise<TextVersion[]>; textNews?: () => Promise<TextNews[]>; shop?: Shop; secret?: string; signers?: () => Promise<string[]>; reviewer?: (email: string) => Promise<string | null> };
type Env = { Variables: { deps: Deps; userId: string; tokenHash: string } };

type PlusRow = { state: 'pending' | 'on' | 'unpaid' | 'ended'; until: number | null; renews: boolean; age: number; iv: string; sealed: string };
const MY_PLUS = `select state, floor(extract(epoch from until) * 1000)::float8 as until, renews, extract(epoch from now() - checked_at)::float8 * 1000 as age, encode(iv, 'hex') as iv, encode(sealed, 'hex') as sealed from app.my_plus()`;
type Till = { db: Db; shop: Shop; secret: string; rooms?: Rooms };
// Google is told that we have a purchase only after it is saved: otherwise it could be paid for and lost
async function savePlus({ db, shop, secret, rooms }: Till, userId: string, token: string, b: Bought) {
  const [{ iv, sealed }, hash] = [await seal(secret, 'purchase', token), hex(await sha256(token))];
  const save = (told: boolean) => db.run(userId, "select app.save_plus(decode($1, 'hex'), decode($2, 'hex'), decode($3, 'hex'), $4, $5, $6, $7)", [hash, iv, sealed, b.state, b.until, b.renews, told]);
  await save(b.told);
  // Every space of this person hears of it. If one does not, it asks the next time someone opens it
  if (rooms) for (const { space, rules } of await db.run<{ space: string; rules: s.Rules }>(userId, 'select space, rules from app.my_space_rules()')) await rooms.sync(space, rules).catch((e: Error) => console.error('room:', e.message));
  if (b.told || b.state === 'pending' || b.state === 'ended') return;
  try { await shop.tell(token); await save(true); } catch (e) { console.error('plus:', (e as Error).message); } // the clock below tries again
}
async function askAgain(till: Till, p: { userId: string; until: number | null; iv: string; sealed: string }) {
  const token = await open(till.secret, 'purchase', p.iv, p.sealed), b = await till.shop.look(token);
  if (!b && (p.until ?? 0) > Date.now()) throw new Error('google does not know a paid purchase'); // more likely our fault than theirs
  await savePlus(till, p.userId, token, b ?? { state: 'ended', until: null, renews: false, told: true, account: null });
}
// Renewed, paid late, given back. A few at a time: each asks about 4 times, and one request may ask 50 times on Cloudflare's free plan
export async function renewPlus({ db, shop, secret, rooms }: Deps) {
  if (!shop || !secret || !(await shop.ready())) return;
  for (const p of await db.run<{ userId: string; until: number | null; iv: string; sealed: string }>(null, `select user_id as "userId", floor(extract(epoch from until) * 1000)::float8 as until, encode(iv, 'hex') as iv, encode(sealed, 'hex') as sealed from app.plus_due(8)`)) {
    await askAgain({ db, shop, secret, rooms }, p).catch((e) => console.error('plus:', (e as Error).message));
  }
}

// Events that ended 7 days ago. Their rooms empty themselves by then; this is for one that was asleep
export async function clearEvents({ db, rooms }: Deps) {
  for (const { id } of await db.run<{ id: string }>(null, 'select app.clear_events() as id')) await rooms?.clear?.(id).catch((e) => console.error('room:', (e as Error).message));
}

// Zia has no timer of its own: what is due every few hours is done while someone uses it, by whoever comes first (0024).
// Nobody waits for it, and one that fails holds up no other.
export async function upkeep(d: Deps) {
  const [r] = await d.db.run<{ mine: boolean | null }>(null, 'select app.upkeep_due() as mine');
  if (!r?.mine) return;
  for (const x of await Promise.allSettled([renewPlus(d), clearEvents(d), d.db.run(null, 'select app.tidy()')])) if (x.status === 'rejected') console.error('upkeep:', (x.reason as Error).message);
}
const LOOK_AGAIN = 30 * 60_000; // how often one copy of this Worker asks whether anything is due
let lookedAt = 0;

export const SESSION_COOKIE = '__Host-zia_session';
const MAX_AGE = 30 * 24 * 3600;
const uuid = z.uuid();

class ApiError extends Error {
  constructor(readonly status: 400 | 401 | 402 | 403 | 404 | 409 | 429 | 503, readonly code: string, message: string) {
    super(message);
  }
}

// exceptions raised inside the database functions, by message
const DB_ERRORS: Record<string, [ApiError['status'], string]> = {
  not_signed_in: [401, 'Please sign in again.'],
  pause_locked: [403, 'A guardian keeps your location on. Ask them if you need a break.'],
  forbidden: [403, 'You cannot do that in this space.'],
  offer_over: [409, 'You are not asked any more.'],
  plan_required: [402, 'Owning another space needs Zia Plus.'],
  too_many_spaces: [409, 'You have 10 spaces of your own already.'],
  too_many_passkeys: [409, 'You have 10 devices already. Remove one first.'],
  ask_over: [409, 'That took too long. Please try again.'],
  not_yours: [409, 'This Zia Plus belongs to another account.'],
  too_many_invites: [409, 'This space already has 10 open invites.'],
  rate_limited: [429, 'Too many tries. Wait a while and try again.'],
  adults_only: [403, 'Only adults can start an event.'],
  bad_end: [400, 'An event can last up to 8 days.'],
  too_many_events: [409, 'You already have 3 events. End one first.'],
  event_over: [409, 'This event is over.'],
  event_full: [409, 'This event is full. 50 people can be there.'],
  child_with_guardian: [403, 'A parent or guardian has to join this event first. Then you can.'],
  child_no_link: [403, 'A link can be opened by anyone, so only adults can make one.'],
  heir_needed: [409, 'Your families have changed. Please choose again who takes over.'],
};

// what a code can answer other than ok
function checkCode(status?: string) {
  if (status === 'expired') throw new ApiError(400, 'expired', 'That code has expired. Ask for a new one.');
  if (status === 'locked') throw new ApiError(429, 'locked', 'Too many wrong codes. Ask for a new one.');
  if (status === 'closed') throw new ApiError(403, 'closed', 'This account was closed. Write to us if you think that is a mistake.');
  if (status !== 'ok') throw new ApiError(400, 'wrong_code', 'That code is not right.');
}

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const json = await c.req.json().catch(() => {
    throw new ApiError(400, 'bad_json', 'The request body must be JSON.');
  });
  const r = schema.safeParse(json);
  if (!r.success) throw new ApiError(400, 'invalid', r.error.issues[0]?.message ?? 'Invalid request.');
  return r.data;
}

const isNative = (c: Context) => c.req.header('x-zia-client') === 'native';

// work that may finish after the response; tests (no execution context) wait for it instead
function later(c: Context, p: Promise<unknown>) {
  const q = p.catch((e) => console.error('map cache:', e));
  try {
    c.executionCtx.waitUntil(q);
  } catch {
    return q;
  }
}

export function createApp(getDeps: (env: unknown) => Deps) {
  const indexes = new Map<string, Tiles>(); // archive locations by country@version, per isolate
  const recent = new Map<string, { user: string; until: number }>(); // sessions seen just now, for bus times only
  const mayAsk = limiter(80);
  const app = new Hono<Env>().basePath('/api/v1');

  // Who is asking, from the session cookie or the phone's token
  async function session(c: Context<Env>) {
    const auth = c.req.header('authorization');
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : getCookie(c, SESSION_COOKIE);
    if (!token || token.length > 100) throw new ApiError(401, 'signed_out', 'Please sign in.');
    const tokenHash = hex(await sha256(token));
    const [r] = await c.get('deps').db.run<{ uid: string | null }>(null, `select app.session_user(decode($1, 'hex')) as uid`, [tokenHash]);
    if (!r?.uid) throw new ApiError(401, 'signed_out', 'Please sign in.');
    c.set('userId', r.uid);
    c.set('tokenHash', tokenHash);
  }

  // The family's live places, over a WebSocket. Stands before the middleware below, which would rebuild the
  // answer and lose the socket.
  app.get('/spaces/:id/live', async (c) => {
    c.set('deps', getDeps(c.env));
    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') throw new ApiError(400, 'invalid', 'This address needs a WebSocket.');
    // Browsers let any site open a socket with our cookie, so the page must be ours
    if (!c.req.header('authorization') && c.req.header('origin') !== new URL(c.req.url).origin) throw new ApiError(403, 'csrf', 'Wrong origin.');
    await session(c);
    const id = spaceId(c);
    await syncRoom(c, id); // checks membership, and brings the room up to date
    return rooms(c).connect(id, c.get('userId'), c.get('tokenHash'), c.req.raw);
  });

  // ---------- a trip shared by a link (trips.ts) ----------
  // The link is `/trip/#token`: a random id and our mark on it, so made-up links are turned away here and wake nothing.
  // The key is the same with another mark; only the phone that shares has it. The database is asked at the start and never after.
  const marked = async (c: Context<Env>, what: 'look' | 'tell', id: string) => id + base64url((await hmac(c.get('deps').pepper, `trip ${what}:${id}`)).subarray(0, 16));
  const tripOf = async (c: Context<Env>, what: 'look' | 'tell', given = '') => {
    const id = /^[\w-]{44}$/.test(given) ? given.slice(0, 22) : '';
    if (!id || hex(await sha256(given)) !== hex(await sha256(await marked(c, what, id)))) // hashed, so that the time it takes tells nothing
      throw new ApiError(404, 'trip_over', 'This trip has ended.');
    return hex(await sha256(id));
  };
  const trips = (c: Context<Env>) => {
    const t = c.get('deps').trips;
    if (!t) throw new ApiError(503, 'live_off', 'The live map is not set up on this server yet.');
    return t;
  };
  const looked = limiter(30), tiled = limiter(600);
  const visitor = (c: Context) => c.req.header('cf-connecting-ip') ?? '';
  const slow = () => new ApiError(429, 'rate_limited', DB_ERRORS.rate_limited![1]);
  // Stands before the middleware below for the same reason as the families' line. The token is in a header, as addresses end up in logs
  app.get('/trip/live', async (c) => {
    c.set('deps', getDeps(c.env));
    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') throw new ApiError(400, 'invalid', 'This address needs a WebSocket.');
    if (!looked(visitor(c))) throw slow();
    const hash = await tripOf(c, 'look', /^zia, ?([\w-]+)$/.exec(c.req.header('sec-websocket-protocol') ?? '')?.[1]);
    return trips(c).watch(hash, c.req.raw);
  });

  app.use(secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: { code: 'too_large', message: 'Request too large.' } }, 413) });
  const [small, forPhoto, forPicture, forFull] = [limit(16 * 1024), limit(56 * 1024), limit(900 * 1024), limit(s.MOMENT.fullBytes)];
  app.use((c, next) => (c.req.path === '/api/v1/me/photo' ? forPhoto : /^\/api\/v1\/spaces\/[^/]+\/pictures\/[^/]+$/.test(c.req.path) ? (c.req.query('size') === 'full' || c.req.query('ask') ? forFull : forPicture) : /^\/api\/v1\/spaces\/[^/]+\/reports$/.test(c.req.path) ? forPicture : small)(c, next));
  app.use(async (c, next) => {
    c.set('deps', getDeps(c.env));
    c.header('cache-control', 'no-store');
    // CSRF: browsers cannot send a custom header cross-site without a CORS preflight, and we allow none
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('x-zia-csrf') !== '1') {
      throw new ApiError(403, 'csrf', 'Missing x-zia-csrf header.');
    }
    await next();
  });

  // For the app's notice of a change. Public too, so it costs no look at the session
  app.get('/texts', async (c) => c.json({ news: (await c.get('deps').textNews?.()) ?? [] }));
  // The published privacy policy or terms, for the website. Public, and nobody has to be signed in
  app.get('/texts/:name', async (c) => {
    const name = c.req.param('name'), { texts } = c.get('deps');
    if (!isText(name)) throw new ApiError(404, 'not_found', 'There is no such text.');
    if (!texts) throw new ApiError(503, 'texts_off', 'Not set up on this server yet.');
    return c.json({ versions: await texts(name) });
  });

  // ---------- sign-in ----------
  const ipHash = async (c: Context<Env>) => {
    const ip = c.req.header('cf-connecting-ip');
    return ip ? hex(await hmac(c.get('deps').pepper, `ip:${ip}`)) : null;
  };
  // The code for an address, and its way there. Google's reviewers have one that stays the same (keys.ts), and get no email.
  const codeFor = async (c: Context<Env>, email: string) => (goesNowhere(email) && (await c.get('deps').reviewer?.(email))) || newEmailCode();
  const send = async (c: Context<Env>, ...[to, code, why]: Parameters<Mailer>) => { if (!goesNowhere(to)) await c.get('deps').mail(to, code, why); };
  app.post('/auth/start', async (c) => {
    const { db, pepper } = c.get('deps');
    const { email } = await body(c, s.startSignIn);
    const code = await codeFor(c, email);
    const [r] = await db.run<{ status: string }>(null, `select app.auth_issue_code($1, decode($2, 'hex'), decode($3, 'hex')) as status`, [
      email,
      hex(await hmac(pepper, `email:${email}:${code}`)),
      await ipHash(c),
    ]);
    if (r?.status === 'rate_limited') throw new ApiError(429, 'rate_limited', DB_ERRORS.rate_limited![1]);
    await send(c, email, code, 'sign_in');
    // same answer whether or not the email has an account
    return c.json({ ok: true });
  });

  // the phone keeps its token itself, a browser gets a cookie that no script can read
  const hand = (c: Context<Env>, token: string) => {
    if (isNative(c)) return c.json({ token });
    setCookie(c, SESSION_COOKIE, token, { path: '/', secure: true, httpOnly: true, sameSite: 'Strict', maxAge: MAX_AGE });
    return c.json({ ok: true });
  };
  app.post('/auth/verify', async (c) => {
    const { db, pepper } = c.get('deps');
    const { email, code, device } = await body(c, s.verifySignIn);
    const token = newToken();
    const [r] = await db.run<{ status: string; user_id: string | null }>(
      null,
      `select status, user_id from app.auth_verify_code($1, decode($2, 'hex'), decode($3, 'hex'), $4)`,
      [email, hex(await hmac(pepper, `email:${email}:${code}`)), hex(await sha256(token)), device ?? null],
    );
    checkCode(r?.status);
    return hand(c, token);
  });

  // With a fingerprint, a face or the screen lock (passkeys.ts, 0023_passkeys.sql)
  const bytes = (hexText: string) => Uint8Array.from(hexText.match(/../g) ?? [], (x) => parseInt(x, 16));
  // The Android app may only use passkeys once we know who signs it
  const signers = async (c: Context<Env>) => {
    const all = (await c.get('deps').signers?.()) ?? [];
    if (isNative(c) && !all.length) throw new ApiError(503, 'passkeys_off', 'Not set up on this server yet.');
    return all;
  };
  app.post('/auth/passkey/start', async (c) => {
    await signers(c);
    return c.json(await toSignIn(c.req.url, c.get('deps').pepper));
  });
  app.post('/auth/passkey', async (c) => {
    const { db, pepper } = c.get('deps');
    const { answer, device } = await body(c, s.passkeySignIn);
    const wrong = () => new ApiError(400, 'unknown_passkey', 'That didn’t work. Sign in with your email.');
    const id = hex(unb64(answer.id));
    const [k] = await db.run<{ user: string; key: string; counter: number }>(null, `select user_id as "user", encode(public_key, 'hex') as key, counter::float8 as counter from app.passkey(decode($1, 'hex'))`, [id]);
    const good = k && (await signedBy(c.req.url, await signers(c), pepper, { ...answer, rawId: answer.id }, { ...k, key: bytes(k.key) }));
    if (!good) throw wrong();
    const token = newToken();
    const [r] = await db.run<{ status: string }>(null, `select app.auth_passkey(decode($1, 'hex'), $2, decode($3, 'hex'), decode($4, 'hex'), $5) as status`, [id, good.counter, good.ask, hex(await sha256(token)), device ?? null]);
    if (r?.status === 'closed') checkCode('closed');
    if (r?.status !== 'ok') throw wrong();
    return hand(c, token);
  });

  // ---------- buses (see bus.ts) ----------
  // A phone asks every 20 seconds, which would keep the database awake. The answers are public and the same for
  // everyone, so a session that was good a moment ago is good enough here. Nothing else may use this.
  app.use('/bus/*', async (c, next) => {
    const auth = c.req.header('authorization') ?? getCookie(c, SESSION_COOKIE) ?? '';
    const id = hex(await sha256(auth));
    const known = recent.get(id);
    if (known && known.until > Date.now()) c.set('userId', known.user);
    else {
      await session(c);
      if (recent.size >= 1_000) recent.clear();
      recent.set(id, { user: c.get('userId'), until: Date.now() + 5 * 60_000 });
    }
    if (!mayAsk(c.get('userId'))) throw new ApiError(429, 'rate_limited', DB_ERRORS.rate_limited![1]);
    await next();
  });
  // An admin can turn places off (apps/admin): then nothing of them is handed out, whatever the phone thinks
  const off = async (c: Context<Env>, area?: string) => s.busOff((await c.get('deps').switches?.()) ?? {}, c.req.param('country') ?? '', area);
  const refuseIfOff = async (c: Context<Env>, area?: string) => {
    const o = await off(c, area);
    if (o) throw new ApiError(503, 'bus_paused', `No bus times in ${o.place} right now. ${s.BUS_OFF_WHY[o.why]}`);
  };
  app.get('/bus/:country/off', async (c) => c.json({ off: await off(c) }));
  const bus = async <T>(c: Context<Env>, ask: (b: BusSource) => Promise<T>) => {
    const cc = c.req.param('country') ?? '';
    if (!Object.hasOwn(s.BUS_STOP_IDS, cc)) throw new ApiError(404, 'no_buses', 'No bus times for this country yet.');
    const b = c.get('deps').bus?.[cc];
    if (!b) throw new ApiError(503, 'bus_off', 'Bus times are not set up on this server yet.');
    await refuseIfOff(c);
    try { return await ask(b); } catch (e) {
      if (e instanceof ApiError) throw e;
      if (e instanceof KeyMissing) throw new ApiError(503, 'bus_off', 'Bus times are not set up on this server yet.');
      console.error('bus:', (e as Error).message);
      throw new ApiError(503, 'bus_down', 'The bus service is not answering. Try again in a moment.');
    }
  };
  app.get('/bus/:country/:what{stops|routes}/:page', async (c) => {
    const { page, what } = c.req.param();
    if (!/^\d{1,2}$/.test(page)) throw new ApiError(404, 'not_found', 'No such page.');
    if (!s.BUS_COUNTRIES.includes(c.req.param('country'))) throw new ApiError(404, 'no_buses', 'The stops of this country come in a file.');
    return c.json(await bus<unknown[]>(c, async (b) => (await b[what as 'stops' | 'routes']?.(Number(page))) ?? []));
  });
  app.get('/bus/:country/trains', async (c) => c.json({ alert: await bus(c, async (b) => (await b.trains?.()) ?? null) }));
  app.get('/bus/:country/times/:stops', async (c) => {
    const { stops, country } = c.req.param();
    const codes = [...new Set(stops.split(','))];
    return c.json(await bus(c, async (b): Promise<s.BusTimes> => {
      if (!s.BUS_STOP_IDS[country]!.test(stops)) throw new ApiError(400, 'invalid', 'Ask for up to 3 bus stops.');
      const got = await Promise.allSettled(codes.map(async (k) => [k, await b.lines(k)] as const));
      const good = got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : []));
      const bad = got.find((g) => g.status === 'rejected');
      if (bad && !good.length) throw bad.reason;
      if (bad) console.error('bus:', (bad.reason as Error).message);
      return Object.fromEntries(good); // one company may be down while another answers: the phone sees which stop is missing
    }));
  });

  // Timetables for countries without a service that tells the times (see plans.ts)
  const plan = async <T>(c: Context<Env>, ask: (p: Plans, cc: string) => Promise<T | null>, known: readonly string[] | null = [...s.BUS_PLANNED, ...s.BUS_ROADS]) => {
    const cc = c.req.param('country') ?? '';
    const p = c.get('deps').plans;
    if (known && !known.includes(cc)) throw new ApiError(404, 'no_buses', 'No bus times for this country yet.');
    const got = p && (await ask(p, cc).catch((e) => { console.error('timetables:', (e as Error).message); return null; }));
    if (!got) throw new ApiError(503, 'bus_down', 'The timetables can’t be reached. Try again in a moment.');
    return got;
  };
  app.get('/bus/:country/plan', async (c) => {
    const [index, switches] = [await plan(c, (p, cc) => p.index(cc)), (await c.get('deps').switches?.()) ?? {}];
    const areas = (index.areas as { name: string }[]).map((a) => { const o = s.busOff(switches, c.req.param('country'), a.name); return o ? { ...a, off: o } : a; });
    return c.json({ ...index, areas });
  });
  app.get('/bus/:country/plan/:version/:file', async (c) => {
    const { version, file } = c.req.param();
    if (!VERSION.test(version) || !PLAN_FILE.test(file)) throw new ApiError(404, 'not_found', 'No such timetable.');
    await refuseIfOff(c, file.replace(/\.json$/, ''));
    const f = await plan(c, (p, cc) => p.file(cc, version, file));
    return c.body(f.body!, 200, { 'content-type': 'application/json', 'cache-control': 'private, max-age=604800, immutable' });
  });

  // The train lines of a country: the whole of them, so nobody learns where someone goes
  app.get('/trains/:country', async (c) => c.json({ version: (await plan(c, (p, cc) => p.index(cc, 'trains'), Object.keys(s.TRAINS))).version }));
  app.get('/trains/:country/:version', async (c) => {
    const { version } = c.req.param();
    if (!VERSION.test(version)) throw new ApiError(404, 'not_found', 'No such file.');
    const f = await plan(c, (p, cc) => p.file(cc, version, 'trains.json', 'trains'), Object.keys(s.TRAINS));
    return c.body(f.body!, 200, { 'content-type': 'application/json', 'cache-control': 'private, max-age=604800, immutable' });
  });

  // The metro and tram lines of a country, for its map: which countries have some, and all of them there at once
  app.get('/rails', async (c) => {
    const { version, areas } = await plan(c, (p) => p.index('', 'rails'), null);
    const code = (a: { name: string }) => a.name.toUpperCase(), all = areas as { name: string; times?: boolean; halls?: boolean }[];
    return c.json({ version, countries: all.map(code), timed: all.filter((a) => a.times).map(code), halls: all.filter((a) => a.halls).map(code) } satisfies s.Rails);
  });
  app.get('/rails/:version/:country', async (c) => { // FR: its lines; FR-times: when trains come by timetable; HK-halls: the plans of its stations
    const { version, country: cc } = c.req.param();
    if (!VERSION.test(version) || !/^[A-Z]{2}(-times|-halls)?$/.test(cc)) throw new ApiError(404, 'not_found', 'No such file.');
    const f = await plan(c, (p) => p.file('', version, `${cc.toLowerCase()}.json`, 'rails'), null);
    return c.body(f.body!, 200, { 'content-type': 'application/json', 'cache-control': 'private, max-age=604800, immutable' });
  });

  // Where the buses are, as the service publishes it: the phone unpacks it
  app.get('/bus/:country/live/:feed', async (c) => {
    await refuseIfOff(c, c.req.param('feed'));
    const f = await c.get('deps').feed?.(c.req.param('country'), c.req.param('feed'));
    if (!f) throw new ApiError(503, 'bus_down', 'The bus service is not answering. Try again in a moment.');
    return c.body(f.bytes, 200, { 'content-type': 'application/x-protobuf', 'x-content-type-options': 'nosniff' });
  });

  // ---------- a place or a bus ride from a phone where Zia is closed ----------
  // It comes with a sharing pass instead of the session: the pass can only say where its owner is and on which bus, to one family.
  // The database is never asked, or every phone in every pocket would keep it awake. The family's room knows the
  // pass and the rules (room.ts). `mac` lets us turn away made-up passes here, before they wake a room.
  const macOf = async (c: Context<Env>, space: string, secret: string) => hex(await hmac(c.get('deps').pepper, `pass:${space}:${secret}`));
  const noPass = () => new ApiError(401, 'pass_ended', 'Open Zia to go on sharing.');
  app.post('/here', async (c) => {
    const [, space, secret, mac] = /^Bearer ([0-9a-f-]{36})\.([\w-]{43})\.([0-9a-f]{64})$/.exec(c.req.header('authorization') ?? '') ?? [];
    if (!space || !secret || mac !== (await macOf(c, space, secret))) throw noPass();
    const told = await rooms(c).report(space, hex(await sha256(secret)), await body(c, s.said));
    if (!told) throw noPass();
    return c.json(told);
  });

  // What a page with a link asks for. It has no session, sees one trip, and can change nothing
  const linked = (c: Context<Env>) => tripOf(c, 'look', /^Trip ([\w-]+)$/.exec(c.req.header('authorization') ?? '')?.[1]);
  app.get('/trip', async (c) => {
    if (!looked(visitor(c))) throw slow();
    const trip = await trips(c).look(await linked(c));
    if (!trip) throw new ApiError(404, 'trip_over', 'This trip has ended.');
    return c.json({ trip } satisfies s.TripMessage);
  });
  // The map around the trip: the overview and the city, tile by tile. The streets' detail stays in the app
  const versions = new Map<string, { version: string; until: number }>();
  const asOwner = async (c: Context<Env>, hash: string) => {
    const owner = await trips(c).owner(hash);
    if (!owner) throw new ApiError(404, 'trip_over', 'This trip has ended.');
    c.set('userId', owner); // for the list of kept map files only
  };
  const versionNow = async (c: Context<Env>, hash: string, cc: string) => {
    const known = versions.get(cc);
    if (known && known.until > Date.now()) return known.version;
    await asOwner(c, hash);
    const version = await newestMap(c, cc);
    versions.set(cc, { version, until: Date.now() + 10 * 60_000 });
    return version;
  };
  app.get('/trip/map/:country', async (c) => {
    if (!tiled(visitor(c))) throw slow();
    const hash = await linked(c), cc = country(c), version = await versionNow(c, hash, cc);
    const m = await manifest(c, cc, version);
    if (!m?.tile.area) throw new ApiError(404, 'no_map', 'No map for this country yet.');
    return c.json({ country: cc, version, origin: m.origin, tile: m.tile } satisfies s.TripMap);
  });
  const archives = new Map<string, Map<string, Range>>(); // what is in the archives read lately
  app.get('/trip/map/:country/:version/:lod{island|area}/:i/:j', async (c) => {
    if (!tiled(visitor(c))) throw slow();
    const hash = await linked(c), cc = country(c), { version, lod, i, j } = c.req.param(), store = maps(c).store;
    if (![i, j].every((n) => /^-?\d{1,5}$/.test(n)) || version !== (await versionNow(c, hash, cc))) throw new ApiError(404, 'old_version', 'This map has been updated.');
    const m = await manifest(c, cc, version);
    const file = m && archiveOf(m, cc, lod, Number(i), Number(j));
    c.header('cache-control', 'private, max-age=604800, immutable');
    if (!file) return c.body(null, 204); // open sea
    const k = key(cc, version, file), tile = `${lod}_${i}_${j}.glb`;
    const read = async () => {
      const held = archives.get(k) ?? (await openArchive(store, k));
      if (!held) return undefined; // not here yet
      if (archives.size >= 200) archives.clear();
      archives.set(k, held);
      const at = held.get(tile);
      return at ? await readEntry(store, k, at) ?? undefined : null;
    };
    let got = await read();
    if (got === undefined) { // copied from the release first, as for a phone
      archives.delete(k);
      await asOwner(c, hash);
      await fetchMap(c, cc, version, file);
      got = await read();
    }
    if (!got) return c.body(null, 204);
    return c.body(got as Uint8Array<ArrayBuffer>, 200, { 'content-type': 'model/gltf-binary' });
  });
  // The phone of who shares it, with its key: where they are, and the end
  const mine = (c: Context<Env>) => tripOf(c, 'tell', /^Bearer ([\w-]+)$/.exec(c.req.header('authorization') ?? '')?.[1]);
  app.post('/trips/at', async (c) => {
    const told = await trips(c).say(await mine(c), await body(c, s.tripSaid));
    if (!told) throw new ApiError(404, 'trip_over', 'This trip has ended.');
    return c.json(told satisfies s.TripTold);
  });
  app.post('/trips/end', async (c) => { await trips(c).end(await mine(c)); return c.json({ ok: true }); });

  // ---------- Superior Niko, with its own token (0011_superior_niko.sql, niko.ts) ----------
  const codeHash = async (c: Context<Env>, code: string) => hex(await hmac(c.get('deps').pepper, `niko:${code}`));
  app.post('/niko/exchange', async (c) => {
    const { code } = await body(c, s.nikoCode);
    const token = newToken();
    const [r] = await c.get('deps').db.run<{ r: boolean }>(null, `select app.niko_exchange(decode($1, 'hex'), decode($2, 'hex')) as r`, [await codeHash(c, code), hex(await sha256(token))]);
    if (!r!.r) throw new ApiError(400, 'wrong_code', 'That code is not right, or it has run out.');
    return c.json({ token }, 201); // shown once; only its hash is kept
  });
  const niko = new Hono<Env>();
  niko.use('*', async (c, next) => {
    const [, token] = /^Bearer ([\w-]{43})$/.exec(c.req.header('authorization') ?? '') ?? [];
    const [r] = token ? await c.get('deps').db.run<{ uid: string | null }>(null, `select app.niko_user(decode($1, 'hex')) as uid`, [hex(await sha256(token))]) : [];
    if (!r?.uid) throw new ApiError(401, 'ended', 'This link has ended.');
    c.set('userId', r.uid);
    await next();
  });
  // Asking counts as looking: everyone named in the answer can see it, as when their place is opened on the map.
  niko.post('/where', async (c) => {
    const { who } = await body(c, s.nikoWho);
    const people = await run<{ space: string; family: string; home: s.LonLat | null; id: string; name: string | null; me: boolean }>(c,
      `select s.id as space, s.name as family, case when s.home_lon is not null then json_build_object('lon', s.home_lon, 'lat', s.home_lat) end as home,
              u.id, u.display_name as name, u.id = app.uid() as me
         from app.space_members mine join app.spaces s on s.id = mine.space_id join app.space_members m on m.space_id = s.id join app.users u on u.id = m.user_id
        where mine.user_id = app.uid() order by mine.joined_at, m.joined_at`);
    const asked = who === null ? people.filter((p) => !p.me) : named(people, who);
    const families: s.NikoFamily[] = [];
    for (const space of new Set(asked.map((p) => p.space))) {
      const here = asked.filter((p) => p.space === space);
      await syncRoom(c, space);
      const live = await rooms(c).live(space);
      for (const p of here) if (!p.me) await run(c, 'select app.note_look($1, $2)', [space, p.id]);
      families.push({ name: here[0]!.family, people: here.map((p) => inWords(p, live.find((l) => l.id === p.id), p.home)) });
    }
    return c.json({ families });
  });
  // Only ever the person's own location, in every family they share it with.
  niko.post('/pause', async (c) => {
    const { hours } = await body(c, s.nikoPause);
    const mine = await run<{ id: string; name: string }>(c, `select s.id, s.name from app.space_members m join app.spaces s on s.id = m.space_id where m.user_id = app.uid() and m.sharing_at is not null order by m.joined_at`);
    for (const { id } of mine) {
      await run(c, 'select app.pause_sharing($1, app.uid(), $2)', [id, hours]);
      await syncRoom(c, id);
    }
    return c.json({ families: mine.map((m) => m.name) });
  });
  niko.delete('/', async (c) => { await run(c, 'select app.niko_end()'); return c.json({ ok: true }); });
  app.route('/niko', niko);

  // ---------- everything below needs a session ----------
  app.use('*', async (c, next) => {
    await session(c);
    await next();
    if (Date.now() - lookedAt < LOOK_AGAIN) return;
    lookedAt = Date.now(); // the database is awake now anyway
    const done = upkeep(c.get('deps')).catch((e) => console.error('upkeep:', (e as Error).message));
    try { c.executionCtx.waitUntil(done); } catch { await done; } // none outside Cloudflare
  });

  function run<T>(c: Context<Env>, text: string, params: unknown[] = []) { return c.get('deps').db.run<T>(c.get('userId'), text, params); }

  const starts = limiter(6);
  app.post('/trips', async (c) => {
    const { avatar, home, eta } = await body(c, s.tripStart), user = c.get('userId'), t = trips(c);
    if (!starts(user)) throw slow();
    const id = newTripId(), hash = hex(await sha256(id));
    const [r] = await run<{ name: string | null; gone: string[] }>(c, `select * from app.start_trip(decode($1, 'hex'))`, [hash]);
    const until = await t.start(hash, { user, name: r!.name ?? 'Someone', avatar, home, eta });
    await endTrips(c, r!.gone);
    return c.json({ token: await marked(c, 'look', id), key: await marked(c, 'tell', id), until } satisfies s.TripLink, 201);
  });
  // A link that does not answer ends by itself after some hours, so what was asked for is done all the same
  async function endTrips(c: Context<Env>, hashes: string[]) {
    const t = c.get('deps').trips;
    if (t) await Promise.all(hashes.map((h) => t.end(h).catch(() => t.end(h)).catch((e) => console.error('trip:', (e as Error).message))));
  }
  const myTrips = async (c: Context<Env>) => (c.get('deps').trips ? (await run<{ h: string }>(c, 'select app.my_trips() as h')).map((r) => r.h) : []);
  app.delete('/trips', async (c) => { await endTrips(c, await myTrips(c)); return c.json({ ok: true }); });

  // The sharing passes of a phone end with its sign-in. The phone forgets them too, so a room that is down keeps nobody
  // signed in. So does the address its alarms went to, which the rules no longer have.
  const endInRooms = async (c: Context<Env>, sessions: string[]) => {
    const r = c.get('deps').rooms;
    if (sessions.length) await endTrips(c, await myTrips(c)); // links to a trip too: we don't know which phone made them
    if (!r || !sessions.length) return;
    const end = async (id: string) => { for (const x of sessions) await r.end(id, x); await syncRoom(c, id); };
    await Promise.all((await run<{ id: string }>(c, 'select space_id as id from app.space_members where user_id = app.uid()')).map(({ id }) => end(id).catch(() => end(id)).catch((e) => console.error('room:', (e as Error).message))));
  };
  app.post('/auth/sign-out', async (c) => {
    await c.get('deps').db.run(null, `select app.auth_sign_out(decode($1, 'hex'))`, [c.get('tokenHash')]);
    await endInRooms(c, [c.get('tokenHash')]);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ ok: true });
  });

  const ME = 'select id, email, display_name as "displayName", avatar, number from app.users where id = app.uid()';
  app.get('/me', async (c) => c.json((await run<s.Me>(c, ME))[0]));

  app.patch('/me', async (c) => {
    const v = await body(c, s.updateMe);
    const [me] = await run<s.Me>(
      c,
      `update app.users set
         display_name = case when $1 then $2 else display_name end,
         avatar = case when $3 then $4 else avatar end,
         number = case when $5 then $6 else number end
       where id = app.uid()
       returning id, email, display_name as "displayName", avatar, number`,
      [v.displayName !== undefined, v.displayName ?? null, v.avatar !== undefined, v.avatar ?? null, v.number !== undefined, v.number ?? null],
    );
    return c.json(me);
  });

  // The phones that sign in with a fingerprint or a face
  const MY_KEYS = `select translate(encode(k.id, 'base64'), E'+/=\\n', '-_') as id, k.name, floor(extract(epoch from k.used_at) * 1000)::float8 as "usedAt",
    exists (select 1 from app.passkey_of(decode($1, 'hex')) p where p = k.id) as here from app.passkeys k order by k.created_at`;
  const myKeys = (c: Context<Env>) => run<s.Passkey>(c, MY_KEYS, [c.get('tokenHash')]);
  app.get('/me/passkeys', async (c) => c.json(await myKeys(c)));
  app.post('/me/passkeys/start', async (c) => {
    await signers(c);
    const [[me], have] = await Promise.all([run<s.Me>(c, ME), myKeys(c)]);
    return c.json(await toAdd(c.req.url, c.get('deps').pepper, { id: me!.id, email: me!.email, name: me!.displayName }, have.map((k) => k.id)));
  });
  app.post('/me/passkeys', async (c) => {
    const { answer, name } = await body(c, s.addPasskey);
    const made = await madeBy(c.req.url, await signers(c), c.get('deps').pepper, c.get('userId'), { ...answer, rawId: answer.id });
    if (!made) throw new ApiError(400, 'bad_passkey', 'That didn’t work. Please try again.');
    await run(c, `select app.add_passkey(decode($1, 'hex'), decode($2, 'hex'), $3, $4, decode($5, 'hex'), decode($6, 'hex'))`, [hex(unb64(made.id)), hex(made.publicKey), made.counter, name, made.ask, c.get('tokenHash')]);
    return c.json(await myKeys(c));
  });
  app.delete('/me/passkeys/:id', async (c) => {
    const id = s.passkeyId.safeParse(c.req.param('id'));
    if (!id.success) throw new ApiError(404, 'not_found', 'No such device.');
    await endInRooms(c, (await run<{ hash: string }>(c, `select encode(token_hash, 'hex') as hash from app.remove_passkey(decode($1, 'hex'), decode($2, 'hex'))`, [hex(unb64(id.data)), c.get('tokenHash')])).map((r) => r.hash));
    return c.json(await myKeys(c));
  });

  // Deleting your account (rules: 0007_delete_account.sql). First a code by email, for this only
  const deleteCode = async (c: Context<Env>, code: string) => hex(await hmac(c.get('deps').pepper, `delete:${c.get('userId')}:${code}`));
  app.post('/me/delete/code', async (c) => {
    const [me] = await run<{ email: string }>(c, 'select email from app.users where id = app.uid()');
    const code = await codeFor(c, me!.email);
    const [r] = await run<{ status: string; email: string }>(c, `select * from app.issue_delete_code(decode($1, 'hex'), decode($2, 'hex'))`, [await deleteCode(c, code), await ipHash(c)]);
    if (r?.status !== 'sent') throw new ApiError(429, 'rate_limited', DB_ERRORS.rate_limited![1]);
    await send(c, r.email, code, 'delete');
    return c.json({ ok: true });
  });

  app.post('/me/delete', async (c) => {
    const { code, families } = await body(c, s.deleteMe);
    const links = await myTrips(c);
    const [r] = await run<{ status: string; rooms: { space: string; rules: s.Rules }[] | null }>(
      c, `select * from app.delete_me(decode($1, 'hex'), $2::jsonb)`, [await deleteCode(c, code), JSON.stringify(families)]);
    checkCode(r?.status);
    await endTrips(c, links);
    // The live rooms still know the last place and the sharing passes. The account is gone by now, so a room that does
    // not answer is no reason to say that it failed; it forgets both by itself (24 hours, 14 days).
    const live = c.get('deps').rooms;
    if (live) await Promise.all(r!.rooms!.map(async ({ space, rules }) => {
      const tell = () => live.sync(space, rules);
      await tell().catch(tell).catch(tell).catch((e) => console.error('room:', (e as Error).message));
    }));
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ ok: true });
  });

  // Your own photo as your marker. It goes away again when you choose an animal or a hobby.
  app.put('/me/photo', async (c) => {
    const { jpeg } = await body(c, s.photo);
    let plain: Uint8Array | null = null;
    try { plain = plainJpeg(read(jpeg)); } catch { /* not base64 after all */ }
    if (!plain || plain.length > 40_000) throw new ApiError(400, 'bad_photo', 'This photo can’t be used. Try another one.');
    const [r] = await run<{ avatar: string }>(c, `select app.set_photo(decode($1, 'hex')) as avatar`, [hex(plain)]);
    return c.json({ avatar: r!.avatar });
  });

  // Row-level security decides whose photos these are: your own, and those of people you share a space with
  app.get('/photos/:name', async (c) => {
    const name = c.req.param('name');
    const [r] = /^[0-9a-f]{32}$/.test(name) ? await run<{ hex: string }>(c, `select encode(jpeg, 'hex') as hex from app.photos where name = $1 limit 1`, [name]) : [];
    if (!r) throw new ApiError(404, 'not_found', 'No such photo.');
    c.header('content-type', 'image/jpeg');
    c.header('cache-control', 'private, max-age=86400');
    return c.body(Uint8Array.from(r.hex.match(/../g)!, (x) => parseInt(x, 16)));
  });

  // ---------- spaces ----------
  app.get('/spaces', async (c) =>
    c.json(
      await run<s.Space>(
        c,
        `select s.id, s.name, m.role,
                case when s.home_lon is not null then json_build_object('lon', s.home_lon, 'lat', s.home_lat) end as home,
                floor(extract(epoch from s.ends_at) * 1000)::float8 as ends, s.place_name as place,
                (select count(*)::int from app.space_members x where x.space_id = s.id) as members,
                p.plus, s.full_photos as "full", floor(extract(epoch from p.keep) * 1000)::float8 as keep, o.user_id as offer
           from app.spaces s join app.space_members m on m.space_id = s.id and m.user_id = app.uid()
           cross join lateral app.space_plan(s.id) p left join app.handovers o on o.space_id = s.id
          order by m.joined_at`,
      ),
    ),
  );

  app.post('/spaces', async (c) => {
    const { name } = await body(c, s.createSpace);
    const make = () => run<{ id: string }>(c, 'select app.create_space($1) as id', [name]);
    const [r] = await make().catch(async (e: Error) => {
      if (e.message !== 'plan_required') throw e;
      await refreshPlus(c); // perhaps it was renewed a moment ago
      return make();
    });
    return c.json({ id: r!.id, name: name, role: 'owner', members: 1, home: null, ends: null, place: null, plus: (await run<{ p: boolean }>(c, 'select plus as p from app.space_plan($1)', [r!.id]))[0]!.p, full: true, keep: null, offer: null } satisfies s.Space, 201);
  });

  // ---------- events (0020_events.sql) ----------
  app.post('/events', async (c) => {
    const { name, ends, place } = await body(c, s.createEvent);
    const [r] = await run<{ id: string }>(c, 'select app.create_event($1, to_timestamp($2::float8 / 1000), $3, $4, $5) as id', [name, ends, place?.name ?? null, place?.lon ?? null, place?.lat ?? null]);
    return c.json({ id: r!.id, name, role: 'owner', members: 1, home: place && { lon: place.lon, lat: place.lat }, ends, place: place?.name ?? null, plus: (await run<{ p: boolean }>(c, 'select plus as p from app.space_plan($1)', [r!.id]))[0]!.p, full: true, keep: null, offer: null } satisfies s.Space, 201);
  });
  app.post('/spaces/:id/end', async (c) => {
    const id = spaceId(c), { ends } = await body(c, s.endEvent);
    const [r] = await run<{ r: s.Rules }>(c, 'select app.end_event($1, to_timestamp($2::float8 / 1000)) as r', [id, ends]);
    await syncRoom(c, id, r!.r);
    return c.json({ ends: r!.r.ends });
  });
  const codeOf = async (c: Context<Env>, fresh: boolean) => {
    const id = spaceId(c), { pepper } = c.get('deps');
    const [r] = await run<{ round: number; ends: string | Date }>(c, 'select * from app.event_round($1, $2)', [id, fresh]);
    const code = await eventCode(pepper, id, r!.round);
    await run(c, `select app.event_code($1, decode($2, 'hex'))`, [id, hex(await hmac(pepper, `invite:${code}`))]);
    return c.json({ code, ends: new Date(r!.ends).getTime() } satisfies s.EventCode);
  };
  app.get('/spaces/:id/code', (c) => codeOf(c, false));
  app.post('/spaces/:id/code', (c) => codeOf(c, true)); // the old one is worth nothing then

  const spaceId = (c: Context) => {
    const r = uuid.safeParse(c.req.param('id'));
    if (!r.success) throw new ApiError(404, 'not_found', 'No such space.');
    return r.data;
  };

  // The owner's switch for photos in full size
  app.patch('/spaces/:id', async (c) => {
    const id = spaceId(c), { full } = await body(c, s.spaceChoice);
    await run(c, 'select app.set_full_photos($1, $2)', [id, full]);
    await syncRoom(c, id);
    return c.json({ ok: true });
  });
  // The owner asks someone to take the space over, and that person says yes or no
  app.put('/spaces/:id/offer', async (c) => {
    const id = spaceId(c), { person } = await body(c, s.offerSpace);
    await run(c, 'select app.offer_space($1, $2)', [id, person]);
    if (person) { await syncRoom(c, id); await later(c, rooms(c).asked(id, c.get('userId'), person)); }
    return c.json({ ok: true });
  });
  app.post('/spaces/:id/offer', async (c) => {
    const id = spaceId(c), { yes } = await body(c, s.answerOffer);
    const answer = () => run(c, 'select app.answer_offer($1, $2)', [id, yes]);
    await answer().catch(async (e: Error) => { if (e.message !== 'plan_required') throw e; await refreshPlus(c); return answer(); });
    if (yes) await syncRoom(c, id);
    return c.json({ ok: true });
  });

  const pictureId = (c: Context) => {
    const r = uuid.safeParse(c.req.param('picture'));
    if (!r.success) throw new ApiError(404, 'not_found', 'This photo is not there any more.');
    return r.data;
  };

  app.get('/spaces/:id/members', async (c) => {
    const id = spaceId(c);
    const rows = await run<s.Member>(
      c,
      `select u.id, u.display_name as "displayName", u.avatar, m.role,
              m.sharing_at is not null as sharing, m.pause_locked as "pauseLocked", m.share_rides as "shareRides",
              case when s.ends_at is null then u.number end as number, -- for families; guests at an event never see it
              case when s.ends_at is null then app.alarm_of(m.user_id) end as alarm, m.alarms_off as "alarmsOff",
              case when m.paused_until > now() then floor(extract(epoch from m.paused_until) * 1000)::float8 end as "pausedUntil"
         from app.space_members m join app.users u on u.id = m.user_id join app.spaces s on s.id = m.space_id
        where m.space_id = $1 order by m.joined_at`,
      [id],
    );
    // row-level security returns nothing for a space you are not in
    if (rows.length === 0) throw new ApiError(404, 'not_found', 'No such space.');
    return c.json(rows);
  });

  app.post('/spaces/:id/invites', async (c) => {
    const id = spaceId(c);
    const { role, uses } = await body(c, s.createInvite);
    const code = newInviteCode();
    const [r] = await run<{ expires_at: string }>(c, `select app.create_invite($1, decode($2, 'hex'), $3, $4) as expires_at`, [
      id,
      hex(await hmac(c.get('deps').pepper, `invite:${code}`)),
      role,
      uses,
    ]);
    // the plain code is shown once and never stored
    return c.json({ code, expiresAt: r!.expires_at }, 201);
  });

  // ---------- Zia Plus (plus.ts, 0017_plus.sql) ----------
  const buys = limiter(10);
  const refreshPlus = async (c: Context<Env>) => {
    const { db, shop, secret } = c.get('deps'), userId = c.get('userId');
    const [p] = await run<PlusRow>(c, MY_PLUS);
    if (!p || p.state === 'ended' || !shop || !secret || p.age < 60_000) return p;
    try { await askAgain({ db, shop, secret, rooms: c.get('deps').rooms }, { userId, ...p }); } catch (e) { console.error('plus:', (e as Error).message); return p; } // what was known still counts
    return (await run<PlusRow>(c, MY_PLUS))[0];
  };
  const plusOf = async (c: Context<Env>): Promise<s.Plus> => {
    const [p, account, ready] = await Promise.all([refreshPlus(c), accountOf(c), c.get('deps').shop?.ready() ?? false]);
    return { state: p?.state ?? 'none', until: p?.until ?? null, renews: p?.renews ?? false, account, ready };
  };
  // Google passes this on with a purchase. It says nothing about the person, also not to Google
  const accountOf = async (c: Context<Env>) => hex(await hmac(c.get('deps').pepper, `play:${c.get('userId')}`));
  app.get('/me/plus', async (c) => c.json(await plusOf(c)));
  app.post('/me/plus', async (c) => {
    const { token } = await body(c, s.plusToken), { shop, secret, db } = c.get('deps');
    if (!buys(c.get('userId'))) throw new ApiError(429, 'rate_limited', 'Too many tries. Wait a while and try again.');
    if (!shop || !secret) throw new ApiError(503, 'shop_off', 'We cannot check purchases right now. Yours is safe, and Zia tries again by itself.');
    const b = await shop.look(token).catch((e: Error) => { console.error('plus:', e.message); throw new ApiError(503, 'shop_off', 'We cannot check purchases right now. Yours is safe, and Zia tries again by itself.'); });
    if (!b) throw new ApiError(404, 'not_found', 'Google Play does not know this purchase.');
    if (b.account !== (await accountOf(c))) throw new ApiError(409, 'not_yours', DB_ERRORS.not_yours![1]);
    await savePlus({ db, shop, secret, rooms: c.get('deps').rooms }, c.get('userId'), token, b);
    return c.json(await plusOf(c));
  });

  // Superior Niko, from the account page: make a code, see whether it is linked, end it
  app.get('/me/niko', async (c) => {
    const [r] = await run<{ at: number | null; may: boolean }>(c, 'select floor(extract(epoch from linked_at) * 1000)::float8 as at, may from app.niko_link()');
    return c.json({ linkedAt: r!.at, may: r!.may } satisfies s.NikoLink);
  });
  app.post('/me/niko', async (c) => {
    const code = newNikoCode();
    await run(c, `select app.niko_code(decode($1, 'hex'))`, [await codeHash(c, code)]);
    return c.json({ code }, 201); // shown once and never stored
  });
  app.delete('/me/niko', async (c) => { await run(c, 'select app.niko_end()'); return c.json({ ok: true }); });

  // What a code leads to, for the question before joining
  app.post('/invites/look', async (c) => {
    const { code } = await body(c, s.acceptInvite);
    const [r] = await run<{ name: string; ends: string | Date | null; role: s.Space['role']; inside: boolean }>(c, `select * from app.look_at_invite(decode($1, 'hex'))`, [hex(await hmac(c.get('deps').pepper, `invite:${code}`))]);
    if (!r) throw new ApiError(404, 'bad_invite', 'That invite code is wrong, used up or expired.');
    return c.json({ ...r, ends: r.ends ? new Date(r.ends).getTime() : null } satisfies s.InviteLook);
  });
  app.post('/invites/accept', async (c) => {
    const { code } = await body(c, s.acceptInvite);
    const [r] = await run<{ id: string | null }>(c, `select app.accept_invite(decode($1, 'hex')) as id`, [
      hex(await hmac(c.get('deps').pepper, `invite:${code}`)),
    ]);
    if (!r?.id) throw new ApiError(404, 'bad_invite', 'That invite code is wrong, used up or expired.');
    // so those looking at the map see the newcomer. Not worth failing for: the room catches up at the next visit
    if (c.get('deps').rooms) await syncRoom(c, r.id).catch((e) => console.error('room:', (e as Error).message));
    return c.json({ spaceId: r.id });
  });

  // ---------- who sees whom on the map (rules: 0004_live_location.sql, live places: room.ts) ----------
  const rooms = (c: Context<Env>) => {
    const r = c.get('deps').rooms;
    if (!r) throw new ApiError(503, 'live_off', 'The live map is not set up on this server yet.');
    return r;
  };
  async function syncRoom(c: Context<Env>, id: string, rules?: s.Rules) {
    const now = rules ?? (await run<{ r: s.Rules }>(c, 'select app.room_rules($1) as r', [id]))[0]!.r;
    // a pause must reach the room, so one more try before telling the person it did not work
    await rooms(c).sync(id, now).catch(() => rooms(c).sync(id, now));
  }
  const person = (c: Context) => {
    const r = uuid.safeParse(c.req.param('user'));
    if (!r.success) throw new ApiError(404, 'not_found', 'No such person.');
    return r.data;
  };

  app.post('/spaces/:id/sharing', async (c) => {
    const id = spaceId(c);
    await run(c, 'select app.start_sharing($1)', [id]);
    await syncRoom(c, id);
    return c.json({ ok: true });
  });

  // ---------- SOS (rules: sos.ts) ----------
  // The same message goes to every family of the caller, because a phone may not know them all yet. It is sent over the
  // live connections too (room.ts), so it may come twice. What matters is that one of them gets through.
  app.post('/sos', async (c) => {
    const act = await body(c, s.sosAct);
    const mine = await run<{ id: string; r: s.Rules }>(c, 'select space_id as id, app.room_rules(space_id) as r from app.space_members where user_id = app.uid() and space_id in (select id from app.spaces where ends_at is null)'); // families only: an event is full of others
    const live = rooms(c), user = c.get('userId');
    const got = await Promise.all(mine.map(async ({ id, r }) => {
      const tell = async () => { await live.sync(id, r); return live.sos(id, user, act); };
      return tell().catch(tell).catch((e) => { console.error('room:', (e as Error).message); return null; });
    }));
    const [sent, missed] = [got.filter((x) => x).length, got.filter((x) => x === null).length];
    if (!sent) {
      if (missed) throw new ApiError(503, 'sos_failed', 'This did not get through. Zia tries again; a phone call may be quicker.');
      if (!mine.length) throw new ApiError(409, 'no_family', 'You are not in a family yet, so nobody was told.');
      if (act.do === 'start') throw new ApiError(429, 'rate_limited', DB_ERRORS.rate_limited![1]); // practice only: a real one always counts
      throw new ApiError(404, 'sos_over', 'This SOS is over, or it is not yours to change.');
    }
    return c.json({ sent, missed });
  });

  app.get('/spaces/:id/sos', async (c) => {
    const id = spaceId(c);
    await syncRoom(c, id); // checks membership
    return c.json(await rooms(c).pastSos(id));
  });

  // The photo of a moment. It is here before the moment itself, which comes over the live line like everything else a
  // family writes. The family's room decides who sends and who opens one. Sending it twice counts once.
  const badPhoto = () => new ApiError(400, 'bad_photo', 'This photo can’t be used. Try another one.');
  const plain = (b: Uint8Array, side: number, most: number) => {
    const p = plainWithin(b, side, most);
    if (!p) throw badPhoto();
    return p;
  };
  const read = (text: string) => new Uint8Array(Buffer.from(text, 'base64')); // much faster than atob: one request has 10 ms on Cloudflare's free plan
  const NOT_KEPT = {
    full: () => new ApiError(409, 'full', 'There is no room for more photos. Delete some old ones first.'),
    slow: () => new ApiError(429, 'rate_limited', 'Too many tries. Wait a while and try again.'),
    no: () => new ApiError(403, 'forbidden', 'You cannot do that in this space.'),
    bad: badPhoto,
  };
  app.put('/spaces/:id/pictures/:picture', async (c) => {
    const id = spaceId(c), picture = pictureId(c), user = c.get('userId');
    const ask = c.req.query('ask');
    if (ask) { // of the chat: someone is waiting for it now. It is passed on and never kept
      const b = new Uint8Array(await c.req.arrayBuffer());
      if (b.length > s.MOMENT.fullBytes || !(await rooms(c).give(id, user, picture, ask, b))) throw new ApiError(409, 'too_late', 'Nobody waits for this photo any more.');
      return c.json({ ok: true }, 201);
    }
    if (c.req.query('size') === 'full') { // a larger one, after the others. The room knows how large, and does the work: it has 30 seconds, this Worker 10 ms
      await syncRoom(c, id); // checks membership
      const answer = c.req.raw.body ? await rooms(c).keepFull(id, user, picture, c.req.raw.body) : 'bad';
      if (answer !== 'ok') throw NOT_KEPT[answer]();
      return c.json({ ok: true }, 201);
    }
    const { small, big } = await body(c, s.momentPicture);
    const two = [plain(read(small), s.MOMENT.small, s.MOMENT.smallBytes), plain(read(big), s.MOMENT.big, s.MOMENT.bigBytes)] as const;
    await syncRoom(c, id); // checks membership
    const answer = await rooms(c).keepPicture(id, user, picture, ...two);
    if (answer !== 'ok') throw NOT_KEPT[answer]();
    return c.json({ ok: true }, 201);
  });
  app.get('/spaces/:id/pictures/:picture', async (c) => {
    const size = c.req.query('size');
    const part = s.partOf(size); // of a file in the chat
    const found = await rooms(c).picture(spaceId(c), c.get('userId'), pictureId(c), part !== null ? `p${part}` : size === 'small' || size === 'full' ? size : 'big'); // the room knows who is in it
    if (found === 'later') throw new ApiError(409, 'not_yet', 'This photo comes when a phone that has it is online.');
    if (!found) throw new ApiError(404, 'not_found', 'This photo is not there any more.');
    c.header('content-type', part !== null ? 'application/octet-stream' : 'image/jpeg');
    c.header('cache-control', 'private, no-store'); // the phone keeps its own copy, and forgets it when it is deleted
    return c.body(found as Uint8Array<ArrayBuffer>);
  });

  // Someone reports a message, a moment or a note. Nobody can put words into another's mouth: what was locked comes with a
  // proof that the room checks, anything else comes from the room
  app.post('/spaces/:id/reports', async (c) => {
    const id = spaceId(c);
    const { message, picture: sent, proof } = await body(c, s.reportMessage);
    await syncRoom(c, id); // checks membership
    const m = await rooms(c).message(id, c.get('userId'), message, proof);
    if (m === 'unproven') throw new ApiError(400, 'unproven', 'This message can’t be opened on this phone, so it can’t be reported.');
    if (!m) throw new ApiError(404, 'not_found', 'This message is not there any more.');
    if (m.print) { // a photo of the chat, which only phones have: the same one that was sent, or none
      m.picture = sent ? read(sent) : null;
      if (!m.picture || (await printOf(m.picture)) !== m.print) throw new ApiError(400, 'bad_photo', 'This photo is no longer on this phone, so it can’t be reported.');
    }
    await run(c, `select app.report_message($1, $2, $3, $4, $5, decode($6, 'hex'), $7)`, [id, message, m.by, m.text, m.at, m.picture && hex(m.picture), m.drawing]);
    return c.json({ ok: true }, 201);
  });

  // Where alarms for this phone go and how they sound, said again each time Zia opens
  app.put('/me/phone', async (c) => {
    const { address, alarm } = await body(c, s.phoneAddress);
    const mine = await run<{ space: string; rules: s.Rules }>(c, `select * from app.set_phone(decode($1, 'hex'), $2, $3)`, [c.get('tokenHash'), address, alarm]);
    await Promise.all(mine.map(({ space, rules }) => syncRoom(c, space, rules)));
    return c.json({ ok: true });
  });

  // A sharing pass for this phone. Only someone who shares with this family gets one.
  app.post('/spaces/:id/pass', async (c) => {
    const id = spaceId(c);
    await syncRoom(c, id);
    const secret = newToken();
    const until = Date.now() + s.PASS_MS;
    // only its hash is kept; the pass itself is shown once
    if (!(await rooms(c).grant(id, c.get('userId'), c.get('tokenHash'), hex(await sha256(secret)), until))) throw new ApiError(403, 'not_sharing', 'Turn on sharing first.');
    return c.json({ pass: `${id}.${secret}.${await macOf(c, id, secret)}`, until } satisfies s.Pass, 201);
  });

  app.post('/spaces/:id/members/:user/pause', async (c) => {
    const id = spaceId(c);
    const { hours } = await body(c, s.pause);
    await run(c, 'select app.pause_sharing($1, $2, $3)', [id, person(c), hours]);
    await syncRoom(c, id);
    if (hours && person(c) === c.get('userId')) await endTrips(c, await myTrips(c)); // a break is a break from everyone
    return c.json({ ok: true });
  });

  app.post('/spaces/:id/members/:user/lock', async (c) => {
    const id = spaceId(c);
    const { locked } = await body(c, s.lock);
    await run(c, 'select app.lock_pause($1, $2, $3)', [id, person(c), locked]);
    await syncRoom(c, id);
    return c.json({ ok: true });
  });

  // for a child's phone, which reads it with the members: nothing in the live room depends on it
  app.post('/spaces/:id/members/:user/rides', async (c) => {
    const { on } = await body(c, s.shareRides);
    await run(c, 'select app.share_rides($1, $2, $3)', [spaceId(c), person(c), on]);
    return c.json({ ok: true });
  });

  app.post('/spaces/:id/members/:user/alarms', async (c) => {
    const id = spaceId(c);
    const { on } = await body(c, s.childAlarms);
    await run(c, 'select app.child_alarms($1, $2, $3)', [id, person(c), on]);
    await syncRoom(c, id);
    return c.json({ ok: true });
  });

  app.post('/spaces/:id/members/:user/look', async (c) => {
    await run(c, 'select app.note_look($1, $2)', [spaceId(c), person(c)]);
    return c.json({ ok: true });
  });

  app.delete('/spaces/:id/members/:user', async (c) => {
    const id = spaceId(c);
    const [r] = await run<{ r: s.Rules }>(c, 'select app.remove_member($1, $2) as r', [id, person(c)]);
    await syncRoom(c, id, r!.r);
    return c.json({ ok: true });
  });

  app.get('/spaces/:id/looks', async (c) =>
    c.json(
      await run<s.Look>(
        c,
        `select viewer_id as "viewerId", floor(extract(epoch from max(at)) * 1000)::float8 as at from app.location_looks
          where space_id = $1 and person_id = app.uid() and at > now() - interval '30 days' group by viewer_id order by 2 desc`,
        [spaceId(c)],
      ),
    ),
  );

  app.put('/spaces/:id/home', async (c) => {
    const { lon, lat } = await body(c, s.lonLat);
    await run(c, 'select app.set_home($1, $2, $3)', [spaceId(c), lon, lat]);
    return c.json({ ok: true });
  });

  // ---------- 3D map packs (see maps.ts) ----------
  type PackRow = { version: string; checked_at: string };
  const maps = (c: Context<Env>) => {
    const m = c.get('deps').maps;
    if (!m) throw new ApiError(503, 'maps_off', 'Maps are not set up on this server yet.');
    return m;
  };
  const country = (c: Context) => {
    const v = c.req.param('country') ?? '';
    if (!COUNTRY.test(v)) throw new ApiError(404, 'no_map', 'No map for this country yet.');
    return v;
  };

  app.get('/maps/:country', async (c) => { const cc = country(c); return c.json({ country: cc, version: await newestMap(c, cc) }); });
  async function newestMap(c: Context<Env>, cc: string) {
    const m = maps(c);
    const [row] = await run<PackRow>(c, 'select * from app.map_pack_get($1)', [cc]);
    let version = row?.version;
    if (!row || Date.now() - new Date(row.checked_at).getTime() > RECHECK_MS) {
      const newest = await m.source.latestVersion(cc).catch((e) => {
        if (row) return null; // GitHub is down: keep serving what we have
        throw e;
      });
      if (newest) {
        const [r] = await run<{ old: string | null }>(c, 'select app.map_pack_set_version($1, $2) as old', [cc, newest]);
        if (r?.old) await later(c, m.store.deletePrefix(key(cc, r.old)));
        version = newest;
      }
    }
    if (!version) throw new ApiError(404, 'no_map', 'No map for this country yet.');
    return version;
  }

  app.get('/maps/:country/:version/:file', async (c) => {
    const m = maps(c);
    const cc = country(c);
    const { version, file } = c.req.param();
    if (!VERSION.test(version) || !FILE.test(file)) throw new ApiError(404, 'not_found', 'No such map file.');
    // only the current version, so nobody can pull old builds into the cache
    const [row] = await run<PackRow>(c, 'select * from app.map_pack_get($1)', [cc]);
    if (row?.version !== version) throw new ApiError(404, 'old_version', 'This map has been updated. Check for the newest version.');
    let f = await m.store.get(key(cc, version, file));
    if (f) await run(c, 'select app.map_file_touch($1, $2, $3)', [cc, version, file]);
    else {
      await fetchMap(c, cc, version, file);
      f = await m.store.get(key(cc, version, file));
      if (!f) throw new Error('map file vanished after copy');
    }
    c.header('cache-control', 'private, max-age=31536000, immutable');
    c.header('content-length', String(f.size));
    c.header('content-type', file.endsWith('.zip') ? 'application/zip' : file.endsWith('.json') ? 'application/json' : 'text/plain');
    return c.body(f.body);
  });
  // From the release into our own store
  async function fetchMap(c: Context<Env>, cc: string, version: string, file: string) {
    const m = maps(c);
    const at = file.endsWith('.zip') ? (await manifest(c, cc, version))?.find(file) : undefined;
    const src = !file.endsWith('.zip') ? await m.source.download(cc, version, file) : at ? await m.source.download(cc, version, at.pack, at) : null;
    if (!src) throw new ApiError(404, 'not_found', 'No such map file.');
    await m.store.put(key(cc, version, file), src);
    await run(c, 'select app.map_file_add($1, $2, $3, $4)', [cc, version, file, src.size]);
    await later(c, evict(c, cc, version, file));
  }

  // An archive is a byte range of a pack file; the manifest says where. The last few are kept per isolate.
  async function manifest(c: Context<Env>, cc: string, version: string) {
    const m = maps(c);
    const id = `${cc}@${version}`;
    let read = indexes.get(id);
    if (!read) {
      const src = (await m.store.get(key(cc, version, 'manifest.json'))) ?? (await m.source.download(cc, version, 'manifest.json'));
      if (!src) return null;
      read = readManifest(await new Response(src.body).text());
      if (indexes.size >= 4) indexes.delete(indexes.keys().next().value!);
      indexes.set(id, read);
    }
    return read;
  }

  // drop the least recently served files, any country, to keep R2 under the limit
  async function evict(c: Context<Env>, cc: string, version: string, file: string) {
    const m = maps(c);
    const gone = await run<{ country: string; version: string; file: string }>(c, 'select * from app.map_file_evict($1, $2, $3, $4)', [
      m.limitBytes, cc, version, file,
    ]);
    for (let i = 0; i < gone.length; i += 1000) await m.store.delete(gone.slice(i, i + 1000).map((g) => key(g.country, g.version, g.file)));
  }

  // ---------- roads for directions (see roads.ts) ----------
  const roads = async <T>(c: Context<Env>, ask: (r: Roads, area: string) => Promise<T | null>) => {
    const area = c.req.param('area') ?? '';
    const r = c.get('deps').roads;
    if (!ROAD_AREAS.includes(area)) throw new ApiError(404, 'no_roads', 'No directions for this country yet.');
    const got = r && (await ask(r, area).catch((e) => { console.error('roads:', (e as Error).message); return null; }));
    if (!got) throw new ApiError(503, 'roads_down', 'The roads can’t be reached. Try again in a moment.');
    return got;
  };
  app.get('/roads/:area', async (c) => c.json({ version: await roads(c, (r, area) => r.version(area)) }));
  app.get('/roads/:area/:version/:file', async (c) => {
    const { version, file } = c.req.param();
    if (!VERSION.test(version) || !ROAD_FILE.test(file)) throw new ApiError(404, 'not_found', 'No such file.');
    const f = await roads(c, (r, area) => r.file(area, version, file));
    return c.body(f.body!, 200, { 'content-type': f.headers.get('content-type')!, 'content-length': f.headers.get('content-length')!, 'cache-control': 'private, max-age=604800, immutable' });
  });

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));
  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message } }, err.status);
    const known = DB_ERRORS[(err as Error).message];
    if (known) return c.json({ error: { code: (err as Error).message, message: known[1] } }, known[0]);
    if ((err as { status?: number }).status === 413) return c.json({ error: { code: 'too_large', message: 'Request too large.' } }, 413);
    console.error(err);
    return c.json({ error: { code: 'server', message: 'Something went wrong on our side.' } }, 500);
  });

  return app;
}
