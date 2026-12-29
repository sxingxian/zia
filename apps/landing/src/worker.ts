// Runs only for /privacy and /terms (run_worker_first in wrangler.jsonc); every other page is a plain file and costs nothing.
// The page is the one Astro built. Once the owner has published a text in the admin portal, it goes in place of the draft.
import { isText, publicPage, type TextVersion } from '@zia/shared/texts';

type Env = { ASSETS: Fetcher; APP: Fetcher };

export default {
  async fetch(req, env) {
    const url = new URL(req.url), name = url.pathname.replaceAll('/', '');
    if (!isText(name) || (req.method !== 'GET' && req.method !== 'HEAD')) return env.ASSETS.fetch(req);
    const file = await env.ASSETS.fetch(`${url.origin}/${name}/`);
    let html: string | null, status = 200;
    try {
      const said = await env.APP.fetch(`https://ziaapp.midnightpoetry.studio/api/v1/texts/${name}`);
      if (!said.ok) throw new Error(String(said.status));
      html = publicPage(name, (await said.json<{ versions: TextVersion[] }>()).versions, url.searchParams.has('next'));
    } catch (e) {
      // Never the draft here: something else may be in force
      console.error('texts:', (e as Error).message);
      [html, status] = ['<h1>One moment</h1><p>This page can’t be shown right now. Please try again in a few minutes.</p>', 503];
    }
    const headers = new Headers(file.headers); // the rules of public/_headers come along
    headers.delete('etag'); // it stands for the draft
    headers.set('cache-control', status === 200 ? 'public, max-age=300' : 'no-store');
    if (html === null) return new Response(file.body, { headers });
    const page = new HTMLRewriter().on('#text', { element: (e) => void e.setInnerContent(html, { html: true }) });
    if (status === 200) page.on('meta[name="robots"]', { element: (e) => void e.remove() });
    return page.transform(new Response(file.body, { status, headers }));
  },
} satisfies ExportedHandler<Env>;
