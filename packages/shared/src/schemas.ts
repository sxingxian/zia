import { z } from 'zod';

export const email = z.string().trim().toLowerCase().max(254).email();
export const emailCode = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');
// invite codes avoid look-alike characters (no 0/O, 1/I/L)
export const INVITE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const inviteCode = z
  .string()
  .trim()
  .toUpperCase()
  .transform((s) => s.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(new RegExp(`^[${INVITE_ALPHABET}]{10}$`), 'Invite codes are 10 letters and numbers'));
export const spaceName = z.string().trim().min(1).max(40);
export const role = z.enum(['guardian', 'adult', 'child']);

export const startSignIn = z.object({ email });
export const verifySignIn = z.object({ email, code: emailCode, device: z.string().trim().max(80).optional() });
// Passkeys: what the phone or browser answers, by the names of the WebAuthn standard. What is in it is checked on the server.
const b64url = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9_-]+$/);
export const passkeyId = b64url(1364);
const passkeyAnswer = { id: passkeyId, rawId: passkeyId.optional(), type: z.literal('public-key').default('public-key'), clientExtensionResults: z.object({}).default({}) };
export const passkeySignIn = z.object({
  answer: z.object({ ...passkeyAnswer, response: z.object({ clientDataJSON: b64url(4000), authenticatorData: b64url(4000), signature: b64url(2000), userHandle: b64url(200).nullish().transform((v) => v ?? undefined) }) }),
  device: z.string().trim().max(80).optional(),
});
export const addPasskey = z.object({ answer: z.object({ ...passkeyAnswer, response: z.object({ clientDataJSON: b64url(4000), attestationObject: b64url(10_000) }) }), name: z.string().trim().min(1).max(60) });
export type Passkey = { id: string; name: string; usedAt: number; here: boolean }; // here: this sign-in belongs to it
export const createSpace = z.object({ name: spaceName });
export const createInvite = z.object({ role, uses: z.number().int().min(1).max(20).default(1) });
export const acceptInvite = z.object({ code: inviteCode });

// for each family you own: who takes over, or null to delete it
export const deleteMe = z.object({ code: emailCode, families: z.record(z.uuid(), z.uuid().nullable()).default({}) });

export type Space = {
  id: string; name: string; role: 'owner' | 'guardian' | 'adult' | 'child'; members: number; home: LonLat | null; // home: of an event, where it is
  ends: number | null; place: string | null; // ms: an event, which is over then and deleted EVENT_KEEP_MS later. null: a family
  plus: boolean; full: boolean; // its owner has Zia Plus; the owner wants photos in full size (which counts only with Zia Plus)
  keep: number | null; // Zia Plus is over here: until then nothing old is deleted
  offer: string | null; // who was asked to take it over. Only the owner and that person know
};
export const spaceChoice = z.object({ full: z.boolean() });
export const offerSpace = z.object({ person: z.uuid().nullable() }); // null: nobody any more
export const answerOffer = z.object({ yes: z.boolean() });

// ---------- events (0020_events.sql): spaces that end by themselves ----------
export const EVENT_KEEP_MS = 7 * 24 * 3_600_000; // how long everything can still be read
export const EVENT_LONGEST = 8 * 24 * 3_600_000;
export const EVENT_PEOPLE = 50;
export const createEvent = z.object({ name: spaceName, ends: z.number().int().positive(), place: z.object({ name: z.string().trim().min(1).max(80), lon: z.number().min(-180).max(180), lat: z.number().min(-85).max(85) }).nullable().default(null) });
export const endEvent = z.object({ ends: z.number().int().positive().nullable() }); // null: now
export type EventCode = { code: string; ends: number };
export type InviteLook = { name: string; ends: number | null; role: Space['role']; inside: boolean }; // what a code leads to
export type Me = { id: string; email: string; displayName: string | null; avatar: string | null; number: string | null };
export type ApiError = { error: { code: string; message: string } };

