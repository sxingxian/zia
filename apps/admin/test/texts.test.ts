import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import type { Db } from '@zia/api/src/db';
import { problems, publicPage, render } from '@zia/shared/texts';
import { privacy } from '@zia/shared/texts/privacy';
import { terms } from '@zia/shared/texts/terms';
import { freshDb } from '../../../db/test/helpers';
import { createAdmin } from '../src/app';
import { changed, today } from '../src/texts';

const SITE = 'https://zia.midnightpoetry.studio';
let pg: PGlite, app: ReturnType<typeof createAdmin>;
beforeEach(async () => {
  pg = await freshDb();
  const db: Db = { run: (_, text, params = []) => pg.transaction(async (tx) => { await tx.query('set local role app_admin'); return (await tx.query(text, params)).rows as never; }) };
  app = createAdmin(() => ({ db, rooms: {} as never, secret: '', tryKey: async () => 'works' }), {});
});
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {}, access: { aud: 'a', getIdentity: async () => ({ email: 'admin@example.com' }) } } as never;
const text = async (path: string) => (await app.request(SITE + path, {}, {}, ctx)).text();
const send = (path: string, body: Record<string, string> = {}, origin = SITE) => app.request(SITE + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }, {}, ctx);
const ready = privacy.replace('[email address to be added]', 'hello@example.com');
const mark = async (path = '/admin/texts/privacy/check') => /name="mark" value="(\w+)"/.exec(await text(path))?.[1] ?? '';

