// Trial builds (EXPO_PUBLIC_MAP_TRIAL=1) work before our own server exists: nobody signs in, the family is made up, and the
// maps come straight from the public releases of zia-maps. Every other build never runs this and only talks to our server.
import { HttpError } from './api';
import { trialPlus } from './plus/trialShop';
import { FILM, SHOTS } from './trialShots';
import { dayAt, hasPlus, timeAt, PASS_MS, type BusLine, type BusRoute, type BusStop, type BusTimes, type EventCode, type InviteLook, type Live, type LonLat, type Me, type Member, type Pass, type Passkey, type Place, type Note, type Plan, type Put, type Ride, type Riding, type RoomMessage, type Sos, type SosAct, type Space, type Thing, type ThingsMessage, type Told, isLocked, type Passed, type Video, type TripLink, type TripSaid, type TripTold } from '@zia/shared';
import * as Network from 'expo-network';
import { onRoad, road } from './bus/timetable';
import { newer } from './maps/pack';

export const TRIAL = process.env.EXPO_PUBLIC_MAP_TRIAL === '1';
const REPO = 'sxingxian/zia-maps';


// Pretend times too, on a real piece of bus 195: its stops and the road it takes past them (© OpenStreetMap contributors)
const stops: BusStop[] = ([['02051', 'The Float @ Marina Bay', 103.85905, 1.28957], ['02061', 'The Esplanade', 103.85644, 1.28991], ['04168', 'After City Hall Station Exit B', 103.85133, 1.29211], ['04251', 'Opposite High Street Centre', 103.84888, 1.28979], ['04211', 'Clarke Quay', 103.84713, 1.2904]] as const)
  .map(([code, name, lon, lat]) => ({ code, name, road: 'Trial times', lon, lat }));
const ROAD = "e{zF}a|xRY`NEt@W`AsHdJ}D|DmFvJ`ExBvCpAdNfHBJiAnB}@nBQhBe@|AmCrE";
const way = stops.map((x) => x.code);
const routes: BusRoute[] = ['195', '65', '175'].map((no) => ({ no, dir: 1, stops: way, road: ROAD }));
const driven = onRoad(road(ROAD), stops)!;
// Where a bus is that has passed so many stops: 1.5 is halfway from the second to the third, along the road
function along(n: number): LonLat {
  const i = Math.max(0, Math.min(Math.floor(n), way.length - 2));
  const part = driven.points.slice(driven.at[i]!, driven.at[i + 1]! + 1);
  const long = part.slice(1).map((p, k) => Math.hypot(p.lon - part[k]!.lon, p.lat - part[k]!.lat));
  let left = Math.max(0, Math.min(1, n - i)) * long.reduce((x, y) => x + y, 0);
  for (const [k, d] of long.entries()) {
    if (left <= d && d) return { lon: part[k]!.lon + ((part[k + 1]!.lon - part[k]!.lon) * left) / d, lat: part[k]!.lat + ((part[k + 1]!.lat - part[k]!.lat) * left) / d };
    left -= d;
  }
  return part.at(-1)!;
}
// and one more line for the test with Zia closed (scripts/trial-emulator.sh): its bus is always where this phone is
const seven: BusStop[] = Array.from({ length: 14 }, (_, i) => ({ code: `888${10 + i}`, name: `Test stop ${i + 1}`, road: 'Test Road', lon: 103.83 + i * 0.004, lat: 1.33 })); // far from the others, which are looked for by name
let pocket: LonLat | null = null;
export const trialHere = (h: LonLat) => { pocket = { lon: h.lon, lat: h.lat }; };
// pretend trains of Hong Kong: "TISL-ADM" goes to both ends of its line
const ENDS: Record<string, string[]> = { AEL: ['AWE', 'HOK'], TCL: ['TUC', 'HOK'], TML: ['TUM', 'WKS'], TKL: ['POA', 'NOP'], EAL: ['LOW', 'ADM'], SIL: ['SOH', 'ADM'], TWL: ['TSW', 'CEN'], ISL: ['CHW', 'KET'], KTL: ['TIK', 'WHA'], DRL: ['SUN', 'DIS'] };
function trains(code: string): BusLine[] {
  const no = code.slice(1, 4), gap = 4 * 60_000;
  return (ENDS[no] ?? []).flatMap((to, n) => to === code.slice(5) ? [] : [{ no, to, says: `Platform ${n + 1}`, times: [0, 1, 2].map((k) => ({ at: Date.now() + gap - ((Date.now() + n * 90_000) % gap) + k * gap, live: true, load: null, place: null })) }]);
}
function lines(code: string): BusLine[] {
  if (/^[TL]/.test(code)) return trains(code);
  if (seven.some((s) => s.code === code)) return pocket ? [{ no: '7', to: seven.at(-1)!.code, times: [{ at: Date.now() + 60_000, live: true, load: 'seats', place: pocket }] }] : [];
  const i = stops.findIndex((s) => s.code === code);
  const at = stops[i];
  if (!at) return [];
  const to = way.at(-1)!;
  if (code === to) return [];
  return ['195', '65', '175'].slice(0, 1 + ((i + 2) % 3)).map((no, n) => {
    const gap = 9 * 60_000;
    const next = gap - ((Date.now() + (n * 4 + i) * 60_000) % gap);
    const live = n < 2;
    const taken = no === '195' && aboard(Date.now()); // the bus this person is on, to be noticed
    return { no, to, times: [0, 1, 2].map((k) => ({
      at: Date.now() + next + k * gap, live, load: live ? (['seats', 'standing', 'full'] as const)[(k + n) % 3]! : null,
      place: !live || (k && i - (2 * next) / gap - 2 * k < 0) ? null : taken ? (k ? null : spot()) : aboard(Date.now()) ? null : along(Math.max(0, i - (2 * next) / gap - 2 * k)),
      ...(no === '65' && { deck: 2 as const }),
    })) };
  });
}
// and a pretend timetable around Dad, across the water: no positions there, so these are planned times only
const planned = {
  version: '1', areas: [{ name: 'trial', file: 'trial.json', box: [103.7, 1.4, 103.8, 1.5], live: false, bytes: 1 }],
  file: () => ({
    format: 1, zone: 'Asia/Kuala_Lumpur', until: 20991231, box: [103.7, 1.4, 103.8, 1.5], days: [[127, 20200101, 20991231, [], []]],
    stops: [['A', 'Trial stop A', 10376050, 146500], ['B', 'Trial stop B', 10376220, 146600], ['C', 'Trial stop C', 10376300, 146420], ['D', 'Trial stop D', 10376480, 146560]],
    lines: ['5B', '12'].map((no, n) => ({ no, to: 'Trial stop D', route: no, stops: n ? [0, 2, 3] : [0, 1, 2, 3], runs: [n ? [0, 4, 8] : [0, 3, 6, 10]], ids: Array(48).fill(0), trips: Array.from({ length: 48 }, (_, i) => [0, 0, i * 30 + n * 13]).flat() })),
  }),
};
function buses(path: string): BusStop[] | BusRoute[] | BusTimes {
  const [, , , what, which = ''] = path.split('/');
  return what === 'times' ? Object.fromEntries(which.split(',').map((k) => [k, lines(k)])) : which !== '0' ? [] : what === 'stops' ? [...stops, ...seven] : [...routes, { no: '7', dir: 1, stops: seven.map((s) => s.code) }];
}
// Lena rides bus 195 to Clarke Quay, near home, and then again: 6 minutes on the way, 1 minute there
const RIDE = 360_000;
const started = Date.now() - 70_000;
function lena(): { place: Place; ride: Riding } {
  const now = Date.now();
  const on = now - ((now - started) % (RIDE + 60_000));
  const done = now - on >= RIDE;
  const passed = done ? way.length - 1 : ((now - on) / RIDE) * (way.length - 1);
  const i = Math.min(Math.floor(passed), way.length - 2);
  const { lon, lat } = along(passed);
  const at = (n: number) => on + (n * RIDE) / (way.length - 1);
  return {
    place: place(lon, lat, 0, !done),
    ride: { cc: 'SG', no: '195', dir: 1, from: way[0]!, off: way.at(-1)!, on, next: way[i + 1]!, nextAt: at(i + 1), left: way.length - 2 - i, offAt: on + RIDE, done, at: now },
  };
}
let mine: Riding | undefined; // the ride started on this phone

