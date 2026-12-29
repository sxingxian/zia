// The privacy policy and the terms (0025_texts.sql): write, check what changes, publish from a chosen day.
// Every published version stays. Our own wording is in packages/shared/src/texts/.
import type { Hono } from 'hono';
import { html, raw } from 'hono/html';
import { diffWordsWithSpace } from 'diff';
import type { Db } from '@zia/api/src/db';
import { draftPage, isText, longDay, NEWS_MOST, problems, publicPage, TEXT_MOST, TEXTS, type TextName } from '@zia/shared/texts';
import { privacy } from '@zia/shared/texts/privacy';
import { terms } from '@zia/shared/texts/terms';
import { day, type Env, type Html, type Page } from './app';

const OURS: Record<TextName, string> = { privacy, terms };
const NAMES = Object.keys(TEXTS) as TextName[];
type Version = { name: TextName; n: number; starts: string; at: string | Date };
type Full = Version & { text: string; base: string; news: string | null };
type Draft = { name: TextName; text: string; mark: string };

export const today = (now = Date.now(), ahead = 0) => new Date(now + 8 * 3_600_000 + ahead * 86_400_000).toISOString().slice(0, 10); // Singapore
const clean = (s: string) => s.replace(/\r\n?/g, '\n').trim();

/** The lines in which something changed, with what went and what came. Null: too much to show word by word. */
export function changed(old: string, text: string): { how: '' | 'ins' | 'del'; says: string }[][] | null {
  const parts = diffWordsWithSpace(old, text, { maxEditLength: 800 }); // so that it stays well within the 10 ms of a request
  if (!parts) return null;
  const lines: { how: '' | 'ins' | 'del'; says: string }[][] = [[]];
  for (const p of parts) p.value.split('\n').forEach((says, i) => {
    if (i) lines.push([]);
    if (says) lines.at(-1)!.push({ how: p.added ? 'ins' : p.removed ? 'del' : '', says });
  });
  return lines.filter((l) => l.some((x) => x.how && x.says.trim()));
}

