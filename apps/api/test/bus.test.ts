import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { KeyRefused } from '../src/keys';
import { hkSource, limiter, ltaSource, tflSource, type Keep } from '../src/bus';

const none = { DestinationCode: '', EstimatedArrival: '', Monitored: 0, Latitude: '', Longitude: '', Load: '' };
const answer = {
  BusStopCode: '03031',
  Services: [
    { ServiceNo: '14', Operator: 'SBST',
      NextBus: { DestinationCode: '17009', EstimatedArrival: '2026-12-24T16:12:00+08:00', Monitored: 1, Latitude: '1.2874', Longitude: '103.8478', Load: 'SEA', Type: 'DD' },
      NextBus2: { DestinationCode: '17009', EstimatedArrival: '2026-12-24T16:21:00+08:00', Monitored: 0, Latitude: '0.0', Longitude: '0.0', Load: 'LSD' }, NextBus3: none },
    { ServiceNo: '65', Operator: 'SBST', NextBus: none, NextBus2: none, NextBus3: none },
  ],
};
const straight: Keep = (_, __, make) => make();

describe('LTA', () => {
  it('turns its answer into bus lines', async () => {
    let asked: { url: string; key: string | null } | undefined;
    const lta = ltaSource((ask) => ask('secret'), straight, async (url, init) => { asked = { url: String(url), key: new Headers(init?.headers).get('AccountKey') }; return Response.json(answer); });
    expect(await lta.lines('03031')).toEqual([{ no: '14', to: '17009', times: [
      { at: Date.UTC(2026, 11, 24, 8, 12), live: true, load: 'seats', place: { lat: 1.2874, lon: 103.8478 }, deck: 2 },
      { at: Date.UTC(2026, 11, 24, 8, 21), live: false, load: 'full', place: null },
    ] }]);
    expect(asked).toEqual({ url: 'https://datamall2.mytransport.sg/ltaodataservice/v3/BusArrival?BusStopCode=03031', key: 'secret' });
  });
  it('reads stops page by page', async () => {
    let url = '';
    const lta = ltaSource((ask) => ask('k'), straight, async (u) => { url = String(u); return Response.json({ value: [{ BusStopCode: '01012', RoadName: 'Victoria St', Description: 'Hotel Grand Pacific', Latitude: 1.29685, Longitude: 103.853 }] }); });
    expect(await lta.stops(2)).toEqual([{ code: '01012', name: 'Hotel Grand Pacific', road: 'Victoria St', lon: 103.853, lat: 1.29685 }]);
    expect(url).toMatch(/BusStops\?\$skip=1000$/);
  });
  it('puts the stops of a route together, two of its pages at a time', async () => {
    const asked: string[] = [];
    const call = (ServiceNo: string, Direction: number, BusStopCode: string) => ({ ServiceNo, Direction, BusStopCode, StopSequence: 1, Distance: 0 });
    const lta = ltaSource((ask) => ask('k'), straight, async (u) => {
      if (String(u).includes('BusServices')) return new Response('no', { status: 500 }); // the lines help without it
      asked.push(String(u).split('?')[1]!);
      return Response.json({ value: asked.length === 1 ? [call('14', 1, '00001'), call('14', 1, '00002')] : [call('14', 1, '00003'), call('14', 2, '00003')] });
    });
    expect(await lta.routes(3)).toEqual([{ no: '14', dir: 1, stops: ['00001', '00002', '00003'] }, { no: '14', dir: 2, stops: ['00003'] }]);
    expect(asked).toEqual(['$skip=3000', '$skip=3500']);
  });
  it('says how often a line runs, and from when to when', async () => {
    const lta = ltaSource((ask) => ask('k'), straight, async (u) => Response.json({ value: String(u).includes('BusServices')
      ? [{ ServiceNo: '14', Direction: 1, AM_Peak_Freq: '05-08', AM_Offpeak_Freq: '10-13', PM_Peak_Freq: '7', PM_Offpeak_Freq: '-' }]
      : String(u).includes('$skip=0') ? [{ ServiceNo: '14', Direction: 1, BusStopCode: '00001', WD_FirstBus: '0530', WD_LastBus: '2400', SAT_FirstBus: '0600', SAT_LastBus: '2330', SUN_FirstBus: '-', SUN_LastBus: '-' }] : [] }));
    expect(await lta.routes(0)).toEqual([{ no: '14', dir: 1, stops: ['00001'], every: [7, 12, 7, 0], hours: [[330, 0], [360, 1410], null] }]);
  });
  it('says nothing about the stop or the key when it fails', async () => {
    const lta = ltaSource((ask) => ask('secret'), straight, async () => new Response('no', { status: 500 }));
    await expect(lta.lines('03031')).rejects.toThrow(/^lta 500$/);
  });
});