// This person waits at the first stop, takes bus 195 to Clarke Quay two minutes after the start, and is back where they were after that
const LEAVE = Date.now() + 120_000;
const TAKES = 160_000;
const aboard = (now: number) => now > LEAVE && now < LEAVE + TAKES;
function spot(): LonLat {
  const now = Date.now();
  if (now > LEAVE + TAKES + 60_000) return { lon: 103.8515, lat: 1.2895 };
  // 25 seconds of driving, 15 at each stop
  const t = Math.max(0, Math.min(TAKES, now - LEAVE)) / (TAKES / (way.length - 1));
  const i = Math.min(Math.floor(t), way.length - 2);
  return along(i + Math.min(1, (t - i) * 1.6));
}
export const trialSpot = spot;
export function trialWatch(on: (h: LonLat & { acc: number; speed: number | null }) => void) {
  const tell = () => on({ ...spot(), acc: 10, speed: null });
  const first = setTimeout(tell, 0);
  const t = setInterval(tell, 5_000);
  return () => { clearTimeout(first); clearInterval(t); };
}

// A pretend family around the middle of Singapore, to try the markers with. Pauses and locks work, on this phone only.
const HOUR = 3_600_000;
const person = (id: string, displayName: string, avatar: string, role: Member['role']): Member =>
  ({ id, displayName, avatar, role, sharing: true, pausedUntil: null, pauseLocked: false, shareRides: false, number: null, alarm: 'loud', alarmsOff: false });
const family = [
  person('trial', 'You', 'pal:bunny', 'owner'), person('aiden', 'Aiden', 'pal:fox', 'child'), person('lena', 'Lena', 'pal:cat', 'adult'),
  person('grandpa', 'Grandpa', `photo:${'0'.repeat(32)}`, 'adult'), person('dad', 'Dad', 'pal:bear', 'guardian'),
];
Object.assign(family[2]!, { number: '+12025550143' }); // from the numbers that belong to nobody
Object.assign(family[3]!, { alarm: 'sound' });
Object.assign(family[4]!, { alarm: 'off', number: '+12025550168' });
const me: Me = { id: 'trial', email: '', displayName: 'You', avatar: 'pal:bunny', number: null };
const space: Space = { id: 'trial', name: 'The Tans', role: 'owner', members: family.length, home: { lon: 103.8478, lat: 1.2874 }, ends: null, place: null, plus: false, full: true, keep: null, offer: null };
const place = (lon: number, lat: number, minutes: number, moving = false): Place => ({ lon, lat, acc: 12, moving, battery: 62, at: Date.now() - minutes * 60_000 });
let step = 0;
const places: Record<string, () => Place> = {
  trial: () => { const { lon, lat } = spot(); return place(lon, lat, 0, aboard(Date.now())); },
  aiden: () => place(103.8478, 1.2874, 1),
  lena: () => lena().place,
  grandpa: () => place(103.8541, 1.2932, 40),
  dad: () => place(103.7618, 1.4655, 4),
};
// A pretend event: started on this phone, or joined with any code. Its guests are around its place
type Party = { space: Space; people: Member[]; desk: Desk };
let party: Party | null = null;
function gather(s: Pick<Space, 'name' | 'role' | 'home' | 'place'> & { ends: number }) {
  const guests = [person('mei', 'Mei', 'pal:panda', 'adult'), person('raj', 'Raj', 'pal:owl', 'adult'), person('sofia', 'Sofia', 'pal:bunny', 'adult')];
  if (s.role !== 'owner') guests[0]!.role = 'owner';
  const people = [{ ...family[0]!, role: s.role, sharing: false, pausedUntil: null }, ...guests, { ...family[2]! }];
  party = { space: { ...s, plus: false, full: true, keep: null, offer: null, id: 'party', members: people.length }, people, desk: { rev: 0, kept: new Map(), heard: new Set() } };
  keep({ id: line(300), kind: 'msg', by: 'mei', at: Date.now() - 60_000, data: { text: 'I’m near the entrance 👋' } }, party.desk);
  return party.space;
}
const partySeen = (m: Member): Live => {
  const at = party!.space.home ?? { lon: 103.8515, lat: 1.2895 }, off = ({ mei: [0.0002, 0.0002], raj: [-0.0003, 0.0003], sofia: [0.003, -0.002] } as Record<string, [number, number]>)[m.id];
  const over = party!.space.ends! <= Date.now(), pausedUntil = (m.pausedUntil ?? 0) > Date.now() ? m.pausedUntil : null;
  return { id: m.id, sharing: m.sharing, pausedUntil, place: over || pausedUntil || !m.sharing ? null : off ? place(at.lon + off[0], at.lat + off[1], 1) : places[m.id]!() };
};
const seen = (m: Member): Live => {
  const pausedUntil = (m.pausedUntil ?? 0) > Date.now() ? m.pausedUntil : null;
  const sos = alarmsOn[m.id];
  if (sos && sos.ended === null) return { id: m.id, sharing: true, pausedUntil, place: places[m.id]!(), sos };
  const ride = pausedUntil ? undefined : m.id === 'lena' ? lena().ride : m.id === 'trial' ? mine : undefined;
  return { id: m.id, sharing: true, pausedUntil, place: pausedUntil ? null : places[m.id]!(), ...(ride && { ride }), ...(sos && { sos }) };
};
const told = new Set<() => void>();