export function textPages(app: Hono<Env>, page: Page) {
  const newest = async (db: Db, name: TextName) => (await db.run<Full>(null, 'select name, n, text, base, news, starts::text, at from app.text_versions where name = $1 order by n desc limit 1', [name]))[0];
  const draftOf = async (db: Db, name: TextName) => (await db.run<Draft>(null, 'select name, text, md5(text) as mark from app.text_drafts where name = $1', [name]))[0];
  const inForce = (list: Version[]) => list.filter((v) => v.starts <= today()).sort((a, b) => b.n - a.n)[0];
  const lines = (old: string, text: string) => {
    const list = changed(old, text);
    return list ? html`<div class="card">${list.map((l) => html`<p class="diff">${l.map((x) => (x.how === 'ins' ? html`<ins>${x.says}</ins>` : x.how === 'del' ? html`<del>${x.says}</del>` : x.says))}</p>`)}</div>` : html`<p class="sub">Most of it is different.</p>`;
  };

  app.get('/texts', async (c) => {
    const { db } = c.get('deps'), said = c.req.query('published') ?? '';
    const [list, drafts] = await Promise.all([db.run<Version>(null, 'select name, n, starts::text, at from app.text_versions order by at desc, n desc'), db.run<{ name: TextName }>(null, 'select name from app.text_drafts')]);
    return c.html(page(c.get('email'), 'Texts', 'texts', html`<h1>Texts</h1><p class="sub">What people agree to when they use Zia, as it stands on the website.</p>
${isText(said) ? html`<div class="box works" role="status"><b>${TEXTS[said]}: the new version is published</b>The website shows it within 10 minutes.</div>` : ''}
<ul class="card">${NAMES.map((name) => {
      const mine = list.filter((v) => v.name === name), now = inForce(mine), next = mine.find((v) => v.n > (now?.n ?? 0));
      const note = [now ? `In force since ${longDay(now.starts)}.` : next ? '' : 'The website shows our draft.', next ? `A new version applies from ${longDay(next.starts)}.` : '', drafts.some((d) => d.name === name) ? 'You have changes that are not published.' : ''].filter(Boolean).join(' ');
      return html`<li class="key"><div><h2>${TEXTS[name]}</h2><p class="note">${note}</p></div><span class="pill ${now ? 'works' : 'missing'}">${now ? 'In force' : next ? 'Announced' : 'Draft'}</span><a class="button${mine.length ? '' : ' main'}" href="/admin/texts/${name}" aria-label="Edit: ${TEXTS[name]}">Edit</a></li>`;
    })}</ul>
<h2>All versions</h2><p class="sub">Each one stays, as people agreed to it.</p>
${list.length ? html`<ul class="card">${list.map((v) => html`<li class="key"><div><h2>${TEXTS[v.name]}, version ${v.n}</h2><p class="note">Applies from ${longDay(v.starts)}. Published ${day.format(new Date(v.at))}.</p></div><a class="button" href="/admin/texts/${v.name}/${v.n}" aria-label="Read ${TEXTS[v.name]}, version ${v.n}">Read</a></li>`)}</ul>` : html`<p class="sub">Nothing is published yet.</p>`}`));
  });

  const editor = (name: TextName, text: string, last: Full | undefined, problem = '') => html`<h1>${TEXTS[name]}</h1><p class="sub">Nothing on the website changes until you publish.</p>
<form class="write" method="post" action="/admin/texts/${name}">
${problem ? html`<div class="box refused" role="alert"><b>${problem}</b></div>` : ''}
${last && last.base !== OURS[name] ? html`<details class="box" open><summary>Zia has changed since you published this</summary>These are the changes in our own wording. Take over what fits.${lines(last.base, OURS[name])}</details>` : ''}
<details class="box"><summary>How to write</summary><ul><li><code>## Your location</code> makes a heading, <code>###</code> a smaller one.</li><li><code>- </code> at the start of a line makes a point in a list.</li><li><code>**important**</code> makes words bold.</li><li><code>[our website](https://…)</code> makes a link. An email address becomes one by itself.</li><li><code>{#delete}</code> after a heading is its address for links. Leave it as it is.</li></ul></details>
<label for="text">Text</label><textarea id="text" name="text" rows="24" required maxlength="${TEXT_MOST}" spellcheck="true" lang="en">
${text}</textarea>
<div class="two"><a class="button" href="/admin/texts">Cancel</a><button class="button main">Save and check</button></div></form>`;

  app.get('/texts/:name', async (c) => {
    const name = c.req.param('name'), { db } = c.get('deps');
    if (!isText(name)) return c.notFound();
    const [draft, last] = await Promise.all([draftOf(db, name), newest(db, name)]);
    return c.html(page(c.get('email'), TEXTS[name], 'texts', editor(name, draft?.text ?? last?.text ?? OURS[name], last)));
  });
  app.post('/texts/:name', async (c) => {
    const name = c.req.param('name'), { db } = c.get('deps');
    if (!isText(name)) return c.notFound();
    const sent = (await c.req.parseBody()).text, text = typeof sent === 'string' ? clean(sent) : '';
    if (!text || text.length > TEXT_MOST) return c.html(page(c.get('email'), TEXTS[name], 'texts', editor(name, text, await newest(db, name), text ? 'This is too long. Nothing was saved.' : 'There is no text. Nothing was saved.')), 422);
    await db.run(null, 'select app.save_text_draft($1, $2)', [name, text]);
    return c.redirect(`/admin/texts/${name}/check`, 303);
  });

  async function check(db: Db, name: TextName, problem = '', typed?: { news: string; starts: string }): Promise<Html | null> {
    const [draft, last] = await Promise.all([draftOf(db, name), newest(db, name)]);
    if (!draft) return null;
    const wrong = problems(draft.text), old = last?.text ?? OURS[name], same = old === draft.text;
    return html`<h1>Check: ${TEXTS[name]}</h1><p class="sub">Saved. The website still shows ${last ? 'the version before' : 'our draft'}.</p>
${problem ? html`<div class="box refused" role="alert"><b>${problem}</b></div>` : ''}
${wrong.length ? html`<div class="box refused" role="alert"><b>Not ready to publish</b>${wrong.map((w) => html`<p>${w}</p>`)}</div><div class="turn"><a class="button main" href="/admin/texts/${name}">Back to the text</a></div>`
      : last && same && last.starts <= today() ? html`<div class="box"><b>Nothing is different from the version in force</b></div><div class="turn"><a class="button" href="/admin/texts/${name}">Back to the text</a></div>`
      : html`<form class="card pad" method="post" action="/admin/texts/${name}/publish"><input type="hidden" name="mark" value="${draft.mark}">
<label for="starts">In force from</label><input id="starts" name="starts" type="date" required value="${typed?.starts ?? today()}" min="${today()}" max="${today(Date.now(), 365)}" aria-describedby="day">
<p class="note" id="day">For a change that matters, choose a later day. The website announces it until then.</p>
${last ? html`<label for="news">What is new, for people in the app</label><textarea id="news" name="news" rows="3" maxlength="${NEWS_MOST}" aria-describedby="told">
${typed?.news ?? (last.starts > today() ? last.news ?? '' : '')}</textarea>
<p class="note" id="told">One or two plain sentences. Everyone sees them once, with a link to the text. Leave this empty for a small correction, such as a typo: then nobody is told.</p>` : ''}
<div class="box">A published version stays for good. The change is written in the history with your name.</div>
<div class="two"><a class="button" href="/admin/texts/${name}">Back to the text</a><button class="button main">Publish</button></div></form>`}
<h2>What changes</h2>${same ? html`<p class="sub">Nothing, compared with ${last ? 'the last version' : 'our draft'}.</p>` : lines(old, draft.text)}
<h2>How it will look</h2><article class="card pad prose">${raw(wrong.length ? draftPage(name, draft.text) : publicPage(name, [{ text: draft.text, starts: today(), now: true }])!)}</article>
<form method="post" action="/admin/texts/${name}/drop" class="turn"><button class="button">Throw these changes away</button></form>`;
  }
  app.get('/texts/:name/check', async (c) => {
    const name = c.req.param('name');
    if (!isText(name)) return c.notFound();
    const body = await check(c.get('deps').db, name);
    return body ? c.html(page(c.get('email'), 'Check', 'texts', body)) : c.redirect(`/admin/texts/${name}`, 303);
  });
  app.post('/texts/:name/publish', async (c) => {
    const name = c.req.param('name'), { db } = c.get('deps');
    if (!isText(name)) return c.notFound();
    const { mark, starts, news: sent } = await c.req.parseBody(), news = typeof sent === 'string' ? clean(sent) : '';
    const again = async (says: string) => { const body = await check(db, name, says, { news, starts: typeof starts === 'string' ? starts : today() }); return body ? c.html(page(c.get('email'), 'Check', 'texts', body), 422) : c.redirect(`/admin/texts/${name}`, 303); };
    if (typeof starts !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(starts) || !(Date.parse(starts) >= Date.parse(today())) || starts > today(Date.now(), 365)) return again('Choose a day from today on, at most a year ahead. Nothing was published.');
    if (news.length > NEWS_MOST) return again(`What is new can have ${NEWS_MOST} letters at most. Nothing was published.`);
    const draft = await draftOf(db, name);
    if (!draft || draft.mark !== mark) return again('The text was changed in the meantime. Look at it again. Nothing was published.');
    if (problems(draft.text).length) return again('Nothing was published.');
    const [r] = await db.run<{ ok: boolean }>(null, 'select app.publish_text($1, $2, $3::date, $4, $5, $6) as ok', [name, mark, starts, OURS[name], c.get('email'), news]);
    return r?.ok ? c.redirect(`/admin/texts?published=${name}`, 303) : again('The text was changed in the meantime. Look at it again. Nothing was published.');
  });
  app.post('/texts/:name/drop', async (c) => {
    const name = c.req.param('name');
    if (!isText(name)) return c.notFound();
    await c.get('deps').db.run(null, 'select app.save_text_draft($1, null)', [name]);
    return c.redirect('/admin/texts', 303);
  });
  app.get('/texts/:name/:n{[1-9][0-9]{0,5}}', async (c) => {
    const name = c.req.param('name');
    if (!isText(name)) return c.notFound();
    const [v] = await c.get('deps').db.run<Full>(null, 'select name, n, text, news, starts::text, at from app.text_versions where name = $1 and n = $2', [name, Number(c.req.param('n'))]);
    return v ? c.html(page(c.get('email'), TEXTS[name], 'texts', html`<div class="top"><h1>Version ${v.n}</h1><a class="button" href="/admin/texts">Back</a></div><p class="sub">Published ${day.format(new Date(v.at))}. It can’t be changed any more.</p>
${v.news ? html`<div class="box"><b>What people were told in the app</b>${v.news}</div>` : ''}
<article class="card pad prose">${raw(publicPage(name, [{ text: v.text, starts: v.starts, now: true }])!)}</article>`)) : c.notFound();
  });
}
