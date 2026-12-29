// The admin portal: plain pages and forms made here, with no script in the browser at all.
// Cloudflare Access signs admins in before a request gets here, and this checks that it did.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { html } from 'hono/html';
import { secureHeaders } from 'hono/secure-headers';
import { BUS_OFF_WHY, BUS_PLACES, everyPlace, type BusOffWhy, type BusPlace } from '@zia/shared';
import type { Db } from '@zia/api/src/db';
import { KEY_NAMES, seal, type KeyName, type tryKey } from '@zia/api/src/keys';
import { playKey } from '@zia/api/src/plus';
import { familyPages } from './family';
import { css } from './style';
import { TEXTS } from '@zia/shared/texts';
import { textPages } from './texts';

// The live rooms of the families (apps/api/src/room.ts), as far as an admin may reach into them
type AdminRooms = { remove(space: string, id: string): Promise<void>; signOut(space: string, person: string, rules: unknown): Promise<void>; endTrip(hash: string): Promise<void>; stored(): Promise<{ bytes: number; more: boolean } | null> };
export type Deps = { db: Db; rooms: AdminRooms; secret: string; tryKey: (name: KeyName, key: string) => ReturnType<typeof tryKey> };
export type Env = { Variables: { deps: Deps; email: string } };
type Saved = { name: string; ends: string; added_at: string | Date; refused_at: string | Date | null };
type Change = { at: string | Date; action: string; name: string; by: string | null };
type Off = { place: string; why: BusOffWhy; off_at: string | Date };
export type Html = ReturnType<typeof html>;
const NAV = { overview: ['Overview', ''], spaces: ['Spaces', '/spaces'], reports: ['Reports', '/reports'], bus: ['Bus times', '/bus'], texts: ['Texts', '/texts'], keys: ['Keys', '/keys'], history: ['History', '/history'] } as const;
export type Page = (email: string, title: string, here: keyof typeof NAV, content: Html | Promise<Html>, over?: Html | Promise<Html> | '') => Html;

const SERVICES: Record<KeyName, { title: string; from: string; why: string; hint: string; url: string; optional?: boolean }> = {
  lta: { title: 'Singapore bus times', from: 'LTA DataMall', why: 'Bus times stay off without it.', hint: 'Request an account key for free. LTA sends it by email.', url: 'https://datamall.lta.gov.sg' },
  tfl: { title: 'London bus times', from: 'Transport for London', why: 'Bus times in London stay off without it.', hint: 'Register for free, subscribe to the product with 500 requests a minute, and copy its key.', url: 'https://api-portal.tfl.gov.uk' },
  resend: { title: 'Sign-in emails', from: 'Resend', why: 'Nobody can sign in to the app without it.', hint: 'Make a key with “Sending access” only. It is all Zia needs.', url: 'https://resend.com/api-keys' },
  play: { title: 'Zia Plus', from: 'Google Play', why: 'Nobody can buy Zia Plus without it.', hint: 'Make a service account in Google Cloud, let it see orders and manage subscriptions in Play Console, and paste its whole key file (JSON).', url: 'https://play.google.com/console/users-and-permissions' },
  photos: { title: 'Photos', from: 'Backblaze B2', why: 'Nobody can share a moment without it.', hint: 'Make a private bucket, then an application key that may read and write in that bucket only. Paste its keyID, a colon and its applicationKey.', url: 'https://secure.backblaze.com/app_keys.htm' },
  passkeys: { title: 'Fingerprint sign-in', from: 'Google Play', why: 'The app signs in by email only without it.', hint: 'In Play Console, open App integrity, then App signing, and paste the SHA-256 certificate fingerprint. It is not a secret.', url: 'https://play.google.com/console' },
  review: { title: 'Sign-in for Google’s reviewers', from: 'Google Play', why: 'Google can’t look at the app before it goes public without it.', hint: 'Make up six digits and an address with a hard-to-guess beginning, such as 123456:long-secret-name@zia.invalid. Give both to Google in Play Console under App access. It opens a new, empty account, never anyone’s.', url: 'https://play.google.com/console', optional: true },
  github: { title: 'Map update checks', from: 'GitHub', why: 'Only raises the hourly limit.', hint: 'Make a fine-grained token for public repositories, with no other permissions.', url: 'https://github.com/settings/personal-access-tokens', optional: true },
};
const DONE: Record<string, string> = { key_added: 'key added', key_replaced: 'key replaced', key_works: 'key works again', key_refused: 'key stopped working', bus_on: 'bus times turned on', bus_off: 'bus times turned off', report_kept: 'nothing was wrong', report_removed: 'removed from the family', account_closed: 'removed, and the account closed', account_opened: 'opened again', text_published: 'new version published' };
const placeOf = (id: string) => everyPlace().find((p) => p.id === id);
const titleOf = (name: string) => (isName(name) ? SERVICES[name].title : name === 'report' ? 'A report' : name === 'account' ? 'An account' : name in TEXTS ? TEXTS[name as keyof typeof TEXTS] : placeOf(name)?.name ?? name);
const isName = (s: string): s is KeyName => (KEY_NAMES as readonly string[]).includes(s);
const time = new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const day = new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', year: 'numeric' });

