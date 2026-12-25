// Live bus times. Phones ask Zia, never the bus service: the key stays here, and the service never learns who asks.
// Each country's service gets a BusSource that answers in Zia's own words (BusStop, BusLine in @zia/shared), so
// the app is the same everywhere. Which stops a family opens says where they are: never log a stop.
import type { BusLine, BusRoute, BusStop, BusTime } from '@zia/shared';
import { KeyRefused, type WithKey } from './keys';

export type BusSource = {
  stops(page: number): Promise<BusStop[]>; // empty after the last page
  routes(page: number): Promise<BusRoute[]>; // empty after the last page
  lines(stop: string): Promise<BusLine[]>;
};
export type Keep = <T>(key: string, seconds: number, make: () => Promise<T>) => Promise<T>;

// ---------- Singapore: LTA DataMall ----------
const LTA = 'https://datamall2.mytransport.sg/ltaodataservice';
const PAGE = 500; // stops, or stops of routes, in one of its answers
const ROUTE_PAGES = 2; // of its answers in one of ours: some 26,000 rows would take a phone too many calls
const LOAD: Record<string, BusTime['load']> = { SEA: 'seats', SDA: 'standing', LSD: 'full' };

type LtaStop = { BusStopCode: string; RoadName: string; Description: string; Latitude: number; Longitude: number };
type LtaCall = { ServiceNo: string; Direction: number; BusStopCode: string };
type LtaBus = { DestinationCode?: string; EstimatedArrival?: string; Monitored?: number; Latitude?: string; Longitude?: string; Load?: string };
type LtaLine = { ServiceNo: string; NextBus?: LtaBus; NextBus2?: LtaBus; NextBus3?: LtaBus };

export function ltaSource(withKey: WithKey, keep: Keep, f: typeof fetch = fetch): BusSource {
  async function get<T>(path: string): Promise<T> {
    return withKey(async (key) => {
      const res = await f(`${LTA}/${path}`, { headers: { AccountKey: key, accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
      if (res.status === 401) throw new KeyRefused('lta 401');
      if (!res.ok) throw new Error(`lta ${res.status}`); // without the path: it names the stop
      return res.json() as Promise<T>;
    });
  }
  const time = (b?: LtaBus): BusTime[] => {
    const at = Date.parse(b?.EstimatedArrival ?? ''); // empty when there is no such bus
    if (!b || Number.isNaN(at)) return [];
    const [lat, lon] = [Number(b.Latitude), Number(b.Longitude)]; // 0 when it is not known
    // Monitored 0: the bus sends no position, so this is only the timetable
    return [{ at, live: b.Monitored === 1, load: LOAD[b.Load ?? ''] ?? null, place: b.Monitored === 1 && lat && lon ? { lat, lon } : null }];
  };
  return {
    stops: (page) => keep(`sg/stops/${page}`, 86_400, async () => {
      const { value } = await get<{ value: LtaStop[] }>(`BusStops?$skip=${page * PAGE}`);
      return value.map((s) => ({ code: s.BusStopCode, name: s.Description, road: s.RoadName, lon: s.Longitude, lat: s.Latitude }));
    }),
    routes: (page) => keep(`sg/routes/${page}`, 86_400, async () => {
      const pages = await Promise.all(Array.from({ length: ROUTE_PAGES }, (_, i) => get<{ value: LtaCall[] }>(`BusRoutes?$skip=${(page * ROUTE_PAGES + i) * PAGE}`)));
      const out: BusRoute[] = [];
      for (const r of pages.flatMap((p) => p.value)) { // in driving order, one route after the other
        const last = out.at(-1);
        if (last?.no === r.ServiceNo && last.dir === r.Direction) last.stops.push(r.BusStopCode);
        else out.push({ no: r.ServiceNo, dir: r.Direction, stops: [r.BusStopCode] });
      }
      return out;
    }),
    lines: (stop) => keep(`sg/lines/${stop}`, 20, async () => {
      const { Services } = await get<{ Services: LtaLine[] }>(`v3/BusArrival?BusStopCode=${stop}`);
      return Services.flatMap((s) => {
        const times = [s.NextBus, s.NextBus2, s.NextBus3].flatMap(time);
        return times.length ? [{ no: s.ServiceNo, to: s.NextBus?.DestinationCode ?? '', times }] : [];
      });
    }),
  };
}

// Answers shared by everyone near the same Cloudflare location. The address is only a name; nothing is served there.
export const edgeKeep: Keep = async (key, seconds, make) => {
  const cache = (caches as unknown as { default: Cache }).default;
  const name = `https://bus.zia.invalid/v1/${key}`;
  const hit = await cache.match(name);
  if (hit) return hit.json();
  const made = await make();
  await cache.put(name, Response.json(made, { headers: { 'cache-control': `max-age=${seconds}` } }));
  return made;
};

// So many calls a minute for each person. Counted in this one running copy of the Worker, so it slows a runaway
// phone down but is no exact limit; the answers above are shared, which protects the bus service.
export function limiter(most: number, now = Date.now) {
  let minute = 0;
  let calls = new Map<string, number>();
  return (who: string) => {
    const m = Math.floor(now() / 60_000);
    if (m !== minute) { minute = m; calls = new Map(); }
    const n = (calls.get(who) ?? 0) + 1;
    calls.set(who, n);
    return n <= most;
  };
}
