// Bus timetables, built every week by zia-maps and published there as a release: bus-my-2026.12.25-1 holds
// index.json, which says which file covers which area, and those files. Phones get them from here, never from GitHub.
import type { Keep } from './bus';
import type { MapSource } from './maps';

export const PLAN_FILE = /^[a-z0-9][a-z0-9-]{0,40}\.json$/;
const MOST = 32 * 1024 * 1024;
export type Plans = {
  index(country: string): Promise<{ version: string; areas: unknown[] } | null>;
  file(country: string, version: string, name: string): Promise<Response | null>;
};
type Shelf = { match(name: string): Promise<Response | undefined>; put(name: string, r: Response): Promise<void> };

export const releasePlans = (source: MapSource, keep: Keep, shelf: () => Shelf): Plans => ({
  index: (country) => keep(`plan/${country}`, 3600, async () => {
    const version = await source.latestVersion(`bus-${country}`);
    const f = version && (await source.download(`bus-${country}`, version, 'index.json'));
    if (!f) return null;
    const { areas } = (await new Response(f.body).json()) as { areas: unknown[] };
    return { version, areas };
  }),
  async file(country, version, name) {
    const at = `https://bus.zia.invalid/v1/plan/${country}/${version}/${name}`;
    const hit = await shelf().match(at);
    if (hit) return hit;
    const f = await source.download(`bus-${country}`, version, name);
    if (!f) return null;
    if (f.size > MOST) throw new Error('timetable too big');
    const headers = { 'content-type': 'application/json', 'cache-control': 'max-age=604800', 'content-length': String(f.size) };
    await shelf().put(at, new Response(f.body, { headers }));
    return (await shelf().match(at)) ?? (await source.download(`bus-${country}`, version, name).then((again) => again && new Response(again.body, { headers })));
  },
});
