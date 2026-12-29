import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { releasePlans } from '../src/plans';
import { releaseRoads } from '../src/roads';
import { feedKeeper } from '../src/feedKeeper';
import { busSwitches } from '../src/switches';
import { everyPlace, type BusSwitches } from '@zia/shared';

function setup() {
  const w = { now: 1_000_000, asked: [] as string[], status: 200 };
  const keep = feedKeeper(async (url) => { w.asked.push(url); return new Response(w.status === 200 ? `${url}#${w.asked.length}` : 'no', { status: w.status }); }, () => w.now);
  const get = async (url: string) => { const f = await keep(url); return f && new TextDecoder().decode(f.bytes); };
  return { w, get };
}

describe('live feeds', () => {
  it('asks once for everyone, and again after half a minute', async () => {
    const { w, get } = setup();
    expect(await Promise.all([get('a'), get('a'), get('a')])).toEqual(['a#1', 'a#1', 'a#1']);
    w.now += 29_000;
    expect(await get('a')).toBe('a#1');
    w.now += 1_000;
    expect(await get('a')).toBe('a#2');
  });
  it('never asks more than 4 times a minute, and gives the last copy meanwhile', async () => {
    const { w, get } = setup();
    for (const u of ['a', 'b', 'c', 'd']) await get(u);
    expect(await get('e')).toBeNull();
    w.now += 40_000;
    expect(await get('a')).toBe('a#1');
    expect(w.asked).toHaveLength(4);
    w.now += 20_000;
    expect(await get('e')).toBe('e#5');
  });
  it('waits a minute when told to, and drops what is too old', async () => {
    const { w, get } = setup();
    await get('a');
    w.now += 30_000; w.status = 429;
    expect(await get('a')).toBe('a#1');
    w.now += 45_000;
    await get('a');
    expect(w.asked).toHaveLength(2);
    w.now += 5 * 60_000;
    expect(await get('a')).toBeNull();
  });
});

