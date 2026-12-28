import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb, signIn as dbSignIn } from '../../../db/test/helpers';
import { createApp, type Maps } from '../src/app';
import type { Db } from '../src/db';
import { FILE, githubSource, readManifest, type MapFile } from '../src/maps';

const testDb = (pg: PGlite): Db => ({
  run: (userId, text, params = []) =>
    pg.transaction(async (tx) => {
      await tx.query('set local role app_user');
      await tx.query("select set_config('app.user_id', $1, true)", [userId ?? '']);
      return (await tx.query(text, params)).rows as never;
    }),
});

// A release as zia-maps writes it: the archives laid end to end in one pack, and a manifest saying where.
function release(cc: string, archives: Record<string, string>, extra: Record<string, string> = {}) {
  let pack = '';
  const list = Object.entries(archives).map(([name, body]) => {
    const a = { file: name, pack: `${cc}_1.pack`, offset: pack.length, bytes: body.length };
    pack += body;
    return a;
  });
  return { 'manifest.json': JSON.stringify({ format: 4, archives: list }), [`${cc}_1.pack`]: pack, ...extra };
}

const file = (s: string): MapFile => ({ body: new Response(s).body!, size: new TextEncoder().encode(s).length });

// in-memory R2 and GitHub
function fakes(limitBytes = 1000) {
  const r2 = new Map<string, string>();
  const releases: Record<string, Record<string, string>> = {}; // "SG@version" -> files
  const calls = { latest: 0, download: 0 };
  const maps: Maps = {
    limitBytes,
    store: {
      async get(k) {
        const v = r2.get(k);
        return v === undefined ? null : file(v);
      },
      async part() { return null; }, // single tiles: trips.test.ts
      async put(k, f) {
        r2.set(k, await new Response(f.body).text());
      },
      async delete(keys) {
        for (const k of keys) r2.delete(k);
      },
      async deletePrefix(p) {
        for (const k of [...r2.keys()]) if (k.startsWith(p)) r2.delete(k);
      },
    },
    source: {
      async latestVersion(cc) {
        calls.latest++;
        const vs = Object.keys(releases).filter((k) => k.startsWith(cc + '@')).map((k) => k.split('@')[1]!);
        return vs.sort().at(-1) ?? null;
      },
      async download(cc, v, name, range) {
        calls.download++;
        const s = releases[`${cc}@${v}`]?.[name];
        return s === undefined ? null : file(range ? s.slice(range.offset, range.offset + range.bytes) : s);
      },
    },
  };
  return { r2, releases, calls, maps };
}

let pg: PGlite;
let f: ReturnType<typeof fakes>;
let app: ReturnType<typeof createApp>;
let token: string;

async function call(path: string, auth = true) {
  const res = await app.request('/api/v1' + path, { headers: auth ? { authorization: `Bearer ${token}` } : {} });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, res, body: type.includes('json') ? ((await res.json()) as any) : await res.text() };
}

beforeEach(async () => {
  pg = await freshDb();
  f = fakes();
  const sent: Record<string, string> = {};
  app = createApp(() => ({ db: testDb(pg), pepper: 'p'.repeat(32), mail: async (to, code) => void (sent[to] = code), maps: f.maps }));
  const h = { 'content-type': 'application/json', 'x-zia-csrf': '1' };
  await app.request('/api/v1/auth/start', { method: 'POST', headers: h, body: JSON.stringify({ email: 'mum@example.com' }) });
  const r = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { ...h, 'x-zia-client': 'native' },
    body: JSON.stringify({ email: 'mum@example.com', code: sent['mum@example.com'] }),
  });
  token = ((await r.json()) as any).token;
});

