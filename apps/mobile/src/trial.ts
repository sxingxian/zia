// Trial builds (EXPO_PUBLIC_MAP_TRIAL=1) work before our own server exists: nobody signs in, the family is made up, and the
// maps come straight from the public releases of zia-maps. Every other build never runs this and only talks to our server.
import type { BusLine, BusStop, BusTimes, Live, LonLat, Me, Member, Place, RoomMessage, Space } from '@zia/shared';
import { newer } from './maps/pack';

export const TRIAL = process.env.EXPO_PUBLIC_MAP_TRIAL === '1';
const REPO = 'sxingxian/zia-maps';


// Pretend buses too: a bus every 9 minutes, coming down the road to each stop
const stops: BusStop[] = ([['A', 103.8492, 1.2903], ['B', 103.8478, 1.2883], ['C', 103.8519, 1.2911], ['D', 103.8531, 1.2884], ['E', 103.8461, 1.2919]] as const)
  .map(([n, lon, lat], i) => ({ code: `9999${i}`, name: `Trial stop ${n}`, road: 'Trial Road', lon, lat }));
function lines(code: string): BusLine[] {
  const i = stops.findIndex((s) => s.code === code);
  const at = stops[i];
  if (!at) return [];
  return ['14', '65', '175'].slice(0, 1 + ((i + 2) % 3)).map((no, n) => {
    const gap = 9 * 60_000;
    const next = gap - ((Date.now() + (n * 4 + i) * 60_000) % gap);
    const live = n < 2;
    return { no, to: stops[(i + n + 1) % 5]!.code, times: [0, 1, 2].map((k) => ({
      at: Date.now() + next + k * gap, live, load: live ? (['seats', 'standing', 'full'] as const)[(k + n) % 3]! : null,
      place: live && !k ? { lon: at.lon + (n ? -1 : 1) * (next / gap) * 0.004, lat: at.lat + (next / gap) * 0.002 } : null,
    })) };
  });
}
function buses(path: string): BusStop[] | BusTimes {
  const [, , , what, which = ''] = path.split('/');
  return what === 'stops' ? (which === '0' ? stops : []) : Object.fromEntries(which.split(',').map((k) => [k, lines(k)]));
}

// A pretend family around the middle of Singapore, to try the markers with. Pauses and locks work, on this phone only.
const HOUR = 3_600_000;
const person = (id: string, displayName: string, avatar: string, role: Member['role']): Member =>
  ({ id, displayName, avatar, role, sharing: true, pausedUntil: null, pauseLocked: false });
const family = [
  person('trial', 'You', 'pal:bunny', 'owner'), person('aiden', 'Aiden', 'pal:fox', 'child'), person('lena', 'Lena', 'pal:cat', 'adult'),
  person('grandpa', 'Grandpa', 'pal:owl', 'adult'), person('dad', 'Dad', 'pal:bear', 'guardian'),
];
const me: Me = { id: 'trial', email: '', displayName: 'You', avatar: 'pal:bunny' };
const space: Space = { id: 'trial', name: 'The Tans', role: 'owner', members: family.length, home: { lon: 103.8478, lat: 1.2874 } };
const place = (lon: number, lat: number, minutes: number, moving = false): Place => ({ lon, lat, acc: 12, moving, battery: 62, at: Date.now() - minutes * 60_000 });
let step = 0;
const places: Record<string, () => Place> = {
  trial: () => place(103.8515, 1.2895, 0),
  aiden: () => place(103.8478, 1.2874, 1),
  lena: () => place(103.8492 + Math.sin(step / 8) * 0.0012, 1.2921 + Math.cos(step / 8) * 0.0008, 0, true),
  grandpa: () => place(103.8541, 1.2932, 40),
  dad: () => place(103.7618, 1.4655, 4),
};
const seen = (m: Member): Live => {
  const pausedUntil = (m.pausedUntil ?? 0) > Date.now() ? m.pausedUntil : null;
  return { id: m.id, sharing: true, pausedUntil, place: pausedUntil ? null : places[m.id]!() };
};
const told = new Set<() => void>();

export function trialApi<T>(path: string, body?: unknown): T {
  if (path.startsWith('/bus/')) return buses(path) as T;
  const [, , , , id, what] = path.split('/');
  const m = family.find((p) => p.id === id);
  if (m && what === 'pause') { const { hours } = body as { hours: number }; m.pausedUntil = hours ? Date.now() + hours * HOUR : null; }
  if (m && what === 'lock') { m.pauseLocked = (body as { locked: boolean }).locked; if (m.pauseLocked) m.pausedUntil = null; }
  if (path === '/me' && body) { Object.assign(me, body); Object.assign(family[0]!, body); }
  if (path.endsWith('/home')) space.home = body as LonLat;
  if (body) for (const f of told) f();
  const answers: Record<string, unknown> = {
    '/me': { ...me }, '/spaces': [space], '/spaces/trial/members': family.map((p) => ({ ...p })),
    '/spaces/trial/looks': [{ viewerId: 'lena', at: Date.now() - 10 * 60_000 }],
  };
  return (answers[path] ?? { ok: true }) as T;
}

export async function trialSocket(on: { open(): void; message(text: string): void }) {
  const all = () => on.message(JSON.stringify({ all: family.map(seen) } satisfies RoomMessage));
  told.add(all);
  const walk = setInterval(() => { step++; on.message(JSON.stringify({ one: seen(family[2]!) } satisfies RoomMessage)); }, 5_000);
  setTimeout(() => { on.open(); all(); }, 100);
  return { send: () => undefined, close: () => { told.delete(all); clearInterval(walk); } };
}

let index: { of: string; packs: Map<string, { pack: string; offset: number; bytes: number }> } | undefined;

// Our server's path -> where the same bytes are on GitHub
export async function trialUrl(path: string, signal: AbortSignal): Promise<{ url: string; headers?: Record<string, string> } | { json: unknown }> {
  const [, , cc = '', version, file = ''] = path.split('/');
  const prefix = `refs/tags/${cc.toLowerCase()}-`;
  if (!version) {
    const refs = await (await fetch(`https://api.github.com/repos/${REPO}/git/matching-${prefix}`, { signal })).json() as { ref: string }[];
    const newest = refs.map((r) => r.ref.slice(prefix.length)).reduce((a, b) => (newer(b, a) ? b : a));
    return { json: { country: cc, version: newest } };
  }
  const release = `https://github.com/${REPO}/releases/download/${cc.toLowerCase()}-${version}`;
  if (!file.endsWith('.zip')) return { url: `${release}/${file}` };
  if (index?.of !== release) {
    const m = await (await fetch(`${release}/manifest.json`, { signal })).json() as { archives: { file: string; pack: string; offset: number; bytes: number }[] };
    index = { of: release, packs: new Map(m.archives.map((a) => [a.file, a])) };
  }
  const a = index.packs.get(file)!;
  return { url: `${release}/${a.pack}`, headers: { range: `bytes=${a.offset}-${a.offset + a.bytes - 1}` } };
}