describe('writing', () => {
  it('knows its few signs', () => {
    expect(render('Hi **you**\n\n## A & B {#ab}\n- one\n- [two](/terms#plus)\n\nWrite to a.b@c.co.\n### Small')).toBe(
      '<p class="lead">Hi <strong>you</strong></p>\n<h2 id="ab">A &#38; B</h2>\n<ul>\n<li>one</li>\n<li><a href="/terms#plus">two</a></li>\n</ul>\n<p>Write to <a href="mailto:a.b@c.co">a.b@c.co</a>.</p>\n<h3>Small</h3>');
  });
  it('lets nothing act', () => {
    const t = render('<script>x</script> [a](javascript:alert(1)) [b](//evil.example) [c](/\\evil.example) [d](https://x"onclick=y) [e](data:text/html,x)\n## <b>{#"x}');
    expect(t).not.toMatch(/<(?!\/?(p|h2)\b)/);
    expect(problems('[a](javascript:x) [b](https://ok.example) [name to be added]')).toEqual(['Put in what is missing: [name to be added]', 'This link goes nowhere: [a](javascript:x). It has to start with https:// or /']);
  });
  it('is quick with anything', () => {
    const at = performance.now();
    for (const s of ['[', 'a', '*', '**', '[a](', 'a@', '#', '- ']) render(s.repeat(60_000 / s.length));
    expect(performance.now() - at).toBeLessThan(500);
  });
  it('has our own two texts ready, but for the address', () => {
    for (const t of [privacy, terms]) expect(problems(t)).toEqual(['Put in what is missing: [email address to be added]']);
    expect(render(privacy)).toContain('<h2 id="delete">');
    expect(render(privacy + terms)).not.toMatch(/\*\*|\]\(|\{#/);
  });
  it('shows only the lines that changed', () => {
    expect(changed('a b c\nsame\nx', 'a d c\nsame\nx\nnew one')).toEqual([
      [{ how: '', says: 'a ' }, { how: 'del', says: 'b' }, { how: 'ins', says: 'd' }, { how: '', says: ' c' }], [{ how: 'ins', says: 'new one' }]]);
    expect(changed(privacy, terms.toUpperCase())).toBeNull();
  });
  it('announces what is not in force yet', () => {
    const [now, next] = [{ text: 'old', starts: '2027-01-01', now: true }, { text: 'new', starts: '2027-02-01', now: false }];
    expect(publicPage('terms', [])).toBeNull();
    expect(publicPage('terms', [next, now])).toMatch(/A new version applies from 1 February 2027[^]*In force from 1 January 2027[^]*old/);
    expect(publicPage('terms', [next, now], true)).toMatch(/applies from 1 February 2027[^]*new/);
    expect(publicPage('terms', [next])).toMatch(/This version applies from 1 February 2027[^]*new/);
  });
});

describe('the pages', () => {
  it('starts from our draft and will not publish it with gaps', async () => {
    expect(await text('/admin/texts')).toContain('The website shows our draft.');
    expect(await text('/admin/texts/privacy')).toContain('## Your location');
    expect((await send('/admin/texts/privacy', { text: privacy })).headers.get('location')).toBe('/admin/texts/privacy/check');
    const t = await text('/admin/texts/privacy/check');
    expect(t).toContain('Put in what is missing');
    expect(t).not.toContain('name="mark"');
    const { rows } = await pg.query<any>('select md5(text) m from app.text_drafts');
    expect((await send('/admin/texts/privacy/publish', { mark: rows[0].m, starts: today() })).status).toBe(422);
    expect(await text('/admin/texts')).toContain('Nothing is published yet');
  });
  it('checks, publishes and keeps every version', async () => {
    await send('/admin/texts/privacy', { text: ready.replaceAll('\n', '\r\n') });
    expect(await text('/admin/texts/privacy/check')).toMatch(/<ins>hello/);
    const first = await mark();
    expect(await text('/admin/texts/privacy/check')).not.toContain('name="news"'); // nobody has agreed to anything yet
    expect((await send('/admin/texts/privacy/publish', { mark: first, starts: '2020-01-01' })).status).toBe(422);
    expect((await send('/admin/texts/privacy/publish', { mark: first, starts: today() }, 'https://evil.example')).status).toBe(403);
    expect((await send('/admin/texts/privacy/publish', { mark: first, starts: today() })).headers.get('location')).toBe('/admin/texts?published=privacy');
    await send('/admin/texts/privacy', { text: ready + '\n\nAnd more.' });
    expect((await send('/admin/texts/privacy/publish', { mark: await mark(), starts: today(), news: 'x'.repeat(401) })).status).toBe(422);
    const wrong = await (await send('/admin/texts/privacy/publish', { mark: await mark(), starts: 'soon', news: 'We added <polls>.' })).text();
    expect(wrong).toContain('We added &lt;polls&gt;.'); // what was typed stays
    await send('/admin/texts/privacy/publish', { mark: await mark(), starts: today(Date.now(), 30), news: 'We added <polls>.' });
    expect(await text('/admin/texts/privacy/2')).toContain('We added &lt;polls&gt;.');
    const t = await text('/admin/texts');
    for (const says of ['In force since', 'A new version applies from', 'Privacy policy, version 1', 'Privacy policy, version 2']) expect(t).toContain(says);
    expect(await text('/admin/texts/privacy/1')).not.toContain('And more.');
    expect(await text('/admin/texts/privacy/2')).toContain('And more.');
    expect((await app.request(`${SITE}/admin/texts/privacy/3`, {}, {}, ctx)).status).toBe(404);
    expect(await text('/admin/history')).toContain('Privacy policy: new version published');
  });
  it('does not publish what was changed after the check', async () => {
    await send('/admin/texts/terms', { text: 'One' });
    const old = await mark('/admin/texts/terms/check');
    await send('/admin/texts/terms', { text: 'Two' });
    const r = await send('/admin/texts/terms/publish', { mark: old, starts: today() });
    expect([r.status, await r.text()]).toEqual([422, expect.stringContaining('changed in the meantime')]);
    await send('/admin/texts/terms/drop');
    expect(await text('/admin/texts/terms')).toContain('## Who may use Zia');
  });
  it('says when our own wording changed since', async () => {
    await send('/admin/texts/terms', { text: 'One' });
    await send('/admin/texts/terms/publish', { mark: await mark('/admin/texts/terms/check'), starts: today() });
    expect(await text('/admin/texts/terms')).not.toContain('Zia has changed');
    await pg.query("update app.text_versions set base = replace(base, 'up to 10', 'up to 5')");
    expect(await text('/admin/texts/terms')).toMatch(/Zia has changed[^]*<del>5<\/del><ins>10<\/ins>/);
  });
  it('shows what was typed as text, and knows only the two', async () => {
    await send('/admin/texts/terms', { text: '</textarea><script>x</script>' });
    for (const p of ['', '/check']) expect(await text(`/admin/texts/terms${p}`)).not.toContain('<script');
    expect((await send('/admin/texts/terms', { text: 'x'.repeat(60_001) })).status).toBe(422);
    for (const p of ['other', 'constructor', 'other/check', 'constructor/1']) expect((await app.request(`${SITE}/admin/texts/${p}`, {}, {}, ctx)).status, p).toBe(404);
    expect((await send('/admin/texts/other', { text: 'x' })).status).toBe(404);
  });
});