export const AVATAR_PATTERN = /^(pal|hobby):[a-z0-9-]{1,32}$/;
// To call someone, from any country. Spaces, dots, dashes and brackets are only for reading.
export const phoneNumber = z.string().max(40).transform((v) => v.replace(/[\s().-]/g, '').replace(/^00/, '+')).pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, 'Start with + and the code of your country.'));
export const updateMe = z
  .object({
    displayName: z.string().trim().min(1).max(60).optional(),
    avatar: z.string().regex(AVATAR_PATTERN).nullable().optional(),
    number: phoneNumber.nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

// your own photo: 256 x 256 JPEG, base64. 54,000 characters are 40 kB
export const photo = z.object({ jpeg: z.string().max(54_000).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'This is not a photo.') });
export const PHOTO_PATTERN = /^photo:[0-9a-f]{32}$/; // what `avatar` is then

export type Member = {
  id: string; displayName: string | null; avatar: string | null; role: Space['role'];
  sharing: boolean; pausedUntil: number | null; pauseLocked: boolean; // ms
  shareRides: boolean; // a guardian has this child's bus rides shared without asking
  number: string | null; // to call
  alarm: AlarmSound | null; // how an SOS sounds on the best of their phones; null: none has said so yet
  alarmsOff: boolean; // a guardian lets no SOS ring for this child
};

// ---------- live location (apps/api/src/room.ts) ----------
export type LonLat = { lon: number; lat: number };
export const lonLat = z.object({ lon: z.number().min(-180).max(180), lat: z.number().min(-85).max(85) });
export const pause = z.object({ hours: z.number().int().min(0).max(8) }); // 0 ends it
export const lock = z.object({ locked: z.boolean() });
export const shareRides = z.object({ on: z.boolean() });
export const childAlarms = z.object({ on: z.boolean() });
export type Look = { viewerId: string; at: number };

// What a phone sends about itself. Who it is and when it was are for the server to say.
export const fix = lonLat.extend({
  acc: z.number().min(0).max(100_000), // metres
  moving: z.boolean(),
  battery: z.number().int().min(0).max(100).nullable(),
});
export type Fix = z.infer<typeof fix>;
export type Place = Fix & { at: number };
export type Rule = { id: string; sharing: boolean; pausedUntil: number | null };
// `phones`: where alarms go. Only the server and the room know them; the room never passes them on
export type Rules = { rev: number; people: (Rule & { name: string | null; role: Space['role']; phones: string[]; quiet?: boolean })[]; plan?: Plan; ends?: number }; // ends: an event. quiet: no SOS rings for them
// What the owner's Zia Plus means in this space (0022). Until when it is paid, until when old things stay, and the owner's switch
type Plan = { plus: number | null; keep: number | null; full: boolean };
export type Live = Rule & { place: Place | null; ride?: Riding; sos?: Sos };
export type RoomMessage = { all: Live[] } | { one: Live };
export const PASS_MS = 14 * 24 * 3_600_000; // a sharing pass: lets a phone say where its owner is, and on which bus, while Zia is closed, and nothing else
export type Pass = { pass: string; until: number };
export type Told = { pausedUntil: number | null; sos?: true }; // sos: an SOS is on, so places count even during a pause; the answer to what was sent with a pass
export const STALE_MS = 24 * 3_600_000; // an older place is deleted
export const SEND_GAP_MS = 5_000; // the room ignores anything faster
export const CLOSED = { again: 4000, out: 4001 } as const; // connect again; you are no longer in this family

// ---------- SOS (apps/api/src/sos.ts) ----------
// The phone makes the id. The same SOS may arrive twice, by two ways and in every family of the sender: it counts once.
const sosId = z.uuid();
export const sosAct = z.discriminatedUnion('do', [
  z.object({ do: z.literal('start'), id: sosId, place: fix.nullable(), practice: z.boolean().default(false) }), // no place: it follows when the phone has one
  z.object({ do: z.enum(['seen', 'coming', 'end']), id: sosId }),
]);
export type SosAct = z.infer<typeof sosAct>;
export const sosSaid = z.object({ sos: sosAct }); // over the live connection
export type SosAnswer = { state: 'sent' | 'none' | 'seen' | 'coming'; at: number }; // none: no phone of theirs takes notifications
export type Sos = {
  id: string; practice: boolean; at: number;
  ended: number | null; by: string | null; // by: who ended it; null when it ran out
  answers: Record<string, SosAnswer>; // by person
};
export type PastSos = Sos & { person: string };
export const SOS_MS = 24 * 3_600_000; // ends by itself, and the family hears that nobody said "safe"
export const SOS_SHOWN_MS = 3_600_000; // an SOS that is over stays on the map this long
export const SOS_KEEP_MS = 30 * 24 * 3_600_000; // then nothing is left of it
// loud: rings, also on silent. sound: rings, but not on silent. off: stays quiet, and then there is no address
export type AlarmSound = 'loud' | 'sound' | 'off';
export const phoneAddress = z.object({
  address: z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$/).nullable(), alarm: z.enum(['loud', 'sound', 'off']),
}).refine((v) => (v.alarm === 'off') === (v.address === null));

