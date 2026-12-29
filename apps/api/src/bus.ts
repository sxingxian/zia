// Live bus times. Phones ask Zia, never the bus service: the key stays here, and the service never learns who asks.
// Each country's service gets a BusSource that answers in Zia's own words (BusStop, BusLine in @zia/shared), so
// the app is the same everywhere. Which stops a family opens says where they are: never log a stop.
import type { BusLine, BusRoute, BusStop, BusTime, TrainAlert } from '@zia/shared';
import { KeyRefused, tflRefuses, type WithKey } from './keys';

export type BusSource = {
  lines(stop: string): Promise<BusLine[]>;
  // not where the phone has them in a file (plans.ts)
  stops?(page: number): Promise<BusStop[]>; // empty after the last page
  routes?(page: number): Promise<BusRoute[]>; // empty after the last page
  trains?(): Promise<TrainAlert | null>; // what is disrupted, on all lines at once
};
export type Keep = <T>(key: string, seconds: number, make: () => Promise<T>) => Promise<T>;

// ---------- Singapore: LTA DataMall ----------
const LTA = 'https://datamall2.mytransport.sg/ltaodataservice';
const PAGE = 500; // stops, or stops of routes, in one of its answers
const ROUTE_PAGES = 2; // of its answers in one of ours: some 26,000 rows would take a phone too many calls
const LOAD: Record<string, BusTime['load']> = { SEA: 'seats', SDA: 'standing', LSD: 'full' };

type LtaStop = { BusStopCode: string; RoadName: string; Description: string; Latitude: number; Longitude: number };
type LtaCall = { ServiceNo: string; Direction: number; BusStopCode: string } & Partial<Record<`${'WD' | 'SAT' | 'SUN'}_${'First' | 'Last'}Bus`, string>>;
type LtaService = { ServiceNo: string; Direction: number } & Partial<Record<(typeof EVERY)[number], string>>;
const EVERY = ['AM_Peak_Freq', 'AM_Offpeak_Freq', 'PM_Peak_Freq', 'PM_Offpeak_Freq'] as const;
// "05-08" minutes between two buses: the middle; 0 where it says nothing
const often = (s = '') => { const n = s.match(/\d+/g)?.map(Number) ?? []; return n.length ? Math.round(n.reduce((a, b) => a + b) / n.length) : 0; };
const minute = (s = '') => (/^\d{4}$/.test(s) ? Number(s.slice(0, 2)) * 60 + Number(s.slice(2)) : null);
const hours = (c: LtaCall) => (['WD', 'SAT', 'SUN'] as const).map((d): [number, number] | null => { const [a, b] = [minute(c[`${d}_FirstBus`]), minute(c[`${d}_LastBus`])]; return a === null || b === null ? null : [a % 1440, b % 1440]; });
type LtaBus = { DestinationCode?: string; EstimatedArrival?: string; Monitored?: number; Latitude?: string; Longitude?: string; Load?: string; Type?: string };
type LtaLine = { ServiceNo: string; NextBus?: LtaBus; NextBus2?: LtaBus; NextBus3?: LtaBus };

type LtaTrains = { Status?: number; AffectedSegments?: { Line?: string; Stations?: string }[]; Message?: { Content?: string; CreatedDate?: string }[] };
// The first letters of a station's code tell its line, by the names zia-maps gives them (bus/trains.py there)
const TRAINS: Record<string, string> = { NS: 'NSL', EW: 'EWL', CG: 'EWL', NE: 'NEL', CC: 'CCL', CE: 'CCL', DT: 'DTL', TE: 'TEL', BP: 'BPLRT', SE: 'SKLRT', SW: 'SKLRT', ST: 'SKLRT', PE: 'PGLRT', PW: 'PGLRT', PT: 'PGLRT' };
const HUBS: Record<string, string> = { STC: 'NE16', PTC: 'NE17' }; // where a light rail starts, by its other name