it('hands a feed only to signed-in people, and only feeds that exist', async () => {
  const app = createApp(() => ({
    db: { run: async (_u, _t, p) => [{ uid: p?.[0] ? '00000000-0000-4000-8000-000000000001' : null }] as never },
    mail: async () => undefined, pepper: 'p'.repeat(32),
    feed: async (cc, name) => (cc === 'MY' && name === 'mybas-johor' ? { bytes: new Uint8Array([10, 0]), at: 0 } : null),
  }));
  const get = (path: string, token?: string) => app.request('/api/v1/bus' + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect((await get('/MY/live/mybas-johor')).status).toBe(401);
  const res = await get('/MY/live/mybas-johor', 't');
  expect([res.status, res.headers.get('content-type'), new Uint8Array(await res.arrayBuffer())]).toEqual([200, 'application/x-protobuf', new Uint8Array([10, 0])]);
  expect((await get('/MY/live/other', 't')).status).toBe(503);
});

it('hands out timetables, fetching each file once', async () => {
  const [asked, shelf] = [[] as string[], new Map<string, Response>()];
  const plans = releasePlans({
    latestVersion: async (cc) => { asked.push(cc); return '2026.12.25-1'; },
    download: async (cc, v, f) => { asked.push(`${cc}/${v}/${f}`); const text = f === 'index.json' ? '{"areas":[{"name":"mybas-johor"}]}' : f === 'none.json' ? null : '{"format":1}'; return text === null ? null : { body: new Response(text).body!, size: text.length }; },
  }, (_k, _s, make) => make(), () => ({ match: async (k) => shelf.get(k)?.clone(), put: async (k, r) => void shelf.set(k, new Response(await r.text(), r)) }));
  const app = createApp(() => ({ db: { run: async () => [{ uid: '00000000-0000-4000-8000-000000000001' }] as never }, mail: async () => undefined, pepper: 'p'.repeat(32), plans }));
  const get = (path: string) => app.request('/api/v1/bus' + path, { headers: { authorization: 'Bearer plans' } });
  expect(await (await get('/MY/plan')).json()).toEqual({ version: '2026.12.25-1', areas: [{ name: 'mybas-johor' }] });
  for (let i = 0; i < 2; i++) expect(await (await get('/MY/plan/2026.12.25-1/mybas-johor.json')).json()).toEqual({ format: 1 });
  expect(asked.filter((a) => a === 'bus-MY/2026.12.25-1/mybas-johor.json')).toHaveLength(1);
  expect((await get('/MY/plan/2026.12.25-1/none.json')).status).toBe(503);
  expect((await get('/MY/plan/..%2F/x.json')).status).toBe(404);
  expect((await get('/FR/plan')).status).toBe(404);
  const train = (path: string) => app.request('/api/v1/trains' + path, { headers: { authorization: 'Bearer plans' } });
  expect(await (await train('/HK')).json()).toEqual({ version: '2026.12.25-1' });
  expect(await (await train('/HK/2026.12.25-1')).json()).toEqual({ format: 1 });
  expect(asked).toContain('trains-HK/2026.12.25-1/trains.json');
  expect([(await train('/HK/..%2F')).status, (await train('/GB')).status]).toEqual([404, 404]);
  const rails = (path: string) => app.request('/api/v1/rails' + path, { headers: { authorization: 'Bearer plans' } }); // one release for all countries
  expect(await (await rails('')).json()).toEqual({ version: '2026.12.25-1', countries: ['MYBAS-JOHOR'], timed: [], halls: [] });
  expect(await (await rails('/2026.12.25-1/FR')).json()).toEqual({ format: 1 });
  await rails('/2026.12.25-1/FR-times'); await rails('/2026.12.25-1/HK-halls');
  expect(asked).toEqual(expect.arrayContaining(['rails', 'rails/2026.12.25-1/index.json', 'rails/2026.12.25-1/fr.json', 'rails/2026.12.25-1/fr-times.json', 'rails/2026.12.25-1/hk-halls.json']));
  expect([(await rails('/2026.12.25-1/fr')).status, (await rails('/2026.12.25-1/FR-other')).status, (await rails('/new/FR')).status]).toEqual([404, 404, 404]);
});

describe('places an admin turned off', () => {
  let off: BusSwitches = {};
  const app = createApp(() => ({
    db: { run: async () => [{ uid: '00000000-0000-4000-8000-000000000001' }] as never }, mail: async () => undefined, pepper: 'p'.repeat(32), switches: async () => off,
    plans: { index: async () => ({ version: '2026.12.25-1', areas: [{ name: 'mybas-johor' }, { name: 'mybas-melaka' }] }), file: async () => new Response('{}') },
    feed: async () => ({ bytes: new Uint8Array([1]) }) as never, bus: { SG: { lines: async () => [] }, GB: { lines: async () => [] } },
  }));
  const get = (path: string) => app.request('/api/v1/bus' + path, { headers: { authorization: 'Bearer switches' } });
  const code = async (path: string) => { const r = await get(path); return r.status === 200 ? 200 : ((await r.json()) as any).error.code; };
  it('hands out nothing of a state that is off, and says why', async () => {
    off = { 'MY.johor': 'timetable' };
    expect(await (await get('/MY/plan')).json()).toEqual({ version: '2026.12.25-1', areas: [{ name: 'mybas-johor', off: { place: 'Johor', why: 'timetable' } }, { name: 'mybas-melaka' }] });
    for (const [area, says] of [['mybas-johor', 'bus_paused'], ['mybas-melaka', 200]] as const) {
      expect(await code(`/MY/plan/2026.12.25-1/${area}.json`)).toBe(says);
      expect(await code(`/MY/live/${area}`)).toBe(says);
    }
    expect(await (await get('/MY/off')).json()).toEqual({ off: null });
    expect(((await (await get('/MY/live/mybas-johor')).json()) as any).error.message).toBe('No bus times in Johor right now. The timetable is being fixed.');
  });
  it('turns off a country, and one whose only city is off', async () => {
    off = { MY: 'off', SG: 'service', 'GB.england': 'off' };
    expect(await code('/MY/live/mybas-melaka')).toBe('bus_paused');
    expect(await code('/SG/times/03031')).toBe('bus_paused');
    expect(await code('/SG/stops/0')).toBe('bus_paused');
    expect(await code('/GB/times/490015832E')).toBe('bus_paused');
    expect(await (await get('/GB/off')).json()).toEqual({ off: { place: 'England', why: 'off' } });
    off = {};
    expect(await code('/SG/times/03031')).toBe(200);
  });
  it('knows a place for every timetable there is', () => {
    const known = everyPlace().flatMap((p) => p.areas ?? []);
    for (const area of ['rapid-bus-kl', 'rapid-bus-mrtfeeder', 'rapid-bus-penang', ...['kangar', 'alor-setar', 'kota-bharu', 'kuala-terengganu', 'ipoh', 'seremban-a', 'seremban-b', 'melaka', 'johor', 'kuching'].map((k) => `mybas-${k}`), 'gb', 'tw']) expect(known).toContain(area); // zia-maps: bus/feeds.json
  });
  it('keeps what it knew while the database is away', async () => {
    let down = false;
    const ask = busSwitches({ run: async () => { if (down) throw new Error('away'); return [{ place: 'SG', why: 'off' }] as never; } }, (_k, _s, make) => make());
    await ask();
    down = true;
    expect(await ask()).toEqual({ SG: 'off' });
  });
});

it('hands out the roads of an area, each file cut from the pack where the manifest says', async () => {
  const [asked, shelf] = [[] as string[], new Map<string, Response>()];
  const tile = 'sg_roads_2_526735.gph.gz';
  const manifest = JSON.stringify({ format: 1, archives: [{ file: tile, pack: 'sg_1.pack', offset: 3, bytes: 4 }, { file: 'secrets.txt', pack: 'sg_1.pack', offset: 0, bytes: 3 }] });
  const roads = releaseRoads({
    latestVersion: async (cc) => { asked.push(cc); return '2026.12.25-3'; },
    download: async (cc, v, f, r) => { asked.push(`${cc}/${v}/${f}`); const text = f === 'manifest.json' ? manifest : f === 'sg_1.pack' ? 'xxxROADyyy'.slice(r!.offset, r!.offset + r!.bytes) : null; return text === null ? null : { body: new Response(text).body!, size: text.length }; },
  }, (_k, _s, make) => make(), () => ({ match: async (k) => shelf.get(k)?.clone(), put: async (k, r) => void shelf.set(k, new Response(await r.text(), r)) }));
  let user: string | null = '00000000-0000-4000-8000-000000000001';
  const app = createApp(() => ({ db: { run: async () => [{ uid: user }] as never }, mail: async () => undefined, pepper: 'p'.repeat(32), roads }));
  const get = (path: string) => app.request('/api/v1/roads' + path, { headers: { authorization: 'Bearer roads' } });
  expect(await (await get('/SG')).json()).toEqual({ version: '2026.12.25-3' });
  for (let i = 0; i < 2; i++) expect(await (await get(`/SG/2026.12.25-3/${tile}`)).text()).toBe('ROAD');
  expect(asked).toEqual(['roads-SG', 'roads-SG/2026.12.25-3/manifest.json', 'roads-SG/2026.12.25-3/sg_1.pack']);
  expect((await get('/SG/2026.12.25-3/sg_1.pack')).status).toBe(404);
  expect((await get('/SG/2026.12.25-3/secrets.txt')).status).toBe(404);
  expect((await get('/SG/2026.12.25-3/sg_roads_2_1.gph.gz')).status).toBe(503);
  expect((await get('/FR')).status).toBe(404);
  user = null;
  expect((await get('/SG')).status).toBe(401);
});