// ---------- Superior Niko (apps/api/src/niko.ts): who is home, in words, never a place ----------
export const NIKO_CODE = 8; // letters and numbers, from INVITE_ALPHABET
export const nikoCode = z.object({ code: z.string().transform((v) => v.toUpperCase().replace(/[\s-]/g, '')).pipe(z.string().regex(new RegExp(`^[${INVITE_ALPHABET}]{${NIKO_CODE}}$`))) });
// ---------- Zia Plus: more than one space of one's own, bought in Google Play (apps/api/src/plus.ts) ----------
export const PLUS = {
  product: 'zia_plus', app: 'studio.midnightpoetry.zia',
  most: 10, // spaces of one person
  notice: 30 * 24 * 3_600_000, // after it ends, before anything old is deleted
} as const;
export const plusToken = z.object({ token: z.string().regex(/^[\w.~-]{20,1000}$/) }); // Google's name for a purchase
export type Plus = {
  state: 'none' | 'pending' | 'on' | 'unpaid' | 'ended';
  until: number | null;
  renews: boolean;
  account: string; // goes along with a purchase, so that it counts for this person only
  ready: boolean; // false: our server cannot check purchases yet, so the app offers none
};
export const hasPlus = (p: Pick<Plus, 'state' | 'until'>, now = Date.now()) => (p.state === 'on' || p.state === 'unpaid') && (p.until ?? 0) > now;

export const nikoWho = z.object({ who: z.string().max(60).nullable() }); // null: everyone
export const nikoPause = z.object({ hours: z.number().int().min(0).max(8) }); // 0 ends it
export type NikoLink = { linkedAt: number | null; may: boolean };
export type NikoPerson = { id: string; name: string; me: boolean } & (
  | { state: 'off' }
  | { state: 'paused'; until: number }
  | { state: 'home'; ago: number }
  | ({ ride?: { no: string; left: number; offAt: number | null } } & (
      | { state: 'unknown' }
      | { state: 'no_home'; ago: number; moving: boolean }
      | { state: 'out'; km: number; ago: number; moving: boolean })));
export type NikoFamily = { name: string; people: NikoPerson[] };