// A pretend SOS. Yours is heard after a moment, seen by Lena and answered by Grandpa. Half a minute after you say that you
// are safe, Lena sends one, so that the other side can be tried on the same phone: it rings, and she is safe four minutes later.
const alarmsOn: Record<string, Sos> = {};
const allTold = () => { for (const f of told) f(); };
export const trialRing: { now?: (title: string, body: string, sos: string, person: string, over?: boolean, practice?: boolean) => unknown } = {};
function change(id: string, p: Partial<Sos>) { const s = alarmsOn[id]; if (s) { alarmsOn[id] = { ...s, ...p }; allTold(); } }
function trialSos(act: SosAct) {
  const own = alarmsOn.trial, hers = alarmsOn.lena;
  const answer = (who: string, state: 'seen' | 'coming') => { const s = alarmsOn.trial; if (s?.id === act.id && !s.ended) change('trial', { answers: { ...s.answers, [who]: { state, at: Date.now() } } }); };
  if (act.do === 'start') {
    if (own?.id === act.id) return;
    const at = Date.now();
    alarmsOn.trial = { id: act.id, practice: act.practice, at, ended: null, by: null, answers: Object.fromEntries(['aiden', 'lena', 'grandpa', 'dad'].map((p) => [p, { state: p === 'dad' ? 'none' : 'sent', at }])) };
    setTimeout(() => answer('lena', 'seen'), 6_000);
    setTimeout(() => answer('grandpa', act.practice ? 'seen' : 'coming'), 12_000);
  } else if (own?.id === act.id && act.do === 'end' && own.practice) { // and then Lena tries it
    delete alarmsOn.trial;
    const id = `practice-${Date.now()}`, at = Date.now();
    setTimeout(() => { alarmsOn.lena = { id, practice: true, at, ended: null, by: null, answers: {} }; allTold(); void trialRing.now?.('Practice SOS from Lena', 'Nobody needs help. This only shows that the alarm works.', id, 'lena', false, true); }, 8_000);
    setTimeout(() => { if (alarmsOn.lena?.id === id) { delete alarmsOn.lena; allTold(); } }, 60_000);
  } else if (own?.id === act.id && act.do === 'end') {
    change('trial', { ended: Date.now(), by: 'trial' });
    setTimeout(() => {
      const id = `trial-${Date.now()}`, at = Date.now();
      alarmsOn.lena = { id, practice: false, at, ended: null, by: null, answers: Object.fromEntries(['aiden', 'grandpa', 'dad', 'trial'].map((p) => [p, { state: p === 'grandpa' ? 'seen' : 'sent', at }])) };
      allTold();
      void trialRing.now?.('SOS from Lena', 'Open Zia to see where Lena is.', id, 'lena');
      setTimeout(() => { change('lena', { ended: Date.now(), by: 'lena' }); void trialRing.now?.('Lena is safe', 'Lena ended the SOS.', id, 'lena', true); }, 240_000);
    }, 30_000);
  } else if (hers?.id === act.id && act.do !== 'end') change('lena', { answers: { ...hers.answers, trial: { state: act.do as 'seen' | 'coming', at: Date.now() } } });
  allTold();
}

// A pretend answer: whoever is asked says yes, and gives the space back a little later, so that both sides can be tried
function asked({ person, yes }: { person?: string | null; yes?: boolean }) {
  const own = (id: string) => { for (const p of family) if (p.id === id) p.role = 'owner'; else if (p.role === 'owner') p.role = 'guardian'; space.role = family[0]!.role as Space['role']; space.plus = false; };
  space.offer = person ?? null;
  if (yes) own('trial');
  if (person) setTimeout(() => { if (space.offer !== person) return; own(person); space.offer = null; setTimeout(() => { space.offer = 'trial'; }, 20_000); }, 20_000);
}

