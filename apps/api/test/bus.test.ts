import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { limiter, ltaSource, type Keep } from '../src/bus';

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
      { at: Date.UTC(2026, 11, 24, 8, 12), live: true, load: 'seats', place: { lat: 1.2874, lon: 103.8478 } },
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
      asked.push(String(u).split('?')[1]!);
      return Response.json({ value: asked.length === 1 ? [call('14', 1, '00001'), call('14', 1, '00002')] : [call('14', 1, '00003'), call('14', 2, '00003')] });
    });
    expect(await lta.routes(3)).toEqual([{ no: '14', dir: 1, stops: ['00001', '00002', '00003'] }, { no: '14', dir: 2, stops: ['00003'] }]);
    expect(asked).toEqual(['$skip=3000', '$skip=3500']);
  });
  it('says nothing about the stop or the key when it fails', async () => {
    const lta = ltaSource((ask) => ask('secret'), straight, async () => new Response('no', { status: 500 }));
    await expect(lta.lines('03031')).rejects.toThrow(/^lta 500$/);
  });
});

describe('bus routes', () => {
  const setup = (on = true) => {
    const seen = { sessions: 0, stops: [] as string[], fail: false };
    const app = createApp(() => ({
      db: { run: async (_u, _t, p) => { seen.sessions++; return [{ uid: p?.[0] ? '00000000-0000-4000-8000-000000000001' : null }] as never; } },
      mail: async () => undefined, pepper: 'p'.repeat(32),
      bus: on ? { SG: { stops: async () => [], routes: async () => [], lines: async (k) => { if (seen.fail) throw new Error('lta 500'); seen.stops.push(k); return []; } } } : {},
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