export function ago(at: string | Date, now = Date.now()) {
  const h = Math.floor((now - new Date(at).getTime()) / 3_600_000);
  return h < 1 ? 'within the hour' : h < 24 ? `${h} h ago` : h < 48 ? 'yesterday' : h < 24 * 14 ? `${Math.floor(h / 24)} days ago` : day.format(new Date(at));
}

export function createAdmin(getDeps: (env: unknown) => Deps, files: Record<string, ArrayBuffer>) {
  const app = new Hono<Env>().basePath('/admin');

  app.use(secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], styleSrc: ["'self'"], fontSrc: ["'self'"], imgSrc: ["'self'"], formAction: ["'self'"], baseUri: ["'none'"], frameAncestors: ["'none'"] },
    referrerPolicy: 'same-origin', // the check below needs the browser to name this site
  }));
  app.use(async (c, next) => {
    // Only there when Access has let this very request in. A person has an email address, a machine's token has none.
    let ctx: ExecutionContext | undefined;
    try { ctx = c.executionCtx as unknown as ExecutionContext; } catch { /* none outside Cloudflare */ }
    const email = (await ctx?.access?.getIdentity())?.email;
    if (!email) return c.text('Only for admins.', 403);
    c.set('email', email);
    c.header('cache-control', 'no-store');
    await next();
  });
  app.use(csrf());
  const [small, forText] = [12, 600].map((kb) => bodyLimit({ maxSize: kb * 1024 })); // the key file of Google Play is the longest; a text can have 60,000 letters, up to 9 bytes each in a form
  app.use((c, next) => (c.req.path.startsWith('/admin/texts/') ? forText! : small!)(c, next));
  app.use(async (c, next) => { c.set('deps', getDeps(c.env)); await next(); });

  app.get('/style.css', (c) => c.body(css, 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'private, max-age=300' }));
  app.get('/files/:file', (c) => {
    const file = Object.hasOwn(files, c.req.param('file')) ? files[c.req.param('file')] : undefined;
    return file ? c.body(file, 200, { 'content-type': c.req.path.endsWith('.webp') ? 'image/webp' : 'font/woff2', 'cache-control': 'private, max-age=86400' }) : c.notFound();
  });

  const page: Page = (email, title, here, content, over = '') => html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} · Zia admin</title><link rel="icon" href="/admin/files/mark.webp"><link rel="stylesheet" href="/admin/style.css"></head>
<body><header class="side"><div class="brand"><img src="/admin/files/mark.webp" alt="">zia<span>admin</span></div>
<nav aria-label="Admin">${Object.entries(NAV).map(([k, [says, to]]) => html`<a href="/admin${to}"${here === k ? html` aria-current="page"` : ''}>${says}</a>`)}</nav>
<p class="who">Signed in as ${email}</p></header>
<main${over ? html` class="behind" inert` : ''}>${content}</main>${over}</body></html>`;

  const changes = (list: Change[]) => list.length
    ? html`<ul class="card">${list.map((h) => html`<li class="log"><time datetime="${new Date(h.at).toISOString()}">${time.format(new Date(h.at))}</time><b>${titleOf(h.name)}: ${DONE[h.action] ?? h.action}</b><span>${h.by ?? 'Noticed by Zia'}</span></li>`)}</ul>`
    : html`<p class="sub">Nothing yet.</p>`;
  const history = (db: Db, n: number) => db.run<Change>(null, 'select * from app.admin_history($1)', [n]);

  async function keysPage(db: Db, news: Html | Promise<Html> | '' = '') {
    const [saved, last] = await Promise.all([db.run<Saved>(null, 'select name, ends, added_at, refused_at from app.service_keys'), history(db, 5)]);
    return html`<h1>Keys</h1><p class="sub">Keys for the services Zia uses. Once saved, a key is locked and nobody can read it here again.</p>${news}