describe('Hong Kong', () => {
  const ask = (data: unknown) => { const asked: string[] = []; return { asked, hk: hkSource(straight, async (u) => { asked.push(String(u)); return Response.json({ data }); }) }; };
  const at = (m: number) => Date.UTC(2026, 11, 25, 5, m);
  const eta = (m: number) => `2026-12-25T13:${m}:00+08:00`;
  const bus = (m: number, live: boolean) => ({ at: at(m), live, load: null, place: null });
  it('reads KMB, where a bus comes once for each variant of its line', async () => {
    const row = (service_type: number, m: number, rmk_en = '') => ({ co: 'KMB', route: '1A', dir: 'O', service_type, eta: eta(m), rmk_en });
    const { asked, hk } = ask([row(2, 42), row(1, 42, 'Scheduled Bus'), row(1, 38), { ...row(1, 50), eta: null }, row(2, 55)]);
    expect(await hk.lines('KA3ADFCDF8487ADB9')).toEqual([
      { no: '1A', to: 'K1A:O:1', times: [bus(38, true), bus(42, false)] }, { no: '1A', to: 'K1A:O:2', times: [bus(55, true)] },
    ]);
    expect(asked).toEqual(['https://data.etabus.gov.hk/v1/transport/kmb/stop-eta/A3ADFCDF8487ADB9']);
  });
  it('reads Citybus and New Lantao Bus', async () => {
    expect(await ask([10, 20, 30, 40].map((m) => ({ route: '1', dir: 'I', eta: eta(m), rmk: null, noGPS: null }))).hk.lines('C001027')).toEqual([{ no: '1', to: 'C1:I', times: [bus(10, true), bus(20, true), bus(30, true)] }]);
    const nlb = ask([{ route: 'N1', dir: null, eta: '' }, { route: '1', dir: null, eta: eta(12), departed: '1', noGPS: '0' }, { route: '1', dir: null, eta: eta(25), departed: '0', noGPS: '0' }]);
    expect(await nlb.hk.lines('N7')).toEqual([{ no: '1', to: 'N1:', times: [bus(12, true), bus(25, false)] }]);
  });
  it('reads green minibuses, and leaves out who arrives where a round trip starts', async () => {
    const row = (route_id: number, stop_seq: number, ...e: [number, string | null][]) => ({ route_id, route_seq: 1, stop_seq, enabled: true, eta: e.map(([m, remarks_en]) => ({ timestamp: eta(m), remarks_en })) });
    const { asked, hk } = ask([row(2000410, 43, [3, null]), row(2000410, 1, [20, 'Scheduled'], [12, null]), row(2000511, 8, [14, null]), row(2000961, 1), { route_id: 5, route_seq: 1, stop_seq: 2, enabled: false }]);
    expect(await hk.lines('G20003337')).toEqual([
      { no: '', to: 'G2000410:1', times: [bus(12, true), bus(20, false)] }, { no: '', to: 'G2000511:1', times: [bus(14, true)] },
    ]);
    expect(asked).toEqual(['https://data.etagmb.gov.hk/eta/stop/20003337']);
  });
  it('asks MTR once for each line, and says where its buses are', async () => {
    const b = (lineRef: string, comes: number, goes: number, isScheduled = '1', lat = 0) => ({ lineRef, arrivalTimeInSecond: String(comes), departureTimeInSecond: String(goes), isScheduled, busLocation: { latitude: lat, longitude: lat && 114 } });
    const asked: string[] = [];
    const answers: Record<string, unknown> = {
      K76: { busStop: [{ busStopId: 'K76-D010', bus: [b('K76_TH', 108000, 505)] }, { busStopId: 'K76-D020', bus: [b('K76_TH', 355, 397, '0', 22.4), b('K76_TH', 60, 70)] }] },
      K14: { busStop: null }, // "Arrival time temporarily not available"
    };
    const hk = hkSource(straight, async (_u, init) => { const { routeName } = JSON.parse(String(init!.body)); asked.push(routeName); return answers[routeName] ? Response.json(answers[routeName]) : new Response('', { status: 500 }); });
    const t = Date.now();
    const [start] = await hk.lines('MK76-D010');
    expect([start!.no, start!.to, Math.round((start!.times[0]!.at - t) / 1000)]).toEqual(['K76', 'MK76_TH', 505]); // no bus arrives where it starts
    asked.length = 0;
    const [next, ...none] = await hk.lines('MK76-D020.K76-U030.K14-D030.K99-D010');
    expect([none, asked]).toEqual([[], ['K76', 'K14', 'K99']]);
    expect(next!.times.map((x) => [Math.round((x.at - t) / 1000), x.live, x.place])).toEqual([[60, false, null], [355, true, { lon: 114, lat: 22.4 }]]);
    await expect(hk.lines('MK99-D010')).rejects.toThrow(/^hk M 500$/);
  });
  it('reads the trains of the MTR and the Light Rail', async () => {
    const asked: string[] = [];
    const says = (body: unknown) => hkSource(straight, async (u) => { asked.push(String(u)); return Response.json(body); });
    const t = (dest: string, plat: string, m: number) => ({ seq: '1', dest, plat, time: `2026-12-25 13:${m}:00`, ttnt: '1', valid: 'Y' });
    expect(await says({ status: 1, data: { 'TKL-TIK': { UP: [t('POA', '1', 20), t('LHP', '1', 24), t('POA', '1', 28)], DOWN: [t('NOP', '2', 21), t('TIK', '2', 26)] } } }).lines('TTKL-TIK')).toEqual([
      { no: 'TKL', to: 'POA', says: 'Platform 1', times: [bus(20, true), bus(28, true)] }, { no: 'TKL', to: 'LHP', says: 'Platform 1', times: [bus(24, true)] }, { no: 'TKL', to: 'NOP', says: 'Platform 2', times: [bus(21, true)] },
    ]);
    await expect(says({ status: 0, message: 'Special train service', url: 'https://x' }).lines('TTKL-TIK')).rejects.toThrow(/^hk T: no list$/);
    const l = (route_no: string, dest_en: string, time_en: string, stop = 0) => ({ route_no, dest_en, time_en, stop });
    const now = Date.now();
    const light = await says({ status: 1, platform_list: [{ platform_id: 2, route_list: [l('507', 'Tin King', '-'), l('507', 'Tin King', '14 mins'), l('505', 'Siu Hong', '3 mins', 1)] }, { platform_id: 3 }] }).lines('L295');
    expect(light.map((x) => [x.no, x.to, x.says, x.times.map((y) => Math.round((y.at - now) / 60_000))])).toEqual([['507', 'Tin King', 'Platform 2', [0, 14]]]);
    expect(asked).toEqual([...Array(2).fill('https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=TKL&sta=TIK'), 'https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule?station_id=295']);
  });
  it('does not name the stop when it fails', async () => {
    await expect(hkSource(straight, async () => new Response('', { status: 429 })).lines('C001027')).rejects.toThrow(/^hk C 429$/);
  });
});

