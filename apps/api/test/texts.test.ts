// The published privacy policy and terms: from the database through the API to the website's Worker (apps/landing/src/worker.ts)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse } from 'miniflare';
import { freshDb } from '../../../db/test/helpers';
import { createApp } from '../src/app';
import type { Db } from '../src/db';
import { siteTexts, textNews } from '../src/texts';

let pg: PGlite, mf: Miniflare, away = false;
const db: Db = { run: (_, text, params = []) => { if (away) throw new Error('away'); return pg.transaction(async (tx) => { await tx.query('set local role app_user'); return (await tx.query(text, params)).rows as never; }); } };
let texts = siteTexts(db, async (_key, _seconds, make) => make());
const app = createApp(() => ({ db, mail: async () => {}, pepper: 'p'.repeat(32), texts: (n) => texts(n), textNews: textNews(db, async (_key, _seconds, make) => make()) }));
const DRAFT = '<html><head><meta name="robots" content="noindex"></head><body><a href="/">Zia</a><article id="text"><p>our draft</p></article></body></html>';

beforeAll(async () => {
  pg = await freshDb();
  const out = await build({ entryPoints: [new URL('../../landing/src/worker.ts', import.meta.url).pathname], bundle: true, write: false, format: 'esm' });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: out.outputFiles[0]!.text, compatibilityDate: '2026-12-01',
    serviceBindings: {
      APP: async (req: { url: string }) => { const r = await app.request(req.url); return new MfResponse(await r.text(), { status: r.status }); },
      ASSETS: (req: { url: string }) => (/\/(privacy|terms)\/$/.test(req.url) ? new MfResponse(DRAFT, { headers: { 'content-type': 'text/html', etag: '"draft"', 'content-security-policy': "default-src 'self'" } }) : new MfResponse('file', { status: 404 })),
    },
  }));
  await mf.ready;
}, 60_000);
afterAll(() => mf.dispose());
const page = async (path: string) => { const r = await mf.dispatchFetch(`https://zia.midnightpoetry.studio${path}`); return { status: r.status, headers: r.headers, text: await r.text() }; };
const publish = (n: number, text: string, ahead: number) => pg.query(`insert into app.text_versions (name, n, text, base, starts) values ('privacy', $1, $2, '', (now() at time zone 'Asia/Singapore')::date + $3::int)`, [n, text, ahead]);

describe('the texts on the website', () => {
  it('are our draft until one is published', async () => {
    const r = await page('/privacy');
    expect([r.status, r.text]).toEqual([200, DRAFT]);
  });
  it('are what was published, in the same frame, with what is announced', async () => {
    await publish(1, 'Hello **you**', 0);
    await publish(2, 'Hello all', 9);
    const r = await page('/privacy');
    for (const says of ['Hello <strong>you</strong>', 'A new version applies from', '<a href="/">Zia</a>']) expect(r.text).toContain(says);
    for (const not of ['our draft', 'noindex', 'Hello all']) expect(r.text).not.toContain(not);
    expect([r.headers.get('content-security-policy'), r.headers.get('etag'), r.headers.get('cache-control')]).toEqual(["default-src 'self'", null, 'public, max-age=300']);
    expect((await page('/privacy/?next')).text).toContain('Hello all');
    expect((await page('/terms')).text).toBe(DRAFT);
  });
  it('stay as they were when the database is away, and never fall back to the draft', async () => {
    away = true;
    expect((await page('/privacy')).text).toContain('Hello <strong>you');
    texts = siteTexts(db, async (_key, _seconds, make) => make()); // a new copy of the Worker, which knows nothing
    const r = await page('/privacy');
    expect([r.status, r.headers.get('cache-control')]).toEqual([503, 'no-store']);
    expect(r.text).toContain('Please try again');
    expect(r.text).not.toContain('our draft');
    away = false;
  });
  it('are told to the app without a sign-in', async () => {
    await pg.query("update app.text_versions set news = 'We added polls.' where n = 2");
    expect(await (await app.request('/api/v1/texts')).json()).toEqual({ news: [{ name: 'privacy', n: 2, starts: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), now: false, news: 'We added polls.' }] });
  });
  it('knows only the two', async () => {
    expect((await app.request('/api/v1/texts/other')).status).toBe(404);
    expect((await page('/other')).status).toBe(404);
  });
});