<ul class="card">${KEY_NAMES.map((name) => {
      const [s, k] = [SERVICES[name], saved.find((x) => x.name === name)];
      const [look, says] = k ? (k.refused_at ? ['refused', 'Not working'] : ['works', 'Working']) : s.optional ? ['optional', 'Optional'] : ['missing', 'Not added'];
      const note = !k ? s.why : k.refused_at ? `Ends in ${k.ends}. Stopped working ${day.format(new Date(k.refused_at))}, so please replace it.` : `Ends in ${k.ends}, added ${day.format(new Date(k.added_at))}.`;
      return html`<li class="key"><div><h2>${s.title}</h2><p class="note">${s.from}. ${note}</p></div><span class="pill ${look}">${says}</span><a class="button${!k && !s.optional ? ' main' : ''}" href="/admin/keys/${name}" aria-label="${k ? 'Replace' : 'Add'} the key for ${s.title}">${k ? 'Replace' : 'Add key'}</a></li>`;
    })}</ul>
<h2>Kept in Cloudflare</h2><p class="sub">The database address, the sign-in pepper and the lock for these keys can’t be changed here. Zia needs them before it can open this page’s keys.</p>
<h2>Latest changes</h2>${changes(last)}`;
  }

  const form = (name: KeyName, problem?: [string, string]) => {
    const s = SERVICES[name];
    return html`<div class="over"><form class="dialog" method="post" action="/admin/keys/${name}" autocomplete="off">
<h1>${s.title}</h1><p class="sub">${s.hint}</p><p><a href="${s.url}" target="_blank" rel="noopener noreferrer">Get a key from ${s.from}</a></p>
<label for="key">Key</label>${name === 'play' ? html`<textarea id="key" name="key" class="secret" rows="4" required maxlength="6000" autocomplete="off" autocapitalize="off" spellcheck="false" autofocus aria-describedby="says"></textarea>` : html`<input id="key" name="key" type="password" required minlength="8" maxlength="300" autocomplete="off" autocapitalize="off" spellcheck="false" autofocus aria-describedby="says">`}
${problem ? html`<div class="box refused" id="says" role="alert"><b>${problem[0]}</b>${problem[1]}</div>` : html`<div class="box" id="says">Zia first tries the key with ${s.from}, and saves it only if it works. A first key is in use within a minute, a new one in place of an old one within an hour.</div>`}
<div class="two"><a class="button" href="/admin/keys">Cancel</a><button class="button main">${problem ? 'Try again' : 'Test and save'}</button></div></form></div>`;
  };

  familyPages(app, page);
  textPages(app, page);

  app.get('/keys', async (c) => {
    const saved = c.req.query('saved') ?? '';
    const news = isName(saved) ? html`<div class="box works" role="status"><b>${SERVICES[saved].title}: the key works and is saved</b></div>` : '';
    return c.html(page(c.get('email'), 'Keys', 'keys', await keysPage(c.get('deps').db, news)));
  });
  app.get('/history', async (c) => c.html(page(c.get('email'), 'History', 'history',
    html`<h1>History</h1><p class="sub">The last 200 changes, in Singapore time. Nobody can edit or remove them here.</p>${changes(await history(c.get('deps').db, 200))}`)));

  // ---------- bus times: a switch for each place ----------
  async function busPage(db: Db, news: Html | '' = '') {
    const [list, saved] = await Promise.all([db.run<Off>(null, 'select place, why, off_at from app.bus_switches'), db.run<Saved>(null, 'select name, refused_at from app.service_keys')]);
    const row = (p: BusPlace, depth: number, above?: BusPlace): Html => {
      const mine = list.find((x) => x.place === p.id);
      const k = p.key && saved.find((x) => x.name === p.key);
      const pill = above ? `Off with ${above.name}` : mine ? `Off since ${day.format(new Date(mine.off_at))}` : p.key && (!k || k.refused_at) ? 'Needs its key' : '';
      return html`<li class="key place in${depth}"><div><h2>${p.name}</h2><p class="note">${p.has}.${mine && !above ? ` Families see: “${BUS_OFF_WHY[mine.why]}”` : ''}</p></div>${pill ? html`<span class="pill missing">${pill}</span>` : ''}${mine
        ? html`<form method="post" action="/admin/bus/${p.id}"><input type="hidden" name="on" value="1"><button class="switch" aria-label="Turn on bus times in ${p.name}"></button></form>`
        : html`<a class="switch on" href="/admin/bus/${p.id}" aria-label="Turn off bus times in ${p.name}"></a>`}</li>${(p.in ?? []).map((q) => row(q, depth + 1, above ?? (mine && p)))}`;
    };
    return html`<h1>Bus times</h1><p class="sub">Where Zia shows bus times, for every family. A change reaches phones within 10 minutes.</p>${news}