export function ltaSource(withKey: WithKey, keep: Keep, f: typeof fetch = fetch): Required<BusSource> {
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
    return [{ at, live: b.Monitored === 1, load: LOAD[b.Load ?? ''] ?? null, place: b.Monitored === 1 && lat && lon ? { lat, lon } : null, ...(b.Type === 'DD' && { deck: 2 as const }) }];
  };
  // How often each line runs
  const services = () => keep('sg/services', 86_400, async () => {
    const all: [string, number[]][] = [];
    for (let page = 0; page < 10; page++) {
      const { value } = await get<{ value: LtaService[] }>(`BusServices?$skip=${page * PAGE}`);
      all.push(...value.map((s): [string, number[]] => [`${s.ServiceNo} ${s.Direction}`, EVERY.map((k) => often(s[k]))]));
      if (value.length < PAGE) break;
    }
    return all;
  });
  return {
    stops: (page) => keep(`sg/stops/${page}`, 86_400, async () => {
      const { value } = await get<{ value: LtaStop[] }>(`BusStops?$skip=${page * PAGE}`);
      return value.map((s) => ({ code: s.BusStopCode, name: s.Description, road: s.RoadName, lon: s.Longitude, lat: s.Latitude }));
    }),
    routes: (page) => keep(`sg/routes/${page}`, 86_400, async () => {
      const every = new Map(await services().catch(() => [])); // the lines help without it
      const pages = await Promise.all(Array.from({ length: ROUTE_PAGES }, (_, i) => get<{ value: LtaCall[] }>(`BusRoutes?$skip=${(page * ROUTE_PAGES + i) * PAGE}`)));
      const out: BusRoute[] = [];
      for (const r of pages.flatMap((p) => p.value)) { // in driving order, one route after the other
        const last = out.at(-1);
        if (last?.no === r.ServiceNo && last.dir === r.Direction) last.stops.push(r.BusStopCode);
        else {
          const e = every.get(`${r.ServiceNo} ${r.Direction}`);
          out.push({ no: r.ServiceNo, dir: r.Direction, stops: [r.BusStopCode], ...(e && { every: e }), ...(r.WD_FirstBus && { hours: hours(r) }) });
        }
      }
      return out;
    }),
    trains: () => keep('sg/trains', 60, async () => {
      const { value } = await get<{ value: LtaTrains | LtaTrains[] }>('TrainServiceAlerts');
      const v = [value].flat()[0]!;
      if (v.Status !== 2) return null;
      const parts = new Map<string, string[]>();
      for (const code of (v.AffectedSegments ?? []).flatMap((s) => (s.Stations ?? '').split(',')).map((x) => x.trim())) {
        const line = TRAINS[code.slice(0, 2)];
        if (line) parts.set(line, [...(parts.get(line) ?? []), HUBS[code] ?? code]);
      }
      const last = v.Message?.at(-1);
      const at = Date.parse(`${last?.CreatedDate?.replace(' ', 'T')}+08:00`);
      return { at: at || null, says: (last?.Content ?? '').trim().slice(0, 300), parts: [...parts].map(([line, stations]) => ({ line, stations })) };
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

// ---------- Hong Kong: KMB and Long Win (K), Citybus (C), New Lantao Bus (N), green minibuses (G) and MTR buses (M),
// the trains of the MTR (T) and its Light Rail (L), by DATA.GOV.HK ----------
// Open to all, without a key. Stops and lines come from zia-maps (bus/hongkong.py there names them the same way).
type HkBus = { route: string; dir?: string | null; service_type?: number | string; eta?: string | null; rmk?: string | null; rmk_en?: string | null; noGPS?: number | string | null; departed?: number | string | null };
const HK = {
  K: (id: string) => `https://data.etabus.gov.hk/v1/transport/kmb/stop-eta/${id}`,
  C: (id: string) => `https://rt.data.gov.hk/v1/transport/batch/stop-eta/CTB/${id}?lang=en`,
  N: (id: string) => `https://rt.data.gov.hk/v1/transport/batch/stop-eta/NLB/${id}?lang=en`,
};

type Minibus = { route_id: number; route_seq: number; stop_seq: number; eta?: { timestamp: string; remarks_en: string | null }[] };
type MtrBus = { lineRef: string; arrivalTimeInSecond: string; departureTimeInSecond: string; isScheduled: string; busLocation?: { latitude: number; longitude: number } | null };
type MtrStop = { busStopId: string; bus: MtrBus[] };
const MTR = 'https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule';
const RAIL = 'https://rt.data.gov.hk/v1/transport/mtr';
type MtrTrains = { status: number; data?: Record<string, Partial<Record<'UP' | 'DOWN', { dest: string; plat: string; time: string }[]>>> };
type LightRail = { status: number; platform_list?: { platform_id: number; route_list?: { route_no: string; dest_en: string; time_en: string; stop: number }[] }[] };
const NEVER = 100_000; // seconds: 108000 where a line starts, as no bus arrives there

export function hkSource(keep: Keep, f: typeof fetch = fetch): BusSource {
  const ask = async <T>(co: string, url: string, init: RequestInit = {}) => {
    const res = await f(url, { ...init, headers: { accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`hk ${co} ${res.status}`); // without the address: it names the stop
    return (await res.json()) as T;
  };
  const sorted = (lines: Map<string, BusLine>) => {
    for (const l of lines.values()) l.times.sort((x, y) => x.at - y.at).splice(3);
    return [...lines.values()];
  };
  const add = (lines: Map<string, BusLine>, no: string, to: string, time: BusLine['times'][number]) => {
    const line = lines.get(to) ?? { no, to, times: [] };
    line.times.push(time);
    lines.set(to, line);
  };
  // Minibuses are named by the number of the route, and the app knows what stands on them
  const minibuses = async (id: string) => {
    const { data } = await ask<{ data?: Minibus[] }>('G', `https://data.etagmb.gov.hk/eta/stop/${id}`);
    if (!Array.isArray(data)) throw new Error('hk G: no list');
    const lines = new Map<string, BusLine>();
    for (const r of data) {
      // a round trip ends where it starts: who waits there wants to leave
      if (r.stop_seq > 1 && data.some((x) => x.route_id === r.route_id && x.route_seq === r.route_seq && x.stop_seq === 1)) continue;
      for (const e of r.eta ?? []) {
        const at = Date.parse(e.timestamp);
        if (!Number.isNaN(at)) add(lines, '', `G${r.route_id}:${r.route_seq}`, { at, live: !/schedul/i.test(e.remarks_en ?? ''), load: null, place: null });
      }
    }
    return sorted(lines);
  };
  // MTR answers for a whole line at once, and has a sign for each line at a stop: "K12-U010.K14-D030"
  const mtr = async (signs: string[]) => {
    const lines = new Map<string, BusLine>();
    const nos = [...new Set(signs.map((s) => s.split('-')[0]!))];
    const got = await Promise.allSettled(nos.map((no) => keep(`hk/mtr/${no}`, 20, async () => {
      const { busStop } = await ask<{ busStop?: MtrStop[] | null }>('M', MTR, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ language: 'en', routeName: no }) });
      return { at: Date.now(), stops: (busStop ?? []).map(({ busStopId, bus }) => ({ busStopId, bus })) };
    })));
    const good = got.flatMap((g, i) => (g.status === 'fulfilled' ? [{ no: nos[i]!, ...g.value }] : []));
    if (!good.length) throw (got[0] as PromiseRejectedResult).reason;
    for (const { no, at, stops } of good) for (const s of stops) if (signs.includes(s.busStopId)) for (const b of s.bus) {
      const [comes, goes] = [Number(b.arrivalTimeInSecond), Number(b.departureTimeInSecond)];
      const place = b.busLocation?.latitude ? { lon: b.busLocation.longitude, lat: b.busLocation.latitude } : null;
      add(lines, no, `M${b.lineRef}`, { at: at + (comes < NEVER ? comes : goes) * 1000, live: b.isScheduled === '0', load: null, place });
    }
    return sorted(lines);
  };
  // Trains, by where they go and from which platform (`says`). Those that end here are of no use to who waits
  const board = (all: { no: string; to: string; platform: string | number; at: number }[]) => {
    const lines = new Map<string, BusLine>();
    for (const t of all) {
      if (Number.isNaN(t.at)) continue;
      const key = `${t.no} ${t.to} ${t.platform}`, line = lines.get(key) ?? { no: t.no, to: t.to, says: `Platform ${t.platform}`, times: [] };
      line.times.push({ at: t.at, live: true, load: null, place: null });
      lines.set(key, line);
    }
    return sorted(lines);
  };
  const trains = async (id: string) => { // "ISL-ADM"
    const [line, station] = id.split('-') as [string, string];
    const { status, data } = await ask<MtrTrains>('T', `${RAIL}/getSchedule.php?line=${line}&sta=${station}`);
    if (status !== 1 || !data?.[id]) throw new Error('hk T: no list'); // also when special trains run instead
    return board([...(data[id].UP ?? []), ...(data[id].DOWN ?? [])].filter((t) => t.dest !== station).map((t) => ({ no: line, to: t.dest, platform: t.plat, at: Date.parse(`${t.time.replace(' ', 'T')}+08:00`) })));
  };
  const lightRail = async (id: string) => {
    const { status, platform_list } = await ask<LightRail>('L', `${RAIL}/lrt/getSchedule?station_id=${id}`);
    if (status !== 1 || !Array.isArray(platform_list)) throw new Error('hk L: no list');
    const now = Date.now(); // it says "4 mins", and words or "-" for one that is about to come or go
    return board(platform_list.flatMap((p) => (p.route_list ?? []).filter((r) => !r.stop).map((r) => ({ no: r.route_no, to: r.dest_en, platform: p.platform_id, at: now + (parseInt(r.time_en) || 0) * 60_000 }))));
  };
  return {
    lines: (stop) => stop[0] === 'M' ? mtr(stop.slice(1).split('.')) : keep(`hk/lines/${stop}`, 20, async () => {
      if (stop[0] === 'G') return minibuses(stop.slice(1));
      if (stop[0] === 'T') return trains(stop.slice(1));
      if (stop[0] === 'L') return lightRail(stop.slice(1));
      const co = stop[0] as keyof typeof HK;
      const { data } = await ask<{ data?: HkBus[] }>(co, HK[co](stop.slice(1)));
      if (!Array.isArray(data)) throw new Error(`hk ${co}: no list`);
      const lines = new Map<string, BusLine>();
      const seen = new Set<string>();
      // KMB repeats a bus under each variant of a line that stops here: it counts for the main one
      for (const b of [...data].sort((x, y) => Number(x.service_type ?? 0) - Number(y.service_type ?? 0))) {
        const at = Date.parse(b.eta ?? ''); // empty when no bus comes
        const bus = `${b.route}:${b.dir ?? ''}:${at}`;
        if (Number.isNaN(at) || seen.has(bus)) continue;
        seen.add(bus);
        const to = `${co}${b.route}:${b.dir ?? ''}${co === 'K' ? `:${b.service_type}` : ''}`;
        // New Lantao Bus says whether the bus is on its way and seen; the others say when a time is only the plan
        const live = co === 'N' ? Number(b.departed) === 1 && Number(b.noGPS) !== 1 : Number(b.noGPS) !== 1 && !/schedul/i.test(b.rmk_en ?? b.rmk ?? '');
        add(lines, b.route, to, { at, live, load: null, place: null });
      }
      return sorted(lines);
    }),
  };
}

// ---------- London: Transport for London ----------
// Stops and lines come from zia-maps too (bus/london.py), where one direction of a line can have several ways: "24:outbound:1"
type TflBus = { destinationNaptanId?: string; platformName?: string; lineId: string; lineName: string; direction?: string; vehicleId?: string; destinationName?: string; expectedArrival?: string };

export function tflSource(withKey: WithKey, keep: Keep, f: typeof fetch = fetch): BusSource {
  return {
    lines: (stop) => keep(`gb/lines/${stop}`, 20, async () => {
      const buses = await withKey(async (key) => {
        // It refuses callers without a name
        const res = await f(`https://api.tfl.gov.uk/StopPoint/${stop}/Arrivals`, { headers: { app_key: key, accept: 'application/json', 'user-agent': 'bus-times/1.0' }, signal: AbortSignal.timeout(8_000) });
        if (res.ok) return res.json() as Promise<TflBus[]>;
        if (await tflRefuses(res)) throw new KeyRefused('tfl key');
        throw new Error(`tfl ${res.status}`); // without the address: it names the stop
      });
      if (!Array.isArray(buses)) throw new Error('tfl: no list');
      const lines = new Map<string, BusLine>();
      for (const b of buses) {
        const at = Date.parse(b.expectedArrival ?? '');
        if (Number.isNaN(at)) continue;
        const train = stop.startsWith('940G'); // the Underground and the DLR, bus/rails_london.py there: where it goes and the platform
        if (train && (b.destinationNaptanId === stop || !b.destinationName)) continue; // it ends here, or nobody knows where it goes
        const to = train ? b.destinationName!.replace(/ (Underground|DLR) Station$/, '').slice(0, 60) : `${b.lineId}:${b.direction ? `${b.direction}:` : ''}`;
        const says = (train ? b.platformName?.replace(' - ', ', ') : b.destinationName)?.trim().slice(0, 60); // some buses stop short of the end of the line
        const key = `${to}${says ?? ''}`;
        const line = lines.get(key) ?? { no: b.lineName, to, ...(says && { says }), times: [] };
        line.times.push({ at, live: !!b.vehicleId, load: null, place: null }); // it never says how full, nor where
        lines.set(key, line);
      }
      for (const l of lines.values()) l.times.sort((x, y) => x.at - y.at).splice(3);
      return [...lines.values()];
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