describe('map packs', () => {
  it('needs a session', async () => {
    expect((await call('/maps/SG', false)).status).toBe(401);
  });

  it('finds the newest version, copies a file into R2 once, then serves it from R2', async () => {
    f.releases['SG@2026.12.03-7'] = release('sg', { 'sg_street_8_0_0.zip': 'ZIPDATA', 'sg_street_8_1_0.zip': 'OTHER' });
    const v = await call('/maps/SG');
    expect(v.body).toEqual({ country: 'SG', version: '2026.12.03-7' });

    const a = await call('/maps/SG/2026.12.03-7/sg_street_8_0_0.zip');
    expect(a.status).toBe(200);
    expect(a.body).toBe('ZIPDATA');
    expect(a.res.headers.get('content-type')).toBe('application/zip');
    expect(a.res.headers.get('cache-control')).toContain('immutable');
    expect(f.r2.get('packs/SG/2026.12.03-7/sg_street_8_0_0.zip')).toBe('ZIPDATA');

    await call('/maps/SG/2026.12.03-7/sg_street_8_0_0.zip');
    expect(f.calls.download).toBe(2); // the manifest (to find the archive) and the archive; second time straight from R2
    const rows = await pg.query<{ file: string; bytes: string }>(`select file, bytes from app.map_files`).then((r) => r.rows);
    expect(rows.map((r) => [r.file, Number(r.bytes)])).toEqual([['sg_street_8_0_0.zip', 7]]);
  });

  it('serves a state of the United States, and no other made-up codes', async () => {
    f.releases['US-NY@2026.12.24-320'] = release('us-ny', { 'us-ny_street_8_0_0.zip': 'NEWYORK' });
    expect((await call('/maps/US-NY')).body).toEqual({ country: 'US-NY', version: '2026.12.24-320' });
    expect((await call('/maps/US-NY/2026.12.24-320/us-ny_street_8_0_0.zip')).body).toBe('NEWYORK');
    for (const bad of ['us-ny', 'US-NYC', 'SG-01', 'US-', 'US-N1']) expect((await call(`/maps/${bad}`)).status).toBe(404);
  });

  it('asks GitHub at most every 6 hours', async () => {
    f.releases['SG@2026.12.03-7'] = {};
    await call('/maps/SG');
    await call('/maps/SG');
    expect(f.calls.latest).toBe(1);
  });

  it('moves to a new build and deletes the old one from R2', async () => {
    f.releases['SG@2026.11.03-1'] = { 'manifest.json': '{"v":"old"}' };
    await call('/maps/SG');
    await call('/maps/SG/2026.11.03-1/manifest.json');
    f.releases['SG@2026.12.03-2'] = { 'manifest.json': '{"v":"new"}' };
    await pg.query(`update app.map_packs set checked_at = now() - interval '7 hours'`);
    expect((await call('/maps/SG')).body.version).toBe('2026.12.03-2');
    expect([...f.r2.keys()].some((k) => k.includes('2026.11.03-1'))).toBe(false);
    expect((await pg.query(`select 1 from app.map_files`)).rows).toEqual([]);
    expect((await call('/maps/SG/2026.11.03-1/manifest.json')).body.error.code).toBe('old_version');
  });

  it('drops the least recently served files, from any country, when R2 is over the limit', async () => {
    f = fakes(20);
    app = createApp(() => ({ db: testDb(pg), pepper: 'p'.repeat(32), mail: async () => {}, maps: f.maps }));
    f.releases['MY@2026.12.03-1'] = release('my', { 'my_area_8_0_0.zip': '12345678' });
    f.releases['SG@2026.12.03-1'] = release('sg', { 'sg_area_8_0_0.zip': 'abcdefgh', 'sg_area_8_1_0.zip': 'ijklmnop' });
    await call('/maps/MY');
    await call('/maps/SG');
    await call('/maps/SG/2026.12.03-1/sg_area_8_0_0.zip');
    await call('/maps/MY/2026.12.03-1/my_area_8_0_0.zip');
    await pg.query(`update app.map_files set last_used = now() - interval '2 days' where file = 'sg_area_8_0_0.zip'`);
    await pg.query(`update app.map_files set last_used = now() - interval '1 day' where file = 'my_area_8_0_0.zip'`);
    // a hit on the old SG file marks it used again: now MY is the oldest
    await call('/maps/SG/2026.12.03-1/sg_area_8_0_0.zip');
    await call('/maps/SG/2026.12.03-1/sg_area_8_1_0.zip'); // 24 bytes > 20: one file must go
    expect([...f.r2.keys()].sort()).toEqual(['packs/SG/2026.12.03-1/sg_area_8_0_0.zip', 'packs/SG/2026.12.03-1/sg_area_8_1_0.zip']);
    expect((await pg.query(`select file from app.map_files order by file`)).rows.map((r: any) => r.file)).toEqual([
      'sg_area_8_0_0.zip', 'sg_area_8_1_0.zip',
    ]);
    // MY comes back from GitHub when someone needs it again
    expect((await call('/maps/MY/2026.12.03-1/my_area_8_0_0.zip')).body).toBe('12345678');
  });

  it('never evicts the file it just copied in, even when it alone is over the limit', async () => {
    f = fakes(4);
    app = createApp(() => ({ db: testDb(pg), pepper: 'p'.repeat(32), mail: async () => {}, maps: f.maps }));
    f.releases['SG@2026.12.03-1'] = release('sg', { 'sg_area_8_0_0.zip': 'abcdefgh' });
    await call('/maps/SG');
    expect((await call('/maps/SG/2026.12.03-1/sg_area_8_0_0.zip')).body).toBe('abcdefgh');
    expect([...f.r2.keys()]).toEqual(['packs/SG/2026.12.03-1/sg_area_8_0_0.zip']);
  });

  it('rejects bad names, old versions and unknown countries', async () => {
    f.releases['SG@2026.12.03-1'] = { 'manifest.json': 'x' };
    await call('/maps/SG');
    for (const p of ['/maps/sg', '/maps/SGP', '/maps/SG/2026.12.03-1/..%2Fsecret', '/maps/SG/2026.12.03-1/other.txt', '/maps/SG/latest/manifest.json']) {
      expect((await call(p)).status, p).toBe(404);
    }
    expect((await call('/maps/SG/2026.12.02-9/manifest.json')).body.error.code).toBe('old_version');
    expect((await call('/maps/JP')).body.error.code).toBe('no_map');
    expect((await call('/maps/SG/2026.12.03-1/sg_area_8_9_9.zip')).status).toBe(404);
  });

  it('keeps serving the known version when GitHub is down', async () => {
    f.releases['SG@2026.12.03-1'] = {};
    await call('/maps/SG');
    await pg.query(`update app.map_packs set checked_at = now() - interval '7 hours'`);
    f.maps.source.latestVersion = async () => {
      throw new Error('down');
    };
    expect((await call('/maps/SG')).body.version).toBe('2026.12.03-1');
  });

  it('map functions refuse callers who are not signed in', async () => {
    const run = (sql: string) =>
      pg.transaction(async (tx) => {
        await tx.query('set local role app_user');
        return tx.query(sql);
      });
    await expect(run(`select app.map_pack_set_version('SG', '2026.12.03-1')`)).rejects.toThrow('not_signed_in');
    await expect(run(`select * from app.map_packs`)).rejects.toThrow(/permission denied/);
    await expect(run(`select * from app.map_files`)).rejects.toThrow(/permission denied/);
    await expect(run(`select app.map_file_evict(0, 'SG', 'x', 'y')`)).rejects.toThrow('not_signed_in');
    const u = await dbSignIn(pg, 'kid@example.com');
    await expect(
      pg.transaction(async (tx) => {
        await tx.query('set local role app_user');
        await tx.query(`select set_config('app.user_id', $1, true)`, [u.id]);
        return tx.query(`delete from app.map_files`);
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('githubSource', () => {
  it('picks the newest tag for the country and downloads whole files or byte ranges', async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: new Headers(init?.headers).get('authorization') });
      if (url.endsWith('/git/matching-refs/tags/sg-'))
        return Response.json(['sg-2026.11.03-9', 'sg-2026.12.03-2', 'sg-2026.12.03-10', 'sg-2026.12.03-10-r2'].map((t) => ({ ref: `refs/tags/${t}` })));
      const files: Record<string, string> = {
        'https://github.com/sxingxian/zia-maps/releases/download/sg-2026.12.03-10/manifest.json': 'abc',
        'https://github.com/sxingxian/zia-maps/releases/download/sg-2026.12.03-10/sg_1.pack': 'aaazipzipbbb',
      };
      if (!(url in files)) return new Response('no', { status: 404 });
      const range = new Headers(init?.headers).get('range');
      if (!range || url.endsWith('/manifest.json')) return new Response(files[url], { headers: { 'content-length': String(files[url]!.length) } });
      const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range)!;
      const part = files[url]!.slice(Number(from), Number(to) + 1);
      return new Response(part, { status: 206, headers: { 'content-length': String(part.length) } });
    }) as typeof fetch;
    const g = githubSource('sxingxian/zia-maps', (ask) => ask('tok'), fake);
    expect(await g.latestVersion('SG')).toBe('2026.12.03-10');
    const d = await g.download('SG', '2026.12.03-10', 'manifest.json');
    expect([await new Response(d!.body).text(), d!.size]).toEqual(['abc', 3]);
    const z = await g.download('SG', '2026.12.03-10', 'sg_1.pack', { offset: 3, bytes: 6 });
    expect([await new Response(z!.body).text(), z!.size]).toEqual(['zipzip', 6]);
    // a server that ignores Range (200 with the whole file) is refused, not cached
    await expect(g.download('SG', '2026.12.03-10', 'manifest.json', { offset: 0, bytes: 1 })).rejects.toThrow('github download 200');
    expect(await g.download('SG', '2026.12.03-10', 'nope.zip')).toBeNull();
    // the token goes to the API only, never to the download address
    expect(seen.filter((s) => s.auth).map((s) => s.url)).toEqual(['https://api.github.com/repos/sxingxian/zia-maps/git/matching-refs/tags/sg-']);
  });

  it('accepts only archive names the packer writes', () => {
    for (const ok of ['manifest.json', 'manifest.sig', 'id_street_8_-311_-104.zip', 'sg_island_256_0_0.zip']) expect(FILE.test(ok), ok).toBe(true);
    for (const bad of ['sg_street_0_0.zip', 'sg_street_8_0_0_r1.zip', 'sg_street_8_0_0.zip.x', '../manifest.json', 'SG_street_8_0_0.zip', 'sg_1.pack'])
      expect(FILE.test(bad), bad).toBe(false);
  });

  it('finds only well-formed archives in a format 4 manifest, without reading all of it', () => {
    const m = (format: number) => JSON.stringify({ format, origin_lonlat: [103.8, 1.3], packs: [{ file: 'sg_1.pack', bytes: 9 }], archives: [
      { file: 'sg_area_8_0_0.zip', block: [0, 0], pack: 'sg_1.pack', offset: 0, bytes: 10 },
      { file: 'manifest.json', pack: 'sg_1.pack', offset: 0, bytes: 10 }, // not an archive
      { file: 'sg_area_8_1_0.zip', pack: '../x', offset: 0, bytes: 10 }, // not a pack
      { file: 'sg_area_8_2_0.zip', pack: 'sg_1.pack', offset: -1, bytes: 10 },
      { file: 'sg_area_8_3_0.zip', pack: 'sg_1.pack', offset: 0, bytes: 1e12 }, // far too big
    ], lods: { area: { tile: 2_000 } }, flat: { archives: [{ file: 'sg_area_8_4_0.zip', pack: 'sg_1.pack', offset: 0, bytes: 10 }, { file: 'sg_near_1_3229_2032.zip', pack: 'sg_2.pack', offset: 7, bytes: 3 }] } });
    const { find, origin, tile } = readManifest(m(4));
    expect([origin, tile]).toEqual([[103.8, 1.3], { island: 0, area: 2_000 }]);
    expect(find('sg_area_8_0_0.zip')).toEqual({ pack: 'sg_1.pack', offset: 0, bytes: 10 });
    expect(find('sg_near_1_3229_2032.zip')).toEqual({ pack: 'sg_2.pack', offset: 7, bytes: 3 }); // the 2D map
    for (const bad of ['manifest.json', 'sg_near_1_1_1.zip', 'sg_1.pack', 'sg_area_8_9_9.zip', ...[1, 2, 3, 4].map((i) => `sg_area_8_${i}_0.zip`)]) expect(find(bad), bad).toBeUndefined();
    expect(readManifest(m(3)).find('sg_area_8_0_0.zip')).toBeUndefined();
    expect(readManifest('<html>').find('sg_area_8_0_0.zip')).toBeUndefined();
  });
});