${BUS_PLACES.map((p) => html`<ul class="card">${row(p, 0)}</ul>`)}`;
  }
  const turnOff = (p: BusPlace) => html`<div class="over"><form class="dialog" method="post" action="/admin/bus/${p.id}">
<h1>Turn off bus times in ${p.name}?</h1><p class="sub">Families there stop seeing stops and times, and Zia no longer notices bus rides. A ride that is being shared now carries on until it ends.</p>
<fieldset><legend>What families see</legend>${Object.entries(BUS_OFF_WHY).map(([k, says], i) => html`<label class="choice"><input type="radio" name="why" value="${k}"${i ? '' : html` checked`}>${says}</label>`)}</fieldset>
<div class="box">Saved stops stay on their phones and come back when you turn this on again. The change is written in the history with your name.</div>
<div class="two"><a class="button" href="/admin/bus">Cancel</a><button class="button main">Turn off</button></div></form></div>`;

  app.get('/bus', async (c) => {
    const p = placeOf(c.req.query('changed') ?? '');
    const { db } = c.get('deps');
    const [is] = p ? await db.run<Off>(null, 'select place, why, off_at from app.bus_switches where place = $1', [p.id]) : [];
    return c.html(page(c.get('email'), 'Bus times', 'bus', await busPage(db, p ? html`<div class="box works" role="status"><b>${p.name}: bus times are ${is ? 'off' : 'on'}</b></div>` : '')));
  });
  app.get('/bus/:place', async (c) => {
    const p = placeOf(c.req.param('place'));
    return p ? c.html(page(c.get('email'), `Turn off ${p.name}`, 'bus', await busPage(c.get('deps').db), turnOff(p))) : c.notFound();
  });
  app.post('/bus/:place', async (c) => {
    const p = placeOf(c.req.param('place'));
    if (!p) return c.notFound();
    const { on, why } = await c.req.parseBody();
    if (on !== '1' && !(typeof why === 'string' && Object.hasOwn(BUS_OFF_WHY, why))) return c.redirect(`/admin/bus/${p.id}`, 303);
    await c.get('deps').db.run(null, 'select app.set_bus_switch($1, $2, $3, $4)', [p.id, on === '1', on === '1' ? null : why, c.get('email')]);
    return c.redirect(`/admin/bus?changed=${p.id}`, 303);
  });

  app.get('/keys/:name', async (c) => {
    const name = c.req.param('name');
    if (!isName(name)) return c.notFound();
    return c.html(page(c.get('email'), SERVICES[name].title, 'keys', await keysPage(c.get('deps').db), form(name)));
  });
  app.post('/keys/:name', async (c) => {
    const name = c.req.param('name');
    if (!isName(name)) return c.notFound();
    const { db, secret, tryKey } = c.get('deps');
    const sent = (await c.req.parseBody()).key;
    const file = name === 'play' && typeof sent === 'string' ? playKey(sent) : null;
    const key = file ? JSON.stringify(file) : typeof sent === 'string' ? sent.trim() : '';
    const again = async (status: 422 | 503, title: string, text: string) =>
      c.html(page(c.get('email'), title, 'keys', await keysPage(db), form(name, [title, text])), status);

    if (name === 'play' && !file) return again(422, 'This doesn’t look like a key file', 'Nothing was saved. Open the JSON file from Google Cloud and copy all of it.');
    if (!file && !/^[\x21-\x7e]{8,300}$/.test(key)) return again(422, 'This doesn’t look like a key', 'Nothing was saved. Copy the key again, without spaces or line breaks in it.');
    const from = SERVICES[name].from;
    const found = await tryKey(name, key);
    if (found === 'refused') return again(422, `${from} didn’t accept this key`, 'Nothing was saved. Check that you copied all of it, or wait a few minutes if it is new.');
    if (found === 'down') return again(503, `${from} isn’t answering`, 'Nothing was saved, because the key could not be tested. Try again in a few minutes.');
    const { iv, sealed } = await seal(secret, name, key);
    await db.run(null, "select app.save_service_key($1, decode($2, 'hex'), decode($3, 'hex'), $4, $5)", [name, iv, sealed, (file?.private_key_id ?? key).slice(-4), c.get('email')]);
    return c.redirect(`/admin/keys?saved=${name}`, 303);
  });

  app.notFound((c) => c.text('There is nothing here.', 404));
  app.onError((e, c) => {
    if ('getResponse' in e) return (e as Error & { getResponse(): Response }).getResponse();
    console.error('admin:', e.message); // never the request: it may hold a key
    return c.text('Something went wrong. Please go back and look before you try again.', 500);
  });
  return app;
}
