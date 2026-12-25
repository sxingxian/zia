import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { feedKeeper } from '../src/feedKeeper';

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
