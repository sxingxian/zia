// Overview, Spaces and Reports: counts, account names, and what families reported. Never a place, a chat or a photo
// that nobody reported; the database gives this portal no way to ask for them (0018_admin_pages.sql).
import type { Hono } from 'hono';
import { html } from 'hono/html';
import type { Db } from '@zia/api/src/db';
import { ago, day, type Env, type Html, type Page } from './app';

type Counts = { spaces: number; active: number; new_spaces: number; people: number; new_people: number; plus: number; reports: number };
type SpaceRow = { id: string; name: string; owner: string | null; people: number; plus: boolean; started: string | Date; seen: string | Date | null };
type Report = { message: string; space_id: string; space: string; name: string | null; child: boolean; by: string | null; times: number; text: string; said_at: string | Date; at: string | Date; photo: boolean; drawing: string | null };
type Closed = { id: string; name: string | null; email: string; at: string | Date };
type Room = { space: string; rules: unknown; person: string };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const PAGE = 50;
const FREE_GB = 10; // Backblaze B2, December 2026: https://www.backblaze.com/pricing.md
const PENS = ['#1B1D28', '#C7315F', '#1F5FD0', '#1C7A48']; // as on the paper in the app
const num = new Intl.NumberFormat('en-SG');
const weekday = new Intl.DateTimeFormat('en-SG', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const called = (name: string | null) => name ?? 'No name yet';
const WHAT = { keep: 'report_kept', remove: 'report_removed', close: 'account_closed' } as const;
type What = keyof typeof WHAT;
const DONE: Record<What, string> = { keep: 'The report is closed', remove: 'Removed from the family', close: 'Removed, and the account is closed' };

export function familyPages(app: Hono<Env>, page: Page) {
  const table = (list: SpaceRow[]) => html`<table><thead><tr><th scope="col">Space</th><th scope="col">Owner</th><th scope="col">People</th><th scope="col">Plan</th><th scope="col">Last active</th></tr></thead>
<tbody>${list.map((s) => html`<tr><th scope="row">${s.name}</th><td>${called(s.owner)}</td><td><span class="only">People: </span>${s.people}</td><td><span class="pill ${s.plus ? 'works' : 'optional'}">${s.plus ? 'Plus' : 'Free'}</span></td><td>${s.seen ? ago(s.seen) : 'A while ago'}</td></tr>`)}</tbody></table>`;
  const spaces = (db: Db, find: string, skip: number, limit: number) => db.run<SpaceRow>(null, 'select * from app.admin_spaces($1, $2, $3)', [find, skip, limit]);
  const search = (find = '') => html`<form class="find" action="/admin/spaces" role="search"><input type="search" name="q" value="${find}" maxlength="100" autocomplete="off" placeholder="Space, owner or email" aria-label="Find a space by its name, its owner or a member’s email address"><button class="button">Find</button></form>`;

  app.get('/', async (c) => {
    const { db, rooms } = c.get('deps');
    // the portal opens also when that room does not answer
    const [[n], days, last, kept] = await Promise.all([db.run<Counts>(null, 'select * from app.admin_counts()'), db.run<{ day: string; n: number }>(null, 'select day::text, n from app.admin_new_spaces(14)'), spaces(db, '', 0, 5), Promise.race([rooms.stored(), new Promise<null>((r) => setTimeout(() => r(null), 2_000))]).catch(() => null)]);
    const gb = (kept?.bytes ?? 0) / 1e9;
    const most = Math.max(1, ...days.map((d) => d.n));
    const tile = (title: string, value: number | string, note: string, look = '') => html`<li><span>${title}</span><b>${typeof value === 'number' ? num.format(value) : value}</b><small class="${look}">${note}</small></li>`;
    return c.html(page(c.get('email'), 'Overview', 'overview', html`<div class="top"><h1>Overview</h1>${search()}</div>
<ul class="tiles">${tile('Active spaces', n!.active, `of ${num.format(n!.spaces)}, in the last 7 days`)}${tile('People', n!.people, `${num.format(n!.new_people)} new this week`)}${tile('People with Zia Plus', n!.plus, n!.people ? `${Math.round((100 * n!.plus) / n!.people)}% of all people` : 'None yet')}
<li><a href="/admin/reports"><span>Open reports</span><b>${num.format(n!.reports)}</b><small class="${n!.reports ? 'waits' : ''}">${n!.reports ? 'Waiting for you' : 'Nothing waits'}</small></a></li>
${kept ? tile('Moments stored', `${kept.more ? 'Over ' : ''}${gb < 0.1 ? `${Math.round(gb * 1e3)} MB` : `${gb.toFixed(1)} GB`}`, gb < 8 ? `of ${FREE_GB} GB free` : gb < FREE_GB ? `Nearly at the free ${FREE_GB} GB` : `Backblaze bills what is over ${FREE_GB} GB`, gb < 8 ? '' : 'waits') : tile('Moments stored', '–', 'Not counted yet')}</ul>
<section class="card pad"><h2>New spaces, last 14 days</h2>
<ol class="bars">${days.map((d) => html`<li><span class="hear">${weekday.format(new Date(`${d.day}T00:00Z`))}: ${d.n}</span><span aria-hidden="true">${d.n || ''}</span><svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true"><rect width="10" y="${100 - Math.max(1, (100 * d.n) / most)}" height="${Math.max(1, (100 * d.n) / most)}"/></svg><small aria-hidden="true">${Number(d.day.slice(8))}</small></li>`)}</ol></section>
<section class="card pad"><div class="top"><h2>Newest spaces</h2><a href="/admin/spaces">All spaces</a></div>${last.length ? table(last) : html`<p class="sub">No family has started yet.</p>`}</section>
<p class="note foot">Admins never see places, chats, notes or photos, except what a family reports.</p>`));
  });

  app.get('/spaces', async (c) => {
    const find = (c.req.query('q') ?? '').trim().slice(0, 100), skip = Math.min(100_000, Math.max(0, Math.trunc(Number(c.req.query('from')) || 0)));
    const list = await spaces(c.get('deps').db, find, skip, PAGE + 1);
    const to = (from: number) => `/admin/spaces?${new URLSearchParams({ ...(find && { q: find }), ...(from > 0 && { from: String(from) }) })}`;
    return c.html(page(c.get('email'), 'Spaces', 'spaces', html`<div class="top"><h1>Spaces</h1>${search(find)}</div>
${list.length ? html`<section class="card pad flat">${table(list.slice(0, PAGE))}</section>` : html`<p class="sub">${find ? 'No space found. An email address must be complete.' : 'No family has started yet.'}</p>`}
${skip || list.length > PAGE ? html`<nav class="turn" aria-label="More spaces">${skip ? html`<a class="button" href="${to(skip - PAGE)}">Newer</a>` : ''}${list.length > PAGE ? html`<a class="button" href="${to(skip + PAGE)}">Older</a>` : ''}</nav>` : ''}`));
  });

  // ---------- reports ----------
  const drawn = (ink: string) => {
    let strokes: { c: number; p: number[] }[] = [];
    try { strokes = JSON.parse(ink) as typeof strokes; } catch { /* nothing to show */ }
    const d = (p: number[]) => p.map(Number).reduce((s, x, i) => s + (i === 0 ? `M${x}` : i === 2 ? ` L${x}` : ` ${x}`), '');
    return html`<svg class="paper" viewBox="0 0 1000 1000" role="img" aria-label="The drawing">${strokes.map((s) => html`<path d="${d(s.p)}" stroke="${PENS[s.c] ?? PENS[0]}"/>`)}</svg>`;
  };
  async function reportsPage(db: Db, news: Html | '' = '') {
    const [list, closed] = await Promise.all([db.run<Report>(null, 'select * from app.admin_reports()'), db.run<Closed>(null, 'select * from app.admin_closed()')]);
    return html`<h1>Reports</h1><p class="sub">What families reported. The copy here goes once you decide, or after 90 days.</p>${news}
${list.length ? list.map((r) => html`<article class="card pad report"><div class="top"><div><h2>${called(r.name)}${r.child ? html` <span class="pill optional">Child</span>` : ''}</h2><p class="note">In ${r.space}, ${ago(r.said_at)}. Reported by ${called(r.by)}${r.times > 1 ? ` and ${r.times - 1} more` : ''}, ${ago(r.at)}.</p></div><a class="button main" href="/admin/reports/${r.message}" aria-label="Decide about what ${called(r.name)} wrote">Decide</a></div>
${r.text ? html`<blockquote>${r.text}</blockquote>` : ''}${r.photo ? html`<details><summary>Show the photo</summary><img src="/admin/reports/${r.message}/photo" alt="The reported photo" loading="lazy"></details>` : ''}${r.drawing ? html`<details><summary>Show the drawing</summary>${drawn(r.drawing)}</details>` : ''}</article>`) : html`<div class="card pad empty"><b>Nothing to decide</b><p class="note">New reports show up here.</p></div>`}
${closed.length ? html`<h2>Closed accounts</h2><ul class="card">${closed.map((p) => html`<li class="key"><div><h2>${called(p.name)}</h2><p class="note">${p.email}. Closed ${day.format(new Date(p.at))}.</p></div><form method="post" action="/admin/closed/${p.id}"><button class="button" aria-label="Open the account of ${called(p.name)} again">Open again</button></form></li>`)}</ul>` : ''}`;
  }
  const decide = (r: Report) => {
    const choice = (value: What, says: string, more: string) => html`<label class="choice"><input type="radio" name="what" value="${value}" required><span>${says}<small>${more}</small></span></label>`;
    return html`<div class="over"><form class="dialog" method="post" action="/admin/reports/${r.message}">
<h1>What should happen?</h1><p class="sub">About what ${called(r.name)} shared in ${r.space}.</p>
<fieldset><legend class="hear">Your decision</legend>${choice('keep', 'Nothing is wrong', 'It stays in the family.')}${choice('remove', 'Remove it', 'It goes from every phone of the family. This can’t be undone.')}${choice('close', 'Remove it and close the account', `${called(r.name)} is signed out everywhere and can’t use Zia, SOS included. You can open the account again.`)}</fieldset>
<div class="two"><a class="button" href="/admin/reports">Cancel</a><button class="button main">Decide</button></div></form></div>`;
  };
  const one = async (db: Db, id: string) => (UUID.test(id) ? (await db.run<Report>(null, 'select * from app.admin_reports()')).find((r) => r.message === id) : undefined);

  app.get('/reports', async (c) => {
    const did = c.req.query('did') ?? '';
    const says = Object.hasOwn(DONE, did) ? DONE[did as What] : did === 'open' ? 'The account is open again' : did === 'gone' ? 'This report was decided already' : '';
    return c.html(page(c.get('email'), 'Reports', 'reports', await reportsPage(c.get('deps').db, says ? html`<div class="box works" role="status"><b>${says}</b></div>` : '')));
  });
  app.get('/reports/:message', async (c) => {
    const { db } = c.get('deps'), r = await one(db, c.req.param('message'));
    return r ? c.html(page(c.get('email'), 'Decide', 'reports', await reportsPage(db), decide(r))) : c.redirect('/admin/reports?did=gone', 303);
  });
  app.get('/reports/:message/photo', async (c) => {
    const id = c.req.param('message');
    const [r] = UUID.test(id) ? await c.get('deps').db.run<{ hex: string | null }>(null, 'select app.admin_report_photo($1) as hex', [id]) : [];
    return r?.hex ? c.body(Uint8Array.from(r.hex.match(/../g)!, (x) => parseInt(x, 16)), 200, { 'content-type': 'image/jpeg' }) : c.notFound();
  });
  app.post('/reports/:message', async (c) => {
    const { db, rooms } = c.get('deps'), what = (await c.req.parseBody()).what;
    if (typeof what !== 'string' || !Object.hasOwn(WHAT, what)) return c.redirect(`/admin/reports/${encodeURIComponent(c.req.param('message'))}`, 303);
    const r = await one(db, c.req.param('message'));
    if (!r) return c.redirect('/admin/reports?did=gone', 303);
    // The report is closed last: if anything before fails, it is still here and can be decided again
    if (what !== 'keep') await rooms.remove(r.space_id, r.message);
    if (what === 'close') {
      await Promise.all((await db.run<Room>(null, 'select * from app.close_account($1)', [r.message])).map((x) => rooms.signOut(x.space, x.person, x.rules)));
      await Promise.all((await db.run<{ h: string }>(null, 'select app.trips_of($1) as h', [r.message])).map(({ h }) => rooms.endTrip(h))); // links to follow them
    }
    await db.run(null, 'select app.decide_report($1, $2, $3)', [r.message, WHAT[what as What], c.get('email')]);
    return c.redirect(`/admin/reports?did=${what}`, 303);
  });
  app.post('/closed/:person', async (c) => {
    const id = c.req.param('person');
    if (!UUID.test(id)) return c.notFound();
    await c.get('deps').db.run(null, 'select app.open_account($1, $2)', [id, c.get('email')]);
    return c.redirect('/admin/reports?did=open', 303);
  });
}
