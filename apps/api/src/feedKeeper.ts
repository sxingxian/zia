export type Feed = { bytes: Uint8Array<ArrayBuffer>; at: number }; // at: when it came, ms

const EVERY = 30_000; // the services make a new one this often
const CALLS = 4; // a minute, for all feeds together
const OLD = 5 * 60_000; // of no use any more
const MOST = 4 * 1024 * 1024;

// One copy of each feed, asked for again only when someone wants it, it is due, and there is a call left
export function feedKeeper(ask: (url: string) => Promise<Response>, now: () => number) {
  const have = new Map<string, Feed>();
  const coming = new Map<string, Promise<void>>();
  let calls: number[] = [];
  let quietUntil = 0; // after "too many requests"

  async function load(url: string) {
    calls.push(now());
    try {
      const res = await ask(url);
      if (res.status === 429) quietUntil = now() + 60_000;
      if (!res.ok || Number(res.headers.get('content-length') ?? 0) > MOST) throw new Error(`feed ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > MOST) throw new Error('feed too big');
      have.set(url, { bytes, at: now() });
    } catch (e) { console.error('bus feed:', (e as Error).message); }
  }
  return async (url: string): Promise<Feed | null> => {
    const t = now();
    const old = have.get(url);
    if (!old || t - old.at >= EVERY) {
      calls = calls.filter((c) => t - c < 60_000);
      if (!coming.has(url) && t >= quietUntil && calls.length < CALLS) coming.set(url, load(url).finally(() => coming.delete(url)));
      await coming.get(url);
    }
    const f = have.get(url);
    return f && now() - f.at < OLD ? f : null;
  };
}