const RAILS = 'DZ AR AM AU AT AZ BD BY BE BO BA BR BG CA CL CN CO HR CZ DK DO EC EG EE ET FI FR GE DE GR HK HU IN ID IR IE IL IT JP KZ KP KR LV LU MO MY MU MX MA NL NG NO PK PA PE PH PL PT QA RO RU SA RS SG SK ES SE CH TW TH TN TR UA AE GB US UZ VE VN'.split(' ');
const keys: Passkey[] = [{ id: 'tab', name: 'Galaxy Tab', usedAt: Date.now() - 15 * 86_400_000, here: false }]; // may sign in with a fingerprint
export function trialApi<T>(path: string, body?: unknown): T {
  if (path.startsWith('/trains/')) return { version: '0' } as T; // the real ones: the newest, see trialUrl
  if (path === '/rails') return { version: new Date().toDateString(), countries: RAILS, timed: RAILS, halls: ['HK'] } as T; // the newest too, looked for once a day
  if (path === '/me/plus') { const p = trialPlus(!!body); space.plus = hasPlus(p, Date.now()); return p as T; }
  if (path === '/bus/SG/plan') return { version: '0', areas: [] } as T; // the roads are in the routes already
  if (path === '/bus/SG/trains') return { alert: null } as T;
  if (path === '/bus/MY/plan') return planned as T;
  if (path.startsWith('/bus/')) return buses(path) as T;
  if (path === '/spaces/trial/pass') return { pass: 'trial', until: Date.now() + PASS_MS } satisfies Pass as T;
  if (path === '/sos') return Network.getNetworkStateAsync().then((n) => { // so that flight mode shows what happens without internet
    if (!n.isConnected) throw Object.assign(new Error('Can’t reach Zia. Check your connection.'), { status: 0, code: 'offline' });
    console.log('trial: sos', (body as SosAct).do, 'place' in (body as SosAct) && !!(body as { place: unknown }).place);
    trialSos(body as SosAct);
    return { sent: 1, missed: 0 };
  }) as T;
  if (path === '/trips') return { token: `Trial${'0'.repeat(39)}`, key: 'trial', until: Date.now() + 2 * HOUR } satisfies TripLink as T;
  if (path === '/trips/at') return Network.getNetworkStateAsync().then((n) => {
    if (!n.isConnected) throw Object.assign(new Error('offline'), { status: 0 });
    const { state, place, line } = body as TripSaid;
    console.log('trial: trip', state, !!place, line.length > 0);
    return { watching: 2, until: Date.now() + 2 * HOUR } satisfies TripTold;
  }) as T;
  if (path === '/here') { // the emulator test looks for this line (scripts/trial-emulator.sh)
    console.log('trial: sent while closed', JSON.stringify(body));
    return { pausedUntil: seen(family[0]!).pausedUntil, ...(alarmsOn.trial?.ended === null && !alarmsOn.trial.practice && { sos: true as const }) } satisfies Told as T;
  }
  if (path.includes('/pictures/')) return Network.getNetworkStateAsync().then((n) => { if (!n.isConnected) throw Object.assign(new Error('offline'), { status: 0 }); console.log(path.includes('?ask=') ? 'trial: photo handed on' : 'trial: photo sent'); return { ok: true }; }) as T;
  if (path === '/events') { const e = body as { name: string; ends: number; place: (LonLat & { name: string }) | null }; return gather({ name: e.name, role: 'owner', ends: e.ends, home: e.place, place: e.place?.name ?? null }) as T; }
  if (path === '/spaces/trial/invites') return { code: 'K7M2P9QX' } as T;
  if (path === '/invites/look') return { name: 'New Year visiting', ends: Date.now() + 26 * HOUR, role: 'adult', inside: false } satisfies InviteLook as T;
  if (path === '/invites/accept') { gather({ name: 'New Year visiting', role: 'adult', ends: Date.now() + 26 * HOUR, home: { lon: 103.8545, lat: 1.2868 }, place: 'Merlion Park' }); return { spaceId: 'party' } as T; }
  if (path === '/spaces/party/code') return { code: body ? 'NEWC0DE234' : 'K7M2P9QXHV', ends: party!.space.ends! } satisfies EventCode as T;
  if (path === '/spaces/party/end') { party!.space.ends = (body as { ends: number | null }).ends ?? Date.now(); allTold(); return { ends: party!.space.ends } as T; }
  if (path === '/spaces/party/sharing') { party!.people[0]!.sharing = true; allTold(); return { ok: true } as T; }
  const [, , of, , id, what] = path.split('/');
  if (of === 'party' && id && !what && !body && party) { party.people = party.people.filter((p) => p.id !== id); if (id === 'trial') party = null; allTold(); return { ok: true } as T; }
  const m = (of === 'party' ? party?.people ?? [] : family).find((p) => p.id === id);
  if (m && what === 'pause') { const { hours } = body as { hours: number }; m.pausedUntil = hours ? Date.now() + hours * HOUR : null; }
  if (m && what === 'lock') { m.pauseLocked = (body as { locked: boolean }).locked; if (m.pauseLocked) m.pausedUntil = null; }
  if (m && what === 'alarms') m.alarmsOff = !(body as { on: boolean }).on;
  if (m && what === 'rides') m.shareRides = (body as { on: boolean }).on;
  if (path === '/me' && body) { Object.assign(me, body); Object.assign(family[0]!, body); }
  if (path === '/me/photo') { me.avatar = family[0]!.avatar = `photo:f${(++step).toString(16).padStart(31, '0')}`; return { avatar: me.avatar } as T; }
  if (path.endsWith('/home')) space.home = body as LonLat;
  if (path === '/spaces/trial' && body) space.full = (body as { full: boolean }).full;
  if (path === '/spaces/trial/offer') asked((body as { person?: string | null; yes?: boolean }));
  if (body) for (const f of told) f();
  if (path === '/me/passkeys' && body) keys.push({ id: 'mine', name: 'This phone', usedAt: Date.now(), here: true });
  if (path.startsWith('/me/passkeys/') && path !== '/me/passkeys/start') { keys.splice(keys.findIndex((k) => path.endsWith(k.id)), 1); return [...keys] as T; }
  const answers: Record<string, unknown> = {
    '/me/passkeys': [...keys], '/auth/passkey/start': { challenge: 'AAAA', rpId: 'localhost' },
    '/me/passkeys/start': { challenge: 'AAAA', rp: { id: 'localhost', name: 'Zia' }, user: { id: 'dHJpYWw', name: 'you@family.com', displayName: 'You' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { residentKey: 'required', userVerification: 'required' } },
    '/me': { ...me }, '/spaces': [space, ...(party ? [{ ...party.space, members: party.people.length }] : [])], '/spaces/party/members': party?.people.map((p) => ({ ...p })), '/spaces/party/looks': [], '/spaces/trial/members': family.map((p) => ({ ...p })),
    '/me/niko': body ? { code: 'M4HT9WKC' } : { linkedAt: null, may: true },
    '/spaces/trial/looks': [{ viewerId: 'lena', at: Date.now() - 10 * 60_000 }],
  };
  return (answers[path] ?? { ok: true }) as T;
}

// A pretend chat: Dad answers what you write. Its line breaks in flight mode, so that waiting messages can be tried
const KEY = `${'A'.repeat(43)}=`;
type Desk = { rev: number; kept: Map<string, Thing>; heard: Set<(m: ThingsMessage) => void> };
const desk: Desk = { rev: 0, kept: new Map(), heard: new Set() };
const keep = (t: Omit<Thing, 'rev'>, d = desk) => { const x = { ...t, rev: ++d.rev } as Thing; d.kept.set(x.id, x); return x; };
const line = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const wrote = (n: number, by: string, minutes: number, text: string, re?: number) => keep({ id: line(n), kind: 'msg', by, at: Date.now() - minutes * 60_000, data: { text, ...(re && { re: line(re) }) } });
keep({ id: line(88), kind: 'msg', by: 'dad', at: Date.now() - 9 * 24 * 60 * 60_000, data: { text: '', file: { name: 'Insurance papers.pdf', bytes: 12_400_000, key: KEY } } });
wrote(1, 'aiden', 1_500, 'Can we have pancakes tomorrow?'); wrote(2, 'lena', 1_496, 'Only if you help me cook 😄');
keep({ id: line(86), kind: 'msg', by: 'lena', at: Date.now() - 1_490 * 60_000, data: { text: '', pic: { w: 480, h: 600, print: '0'.repeat(64), key: KEY } } }); // Lena’s phone is off
// a video that comes by itself, a round note, and a large one that waits for a tap
const PRINT = 'c7cb123faaeb8f9436a56df5859a0bee4f55c87489e598ad570907ebbac845e2', filmed = (n: number, by: string, minutes: number, text: string, video: Partial<Video>) => keep({ id: line(n), kind: 'msg', by, at: Date.now() - minutes * 60_000, data: { text, pic: { w: 640, h: 360, print: PRINT, key: KEY }, video: { ms: 6_000, bytes: 25_097, key: KEY, ...video } } });
filmed(92, 'grandpa', 1_400, '', { ms: 130_000, bytes: 38_000_000 });
wrote(3, 'aiden', 34, 'I’m on the bus now'); wrote(4, 'dad', 30, 'See you soon! Coach says well done today.');
keep({ id: line(85), kind: 'msg', by: 'dad', at: Date.now() - 28 * 60_000, data: { text: 'Look what we saw!', pic: { w: 480, h: 600, print: '0b30f8b4ed19b425dc8c0acb0fa19af735e0d23819a978fff08cf32c16a3fc6d', key: KEY } } });
// and files: a form that comes by itself, papers that wait for a tap, and then for Dad’s phone
const FORM = 'JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+IGVuZG9iagoyIDAgb2JqPDwvVHlwZS9QYWdlcy9LaWRzWzMgMCBSXS9Db3VudCAxPj4gZW5kb2JqCjMgMCBvYmo8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA0MjAgNTk1XS9Db250ZW50cyA0IDAgUi9SZXNvdXJjZXM8PC9Gb250PDwvRiA1IDAgUj4+Pj4+PiBlbmRvYmoKNCAwIG9iajw8L0xlbmd0aCAxMTc+PnN0cmVhbQpCVCAvRiAyNiBUZiA0MCA1MjAgVGQgKFNjaG9vbCB0cmlwIGZvcm0pIFRqIC9GIDE0IFRmIDAgLTQwIFRkIChab28sIDE1IEphbnVhcnkuIFBsZWFzZSBzaWduIGFuZCBicmluZyBpdCBiYWNrLikgVGogRVQKZW5kc3RyZWFtIGVuZG9iago1IDAgb2JqPDwvVHlwZS9Gb250L1N1YnR5cGUvVHlwZTEvQmFzZUZvbnQvSGVsdmV0aWNhPj4gZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDUzIDAwMDAwIG4gCjAwMDAwMDAxMDMgMDAwMDAgbiAKMDAwMDAwMDIxMyAwMDAwMCBuIAowMDAwMDAwMzc3IDAwMDAwIG4gCnRyYWlsZXI8PC9TaXplIDYvUm9vdCAxIDAgUj4+CnN0YXJ0eHJlZgo0MzkKJSVFT0YK';
keep({ id: line(87), kind: 'msg', by: 'lena', at: Date.now() - 26 * 60_000, data: { text: '', file: { name: 'School trip form.pdf', bytes: 618, key: KEY } } });
keep({ id: `${line(4)}:lena`, kind: 'react', by: 'lena', at: 0, data: { e: '❤️' } }); keep({ id: `${line(4)}:aiden`, kind: 'react', by: 'aiden', at: 0, data: { e: '❤️' } });
keep({ id: 'chat:aiden', kind: 'chat', by: 'dad', at: 0, data: { on: true } });
keep({ id: 'seen:trial', kind: 'seen', by: 'trial', at: 0, data: { rev: desk.rev } });
keep({ id: line(6), kind: 'msg', by: 'grandpa', at: Date.now() - 24.8 * 60_000, data: { text: '@You please bring my umbrella too', names: [{ who: 'trial', i: 0, n: 4 }] } });
filmed(90, 'aiden', 25, 'Watch the last goal!', {}); filmed(91, 'lena', 24.5, '', { round: true });
keep({ id: line(89), kind: 'msg', by: 'grandpa', at: Date.now() - 24 * 60_000, data: { text: 'What’s for dinner on Friday?', poll: { of: [{ k: 'rice', t: 'Chicken rice' }, { k: 'pizza', t: 'Pizza' }, { k: 'prata', t: 'Prata' }], many: false } } });
for (const [who, of] of [['lena', 'rice'], ['aiden', 'pizza'], ['grandpa', 'rice']] as const) keep({ id: `${line(89)}:${who}:vote`, kind: 'vote', by: who, at: 0, data: { of: [of] } });
wrote(5, 'lena', 22, 'Dinner at 7? Bring an umbrella, it looks like rain.');
// and pretend plans
const DAYS = 86_400_000, zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const plan = (n: number, by: string, days: number, data: Partial<Plan> & { title: string }) => keep({ id: line(50 + n), kind: 'plan', by, at: 0, data: { day: dayAt(Date.now() + days * DAYS, zone), from: null, to: null, zone, who: [], every: null, until: null, remind: null, ...data } });
plan(1, 'lena', 1, { title: 'Dentist', from: '09:00', to: '09:45', who: ['trial'], remind: 60 });
plan(2, 'dad', 1, { title: 'Football', from: '17:00', to: '18:30', who: ['aiden', 'dad'], every: 'week', remind: 60, place: 'Sports hall', note: 'Bring both shirts' });
plan(3, 'lena', 2, { title: 'Library books due', who: ['lena'], remind: 1_440 });
plan(4, 'grandpa', 4, { title: 'Dinner at Grandpa’s', from: '19:30', note: 'Bring the cake' });
plan(5, 'dad', 3, { title: 'Camping', from: '15:00', to: '11:00', days: 3, who: ['trial', 'aiden', 'dad'], place: 'East Coast Park', remind: 120, also: [1_440] });
plan(7, 'trial', 5, { title: 'Piano', from: '16:00', to: '17:00', who: ['aiden'], every: 'week', step: 2, on: [0, 2], remind: 60 });
const tea = Date.now() + 20 * 60_000; // so that a reminder can be seen: it rings ten minutes after Zia first opened
plan(6, 'lena', 0, { title: 'Tea with Lena', day: dayAt(tea, zone), from: timeAt(tea, zone), who: ['trial', 'lena'], remind: 10 });
// and pretend photos
const shotOf = ['goal', 'kopi', 'night', 'sea', 'cake', 'sea', ...Array<string>(7).fill(''), 'beach', 'night', 'kopi'];
const shot = (n: number, by: string, minutes: number, lon: number, lat: number, text?: string) => keep({ id: line(80 + n), kind: 'moment', by, at: 0, data: { ...(text && { text }), at: { lon, lat }, taken: Date.now() - minutes * 60_000, w: 480, h: 600 } });
shot(0, 'aiden', 190, 103.8541, 1.2905, 'We won 3 to 1!'); shot(1, 'grandpa', 260, 103.8462, 1.2851, 'Kopi with Uncle Lim'); shot(2, 'lena', 1_300, 103.8463, 1.2852);
shot(3, 'dad', 1_460, 103.8558, 1.2868, 'Look at that sky'); shot(4, 'lena', 4_400, 103.8478, 1.2874, 'Happy birthday, Dad!');
// and earlier ones, for the film of the year
shot(13, 'dad', 45 * DAYS / 60_000, 103.912, 1.3015, 'East Coast, at last'); shot(14, 'lena', 130 * DAYS / 60_000, 103.8605, 1.2835, 'City lights'); shot(15, 'grandpa', 230 * DAYS / 60_000, 103.874, 1.3035);
for (const who of ['lena', 'dad', 'grandpa']) keep({ id: `${line(80)}:${who}`, kind: 'like', by: who, at: 0, data: { e: '❤️' } });
// and a pretend fridge door
const noted = (n: number, by: string, minutes: number, data: Note) => keep({ id: line(70 + n), kind: 'note', by, at: Date.now() - minutes * 60_000, data });
noted(0, 'dad', 6_000, { paper: 'purple', text: 'Wifi: ask Dad 😅' });
noted(1, 'grandpa', 3_000, { paper: 'green', text: 'Kopi at the park 8am Sunday?' });
noted(2, 'aiden', 1_500, { paper: 'blue', ink: [{ c: 2, p: [260, 250, 260, 400, 262, 520, 280, 590, 340, 610, 480, 612, 640, 612, 700, 606, 722, 570, 700, 530, 620, 500, 540, 450, 480, 380, 450, 300, 446, 250, 350, 248, 260, 250] }, { c: 2, p: [250, 680, 720, 680] }, { c: 2, p: [310, 682, 310, 730] }, { c: 2, p: [440, 682, 440, 730] }, { c: 2, p: [560, 682, 560, 730] }, { c: 2, p: [670, 682, 670, 730] }, { c: 2, p: [452, 320, 530, 296] }, { c: 2, p: [480, 385, 556, 356] }] });
noted(3, 'lena', 400, { paper: 'pink', text: 'Love you all ♥' });
noted(4, 'lena', 60, { paper: 'yellow', text: 'Shopping', list: [{ k: 'milk', t: 'milk' }, { k: 'bread', t: 'bread' }, { k: 'kaya', t: 'kaya!!' }, { k: 'eggs', t: 'eggs' }], last: 'dad' });
keep({ id: `${line(74)}:bread`, kind: 'tick', by: 'dad', at: 0, data: { on: true } });
const hung = (n: number, x: number, y: number) => keep({ id: `${line(70 + n)}:@`, kind: 'spot', by: 'dad', at: desk.kept.get(line(70 + n))!.at, data: { x, y } });
hung(0, 20, 70); hung(1, 440, 96); hung(2, 40, 470); hung(3, 60, 980); hung(4, 400, 520);
let talks = 100;
// Nothing is really locked here: the pretend lock only does as if, in the same words as the real one (modules/zia-lock)
const LATEST = Number.MAX_SAFE_INTEGER, PHONE = '0'.repeat(32), all = new Map<string, Map<string, Thing>>();
const locked = (t: Thing): Passed => (isLocked(t.kind) ? { ...t, data: t.data && { s: JSON.stringify(t.data), c: '-' } } as Passed : t as Passed);
export async function trialLock(question: object): Promise<unknown> {
  const q = question as { do: string; space: string; id: string; data: string; before: number; n: number; rows: (Omit<Thing, 'data'> & { s?: string })[] }, guest = q.space === 'party' ? 'mei' : 'grandpa', lock = { phones: [{ user: 'trial', phone: PHONE }], turn: 0 };
  // the real one keeps what it opened, also when Zia is started again
  const d = q.space === 'party' ? party?.desk : desk, opened = all.get(q.space) ?? new Map([...(d?.kept ?? [])].filter(([, t]) => isLocked(t.kind) && t.data)); all.set(q.space, opened);
  if (q.do === 'me') return { phone: PHONE };
  if (q.do === 'phones') return { ...lock, phones: [...lock.phones, { user: guest, phone: '1'.repeat(32) }] };
  if (q.do === 'code') return new Promise((go) => setTimeout(() => go({ code: '482913570264' }), 400));
  if (q.do === 'load') return new Promise((go) => setTimeout(() => go((question as { password?: string }).password === 'wrong password' ? { fault: 'password' } : { spaces: [{ space: 'trial' }], files: [] }), 900));
  if (q.do === 'merge') return { added: 214 };
  if (q.do === 'save') return { bytes: 4, messages: 4 };
  if (q.do === 'seal') return { s: q.data, c: '-', turn: 0 };
  if (q.do === 'proof') { const t = opened.get(q.id); return t ? { data: JSON.stringify(t.data), k: KEY } : null; }
  if (q.do === 'hear') {
    const things = q.rows.map(({ s, id, kind, by, at, rev }) => ({ id, kind, by, at, rev, data: s ? JSON.parse(s) : null }) as Thing);
    if (guest === 'grandpa' && things.some((t) => t.id === line(2))) things.push({ id: 'lock:1', kind: 'phone', by: 'grandpa', at: Date.now() - 1_480 * 60_000, rev: desk.kept.get(line(3))!.rev - 0.5, data: { phone: '1'.repeat(32) } } as never);
    for (const t of things) if (t.data) opened.set(t.id, t); else opened.delete(t.id);
    return { things, ...lock, phones: [...lock.phones, { user: guest, phone: '1'.repeat(32) }] };
  }
  if (q.do === 'said') {
    const own = [...opened.values()], msgs = own.filter((t) => t.kind === 'msg' && t.rev < q.before).sort((a, b) => a.rev - b.rev), some = msgs.slice(-q.n);
    return { things: [...some, ...own.filter((t) => t.kind === 'react' || t.kind === 'vote')], end: some.length === msgs.length, rev: 0 };
  }
  return {};
}
function chat(said: { since: number } | { put: Put[] } | { stamps: number }, answer: (m: ThingsMessage) => void, d: Desk) {
  if ('stamps' in said) return answer({ stamps: said.stamps === LATEST ? [{ id: line(999), kind: 'msg', by: 'trial', at: 0, rev: 0, c: '-' }] : [], end: true });
  const { kept, heard } = d, all = [...kept.values()];
  if ('since' in said) {
    answer({ things: (said.since > d.rev ? all : all.filter((t) => t.rev > said.since)).map(locked), ...(said.since > d.rev || !said.since ? { fresh: true as const } : {}), rev: d.rev });
    return answer({ lock: { turn: 0, v: 0, tidy: false, stay: [{ user: 'trial', phone: PHONE }, { user: d === desk ? 'grandpa' : 'mei', phone: '1'.repeat(32) }], people: ['trial', ...(d === desk ? family : party?.people ?? []).map((p) => p.id)] } });
  }
  const now = said.put.map((p) => keep({ ...p, ...(isLocked(p.kind) && p.data && { data: JSON.parse((p.data as unknown as { s: string }).s) }), by: p.kind === 'plan' || p.kind === 'note' || p.kind === 'spot' ? kept.get(p.id)?.by ?? 'trial' : 'trial', ...(p.kind === 'note' && p.data && (kept.get(p.id)?.by ?? 'trial') !== 'trial' && { data: { ...p.data, last: 'trial' } }), at: (p.kind !== 'spot' && kept.get(p.id)?.at) || Date.now() } as Omit<Thing, 'rev'>, d));
  for (const f of heard) f({ things: now.map(locked), rev: d.rev });
  answer({ ok: said.put.map((p) => p.id), no: [] });
  if (!now.some((t) => t.kind === 'msg' && t.data)) return;
  const who = d === desk ? 'dad' : 'mei';
  const tell = (x: Thing) => { for (const f of heard) f({ things: [locked(x)], rev: d.rev }); };
  const pic = now.find((t) => t.kind === 'msg' && (t.data?.pic || t.data?.file));
  if (pic) setTimeout(() => { for (const f of heard) f({ want: { ask: 'dad', id: pic.id, size: pic.kind === 'msg' && pic.data?.file ? 'p0' : 'big' } }); }, 500); // Dad’s phone asks for it
  setTimeout(() => tell(keep({ id: `seen:${who}`, kind: 'seen', by: who, at: 0, data: { rev: d.rev } }, d)), 2_500);
  setTimeout(() => tell(keep({ id: line(++talks), kind: 'msg', by: who, at: Date.now(), data: { text: ['Got it 👍', 'On my way', 'Sounds good!'][talks % 3]! } }, d)), 6_000);
}

export async function trialSocket(path: string, on: { open(): void; message(text: string): void; close(code: number): void }) {
  if (!(await Network.getNetworkStateAsync()).isConnected) throw new Error('offline');
  const at = path.includes('/party/') ? party : null, { heard } = at?.desk ?? desk;
  const all = () => { if (at && party !== at) { close(); return on.close(1006); } on.message(JSON.stringify({ all: at ? at.people.map(partySeen) : family.map(seen) } satisfies RoomMessage)); };
  const hears = (m: ThingsMessage) => on.message(JSON.stringify(m));
  const walk = setInterval(() => { if (at) return; step++; on.message(JSON.stringify({ one: seen(family[2]!) } satisfies RoomMessage)); }, 5_000);
  const close = () => { told.delete(all); heard.delete(hears); clearInterval(walk); net.remove(); };
  const net = Network.addNetworkStateListener((n) => { if (!n.isConnected) { close(); on.close(1006); } });
  told.add(all); heard.add(hears);
  setTimeout(() => { on.open(); all(); }, 100);
  const send = (text: string) => {
    if (/^\{"(since|put|stamps)"/.test(text)) return chat(JSON.parse(text), hears, at?.desk ?? desk);
    if (!text.startsWith('{"ride"')) return;
    const { ride } = JSON.parse(text) as { ride: Ride | null };
    mine = ride ? { ...ride, at: Date.now() } : undefined;
    all();
  };
  return { send, close };
}

// Grandpa chose a photo of the beach
const BEACH = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqmx5moq6T/2wBDARweHigjKE4rK06kbl1upKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKT/wAARCAEAAQADASIAAhEBAxEB/8QAGQABAAMBAQAAAAAAAAAAAAAAAAIDBAEF/8QALBABAQABAgUDBAEEAwAAAAAAAAECAxIEETFSkSFBURMiMmFxQkOBoSMzcv/EABkBAQADAQEAAAAAAAAAAAAAAAABAwQCBf/EACARAQEAAwACAgMBAAAAAAAAAAABAgMREjEEIRNBYSL/2gAMAwEAAhEDEQA/AJgNjKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAnp6OpqfjjeXz7OblMZ2pkt9IDXjwV/rz5fxE5wen73K/wCWe/K1T9rJqyrCN14PS9rlP8oZcFf6c/MJ8vVf2XTnGQWamjqaf5Y+nzFbRjlMp2VXZZ7AHSAAAAAAAAAAAAAAAAAAAAB2S5WSTnaSW3lPW16HD6M0sed/K9ao3bpqn9d4YXOq9HhMcfXU9b8e0aQeRnsy2XuVbccZjPoAcJAAGfW4XHOc8Pty/wBVoHeGzLC9xqMsZlOV5WWNxyuOU5WOPR19GauPxlOleflLjbLOVj1tG6bZ/WPPC4VwBoVgAAAAAAAAAAAOZWYy2qcNW77cul/05rZ7rynSK2bPZ/r6TI2CvRz3TbesWL8b2diAHZLlZJ1vokauC0v7ln6jW5jjMMZjOknJ14e3Zdmdyb8MfGcAFboAAAAAAZeN0uc+pJ6zq1OWTKWXpVmrZdeUyjnLHynHlCWeNwzuN9ryRe5L2dYABIAAAAAAAAK9bPbjynWp5WYy2suWVyytqrZnycTHAGVLuNuNlns1Y5TLGWMizRz25cr0q3Xly8K0LuEx3a+P69VLTwP/AG5f+Vm+815VOudyjaA8RuAAAAAAAAAAYOMx5a/P5nNQ1cf+eH8Mr2vj3uuMOycyoAvcAAAAAAAK9bPbjynWubeTor1s915TpFYMeV7eugBAAA0aOe6bb1jZwV5a3L5jzMbcbLPZt4bUk1MM/bn6rbfPXcf2nH6yleoA8huAAAAAAAAAAYuOv/JjPiMy3iMt+tlfbpFT3NOPjrkYc73K0AWuAAAAAAHMrMZbWXLK5ZW1PWz3XlOkVsuzPt5HUAFQAAAALNLPblyvSqxMvL2D3eG1PqaU+Z6Va8ngeIunlyvrPf8Ah60ssll5yse/X45dnqtevPygAoWAAAAAACvX1Pp6Vy9+kWW8pzvR5/Ea31c/T8Z0X/H1fkz/AJFezPxikB7TEAAAAAAK9bPbjynWp5WYy2suWVyytqrZnycTHAGVIAAAAAAADuNuNlnWPR4XituMl9cL/p5qzRz25cr0rqTHKeOXpMtl7Hu42ZSXG85XXm6WrnpX7b6fHs16fF6eX5fbf30Zdvxc8PX3GnDbL7XjksynOWWfp1l9LQC2Sc7eU/YBbJOdvKRRqcXp4/j91/TJq62erfuvp8Rp1fFzz9/UVZ7Zj6WcRxH1Psw/H3vyzg9XDDHCcxZcsrle0AduQAAAAFetntx5TrXNvJ2ivWz3XlOkVgx29va6AEAAAAAAAAAADRo57ptvWLGTG3GyzrGrHKZYyxp159nKipS2dLZ/Cc1tWdNTLyrFlxl9wls9LLr6t/uZeULbett/lwJjjPULbfYA6QAAAAAAAA5llMZbWXLK5ZW1PWz3XlOkVsuzPt5EwAVJAAAAAAAAAAAAFmjnty5XpVYmXl7BsFejnum29YsbMb2dcgDoAAAAAAAEAr1s9uPKdanlZjjbejLlluytqvZnyciZHAGVIAAAAAAAAAAAAAAADuNuNljVjlMsZYyLNLPblyvSrdefjeFjQA0uQAAAAAHoDo8h6LlkvWSubMe2eEgEdmPbPBsx7Z4SA4jsx7Z4NmPbPCQHEdmPbPBsx7Z4SA4jsx7Z4NmPbPCQHEdmPbPBsx7Z4SA4jsx7Z4NmPbPCQHEdmPbPBsx7Z4SA4jsx7Z4NmPbPCQHEdmPbPBsx7Z4SA4jsx7Z4NmPbPCQHHB0BwdAcHQHB0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB//2Q==';

type Packed = { file: string; pack: string; offset: number; bytes: number };
let index: { of: string; packs: Map<string, Packed> } | undefined;

// The newest release of a kind
async function newest(name: string, signal: AbortSignal) {
  const prefix = `refs/tags/${name}-`;
  let refs = await fetch(`https://api.github.com/repos/${REPO}/git/matching-${prefix}`, { signal });
  // it answers 60 times an hour for everyone behind one address; the list that git itself reads has no such limit
  if (!refs.ok) refs = await fetch(`https://github.com/${REPO}.git/info/refs?service=git-upload-pack`, { signal });
  return [...(await refs.text()).matchAll(new RegExp(`${prefix}([\\d.]+-\\d+)`, 'g'))].map((m) => m[1]!).reduce((a, b) => (newer(b, a) ? b : a));
}

// Our server's path -> where the same bytes are on GitHub
export async function trialUrl(path: string, signal: AbortSignal): Promise<{ url: string; headers?: Record<string, string> } | { json: unknown } | { bytes: Uint8Array }> {
  if (path.startsWith('/photos/')) return { bytes: Uint8Array.from(atob(BEACH), (x) => x.charCodeAt(0)) };
  if (path.startsWith('/rails/')) return { url: `https://github.com/${REPO}/releases/download/rails-${await newest('rails', signal)}/${path.split('/').pop()!.toLowerCase()}.json` };
  if (path.startsWith('/trains/')) { const name = `trains-${path.split('/')[2]!.toLowerCase()}`; return { url: `https://github.com/${REPO}/releases/download/${name}-${await newest(name, signal)}/trains.json` }; }
  if (path.includes(line(86))) throw new HttpError(409, 'not_yet', '');
  if (path.includes('size=p') && path.includes(line(92))) throw new HttpError(409, 'not_yet', '');
  if ([90, 91, 92].some((n) => path.includes(line(n)))) return { bytes: Uint8Array.from(atob(FILM[path.includes('size=p') ? 'mp4' : 'jpg']), (x) => x.charCodeAt(0)) };
  if (path.includes(line(88))) throw new HttpError(409, 'not_yet', '');
  if (path.includes(line(87))) return { bytes: Uint8Array.from(atob(FORM), (x) => x.charCodeAt(0)) };
  if (path.includes(line(85))) console.log(`trial: photo given ${path.split('=')[1]}`);
  if (path.includes('/pictures/')) return { bytes: Uint8Array.from(atob(SHOTS[shotOf[Number(path.split('/')[4]!.slice(24, 36)) - 80]!] ?? BEACH), (x) => x.charCodeAt(0)) };
  if (path.startsWith('/bus/')) return { json: planned.file() };
  const [, what, cc = '', version, file = ''] = path.split('/');
  const name = `${what === 'roads' ? 'roads-' : ''}${cc.toLowerCase()}`;
  if (!version) return { json: { country: cc, version: await newest(name, signal) } };
  const release = `https://github.com/${REPO}/releases/download/${name}-${version}`;
  if (!/\.(zip|gz)$/.test(file)) return { url: `${release}/${file}` };
  if (index?.of !== release) {
    const m = await (await fetch(`${release}/manifest.json`, { signal })).json() as { archives: Packed[]; flat?: { archives: Packed[] } };
    index = { of: release, packs: new Map([...m.archives, ...(m.flat?.archives ?? [])].map((a) => [a.file, a])) };
  }
  const a = index.packs.get(file)!;
  return { url: `${release}/${a.pack}`, headers: { range: `bytes=${a.offset}-${a.offset + a.bytes - 1}` } };
}