describe('trains in Singapore', () => {
  const says = (value: unknown) => ltaSource((ask) => ask('secret'), straight, async () => Response.json({ value })).trains();
  it('says nothing while all is well', async () => expect(await says({ Status: 1, AffectedSegments: [], Message: [] })).toBeNull());
  it('puts the stations of a disruption by line', async () => {
    const told = { Content: ' No service. ', CreatedDate: '2026-12-28 07:52:10' };
    expect(await says({ Status: 2, AffectedSegments: [{ Line: 'NEL', Direction: 'Both', Stations: 'NE17, NE16' }, { Line: 'SLRT', Stations: 'STC,SW1' }, { Line: 'X' }], Message: [told] })).toEqual({
      at: Date.UTC(2026, 11, 27, 23, 52, 10), says: 'No service.', parts: [{ line: 'NEL', stations: ['NE17', 'NE16'] }, { line: 'SKLRT', stations: ['NE16', 'SW1'] }],
    });
    expect(await says([{ Status: 2 }])).toEqual({ at: null, says: '', parts: [] });
  });
});

describe('London', () => {
  const london = (answer: () => Response) => { const asked: [string, Headers][] = []; return { asked, gb: tflSource((ask) => ask('secret'), straight, async (u, init) => { asked.push([String(u), new Headers(init?.headers)]); return answer(); }) }; };
  const at = (m: number) => Date.UTC(2026, 11, 26, 12, m);
  const row = (m: number, more = {}) => ({ lineId: 'n8', lineName: 'N8', direction: 'outbound', vehicleId: 'LX11AAA', expectedArrival: `2026-12-26T12:${m}:00Z`, ...more });
  const bus = (m: number, live = true) => ({ at: at(m), live, load: null, place: null });
  it('puts the buses of each line and direction in order', async () => {
    const { asked, gb } = london(() => Response.json([row(40), row(12), row(30), row(20), row(15, { direction: 'inbound', vehicleId: '' }), row(11, { lineId: '24', lineName: '24', direction: undefined }), row(5, { expectedArrival: undefined })]));
    expect(await gb.lines('490015832E')).toEqual([
      { no: 'N8', to: 'n8:outbound:', times: [bus(12), bus(20), bus(30)] }, { no: 'N8', to: 'n8:inbound:', times: [bus(15, false)] }, { no: '24', to: '24:', times: [bus(11)] },
    ]);
    expect(asked[0]![0]).toBe('https://api.tfl.gov.uk/StopPoint/490015832E/Arrivals'); // the key is never in an address
    expect([asked[0]![1].get('app_key'), asked[0]![1].get('user-agent')]).toEqual(['secret', 'bus-times/1.0']);
  });
  it('keeps buses that stop short of the end of the line apart', async () => {
    const { gb } = london(() => Response.json([row(12, { destinationName: 'Banstead' }), row(30, { destinationName: 'Epsom, Hospital' }), row(20, { destinationName: 'Banstead' })]));
    expect(await gb.lines('490010839C3')).toEqual([
      { no: 'N8', to: 'n8:outbound:', says: 'Banstead', times: [bus(12), bus(20)] }, { no: 'N8', to: 'n8:outbound:', says: 'Epsom, Hospital', times: [bus(30)] },
    ]);
  });
  it('says where trains go and from which platform', async () => {
    const { gb } = london(() => Response.json([row(12, { lineName: 'Central', destinationName: 'Epping Underground Station', platformName: 'Eastbound - Platform 6' }), row(20, { lineName: 'Central', destinationName: 'Bank Underground Station', destinationNaptanId: '940GZZLUBNK' }), row(30, { lineName: 'Central' })]));
    expect(await gb.lines('940GZZLUBNK')).toEqual([{ no: 'Central', to: 'Epping', says: 'Eastbound, Platform 6', times: [bus(12)] }]);
  });
  it('tells a wrong key from too many questions, and names no stop', async () => {
    await expect(london(() => new Response('Invalid app_key is provided.', { status: 429 })).gb.lines('490015832E')).rejects.toThrow(KeyRefused);
    await expect(london(() => new Response('{"message":"Rate limit is exceeded."}', { status: 429 })).gb.lines('490015832E')).rejects.toThrow(/^tfl 429$/);
  });
});