// ---------- buses (apps/api/src/bus.ts) ----------
export const BUS_COUNTRIES: readonly string[] = ['SG']; // a service tells the times
export const BUS_ROADS: readonly string[] = ['SG']; // the service gives only stops; the roads between them are in a file from OpenStreetMap
export const BUS_PLANNED: readonly string[] = ['MY', 'HK', 'GB', 'TW']; // stops and lines in files on the phone, mostly with a timetable (apps/mobile/src/bus/plans.ts)
// Where directions know the trains, from files of zia-maps (bus/trains.py there): what people there call them, and the box around their lines
export const TRAINS: Partial<Record<string, { name: string; box: readonly [west: number, south: number, east: number, north: number] }>> = {
  SG: { name: 'MRT', box: [103.6, 1.15, 104.1, 1.5] },
  HK: { name: 'MTR', box: [113.85, 22.15, 114.35, 22.6] },
  TW: { name: 'MRT', box: [121.1, 24.85, 121.75, 25.25] },
  MY: { name: 'Train', box: [101.3, 2.6, 101.95, 3.45] },
};
export const trainsAt = (cc: string | null | undefined, p: LonLat | null | undefined) => { const t = TRAINS[cc ?? '']; return t && p && p.lon > t.box[0] && p.lon < t.box[2] && p.lat > t.box[1] && p.lat < t.box[3] ? t.name : null; };
export type Rails = { version: string; countries: string[]; timed: string[]; halls?: string[] }; // where there are metro or tram lines to show (zia-maps, bus/rails.py); countries: two letters, the United States as one; timed: those with timetables
export const BUS_STOPS_AT_ONCE = 3;
// What a phone may ask the times of, by country: up to 3 stops. In Hong Kong also trains: T, a line of the MTR and a station; L, a stop of the Light Rail
const MTR_SIGN = '[0-9A-Z]{2,5}-[A-Za-z]{1,2}\\d{3}'; // one for each of its lines at a stop
const HK_STOP = `(K[0-9A-F]{16}|C\\d{6}|N\\d{1,4}|G\\d{8}|T[A-Z]{3}-[A-Z]{3}|L\\d{1,3}|M${MTR_SIGN}(\\.${MTR_SIGN}){0,15})`;
export const BUS_STOP_IDS: Partial<Record<string, RegExp>> = {
  SG: /^\d{5}(,\d{5}){0,2}$/,
  HK: new RegExp(`^${HK_STOP}(,${HK_STOP}){0,14}$`), // each stop has a number from each of up to 5 companies
  GB: /^[0-9A-Z]{6,14}(,[0-9A-Z]{6,14}){0,2}$/,
  TW: /^\d{1,12}(,\d{1,12}){0,2}$/,
};
export type BusStop = LonLat & { code: string; name: string; road: string };
// at: ms. live: worked out from where the bus is; otherwise it is only the timetable
export type BusTime = { at: number; live: boolean; load: 'seats' | 'standing' | 'full' | null; place: LonLat | null; deck?: 2 }; // deck: a double decker, where the service says so
export type BusLine = { no: string; to: string; says?: string; times: BusTime[] }; // says: the place on the front of the bus, which may lie before the last stop; to: code of the last stop; from our server for Hong Kong, London and Taipei: its name of the line
export type BusTimes = Record<string, BusLine[]>; // by stop
// stop codes in driving order; a page may begin or end inside one. road: an encoded polyline. every: usual minutes between two of
// them, in the morning peak, by day, in the evening peak and at night, 0 where nobody says; hours: the first and last at its
// first stop, minutes of the day, on weekdays, Saturdays and Sundays, null when it does not run
export type TrainAlert = { at: number | null; says: string; parts: { line: string; stations: string[] }[] }; // disrupted now; says: in the operator's words; line: its id in trains.json; stations: their codes
export type BusRoute = { no: string; dir: number; stops: string[]; road?: string; every?: number[]; hours?: ([number, number] | null)[] };

// The bus someone says they are on. Only codes and times: names come from the list of stops, so no text of one
// phone is shown on another. The room (room.ts) keeps it while it lasts, and there is never a list of rides.
const busCode = z.string().regex(/^\d{1,10}$/); // Singapore's own numbers, elsewhere a hash (plans.ts of the app)
const moment = z.number().int().min(0).max(1e14);
export const ride = z.object({
  cc: z.string().regex(/^[A-Z]{2}$/),
  no: z.string().regex(/^[A-Za-z0-9-]{1,10}$/),
  dir: z.number().int().min(1).max(99).nullable(), // null: the route is not known
  from: busCode, // got on
  off: busCode.nullable(), // gets off
  on: moment, // since when; also tells one ride from the next
  next: busCode.nullable(), nextAt: moment.nullable(),
  left: z.number().int().min(0).max(300), // stops from the next one to the last
  offAt: moment.nullable(),
  done: z.boolean(), // arrived
});
export type Ride = z.infer<typeof ride>;
export type Riding = Ride & { at: number }; // at: when the phone last said so
export const rideSaid = z.object({ ride: ride.nullable() }); // null: it is over
export const said = z.union([rideSaid, fix]); // what a phone may say about its owner, with a sharing pass too
export type Said = z.infer<typeof said>;
export const RIDE_MS = 3 * 3_600_000; // no ride lasts longer
export const RIDE_QUIET_MS = 30 * 60_000; // nothing heard for so long, and past its time: it is over
export const RIDE_DONE_MS = 10 * 60_000; // an arrival is kept this long, for phones that were closed
