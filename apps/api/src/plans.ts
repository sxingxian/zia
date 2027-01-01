// Bus timetables, built every week by zia-maps and published there as a release: bus-my-2026.12.25-1 holds
// index.json, which says which file covers which area, and those files. The trains of a country come the same way, as
// trains-hk-2026.12.28-1, and the metro and tram lines of all countries as one, rails-2026.12.29-1. Phones get them from here, never from GitHub.
import type { Keep } from './bus';
import type { MapFile, MapSource } from './maps';

export const PLAN_FILE = /^[a-z0-9][a-z0-9-]{0,40}\.json$/;
const MOST = 128 * 1024 * 1024; // passes through, never in memory as a whole; the largest map file so far has 29 MB, the cache takes 512
type Kind = 'bus' | 'trains' | 'rails'; // rails: one release for every country, so its country is ''
export type Plans = {
  index(country: string, kind?: Kind): Promise<{ version: string; areas: unknown[] } | null>;
  file(country: string, version: string, name: string, kind?: Kind): Promise<Response | null>;
};
export type Shelf = { match(name: string): Promise<Response | undefined>; put(name: string, r: Response): Promise<void> };

// A file from Cloudflare's own cache; the first time from its release
export async function shelved(shelf: Shelf, name: string, type: string, get: () => Promise<MapFile | null>): Promise<Response | null> {
  const at = `https://bus.zia.invalid/v1/${name}`;
  const hit = await shelf.match(at);
  if (hit) return hit;
  const f = await get();
  if (!f) return null;
  if (f.size > MOST) throw new Error(`${name} is too big`);
  const headers = { 'content-type': type, 'cache-control': 'max-age=604800', 'content-length': String(f.size) };
  await shelf.put(at, new Response(f.body, { headers }));
  return (await shelf.match(at)) ?? (await get().then((again) => again && new Response(again.body, { headers })));
}

const named = (kind: Kind, country: string) => (country ? `${kind}-${country}` : kind);

export const releasePlans = (source: MapSource, keep: Keep, shelf: () => Shelf): Plans => ({
  index: (country, kind = 'bus') => keep(kind === 'bus' ? `plan/${country}` : `${kind}/${country}`, 3600, async () => {
    const version = await source.latestVersion(named(kind, country));
    const f = version && (await source.download(named(kind, country), version, 'index.json'));
    if (!f) return null;
    const { areas } = (await new Response(f.body).json()) as { areas: unknown[] };
    return { version, areas };
  }),
  file: (country, version, name, kind = 'bus') => shelved(shelf(), `${kind === 'bus' ? 'plan' : kind}/${country}/${version}/${name}`, 'application/json', () => source.download(named(kind, country), version, name)),
});