describe('bus routes', () => {
  const setup = (on = true) => {
    const seen = { sessions: 0, stops: [] as string[], fail: false };
    const app = createApp(() => ({
      db: { run: async (_u, _t, p) => { seen.sessions++; return [{ uid: p?.[0] ? '00000000-0000-4000-8000-000000000001' : null }] as never; } },
      mail: async () => undefined, pepper: 'p'.repeat(32),
      bus: on ? { GB: { lines: async () => [] }, SG: { stops: async () => [], routes: async () => [], lines: async (k) => { if (seen.fail) throw new Error('lta 500'); seen.stops.push(k); return []; } }, HK: { lines: async (k) => { if (k[0] === 'C') throw new Error('hk C 500'); return []; } } } : {},
    }));
    const get = (path: string, token: string | null = 't') => app.request('/api/v1/bus' + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { seen, get };
  };
  it('needs a session, and checks it in the database only now and then', async () => {
    const { seen, get } = setup();
    expect((await get('/SG/times/03031', null)).status).toBe(401);
    expect((await get('/SG/times/03031', null)).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await get('/SG/times/03031')).status).toBe(200);
    expect(seen.sessions).toBe(1);
    await get('/SG/times/03031', 'other');
    expect(seen.sessions).toBe(2);
  });
  it('takes one to three stop codes and nothing else', async () => {
    const { seen, get } = setup();
    expect(await (await get('/SG/times/03031,03031,03032')).json()).toEqual({ '03031': [], '03032': [] });
    expect(seen.stops).toEqual(['03031', '03032']);
    for (const bad of ['1', '03031,', '03031,03032,03033,03034', '03031%26x=1', 'abcde']) expect((await get(`/SG/times/${bad}`)).status).toBe(400);
    expect((await get('/SG/stops/x')).status).toBe(404);
    expect((await get('/FR/times/03031')).status).toBe(404);
    expect((await get('/constructor/times/03031')).status).toBe(404);
  });
  it('answers for the companies of Hong Kong that are up', async () => {
    const { get } = setup();
    expect(await (await get('/HK/times/KA3ADFCDF8487ADB9,C001027')).json()).toEqual({ KA3ADFCDF8487ADB9: [] });
    expect((await get('/HK/times/C001027')).status).toBe(503);
    for (const bad of ['490015832e', 'A', Array(4).fill('490015832E').join()]) expect((await get(`/GB/times/${bad}`)).status).toBe(400);
    expect((await get('/HK/times/G20003337,MK12-U010.K52-nD120.506-U050')).status).toBe(200);
    expect((await get('/HK/times/TISL-ADM,TTWL-ADM,L295')).status).toBe(200);
    for (const bad of ['MK12', 'MK12-U010.', 'G1', '03031', 'K..', 'KA3ADFCDF8487ADB9,', 'X1', 'TISL', 'Tisl-adm', 'L', 'L2950', Array(16).fill('N1').join()]) expect((await get(`/HK/times/${bad}`)).status).toBe(400);
    expect((await get('/HK/stops/0')).status).toBe(404); // they come in a file
  });
  it('says so when bus times are off, down or asked too often', async () => {
    expect((await setup(false).get('/SG/times/03031')).status).toBe(503);
    const { seen, get } = setup();
    seen.fail = true;
    const down = await get('/SG/times/03031');
    expect([down.status, ((await down.json()) as any).error.code]).toEqual([503, 'bus_down']);
    for (let i = 0; i < 79; i++) await get('/SG/times/03031');
    expect((await get('/SG/times/03031')).status).toBe(429);
  });
  it('counts afresh every minute', () => {
    let t = 0;
    const may = limiter(2, () => t);
    expect([may('a'), may('a'), may('a'), may('b')]).toEqual([true, true, false, true]);
    t = 60_000;
    expect(may('a')).toBe(true);
  });
});
