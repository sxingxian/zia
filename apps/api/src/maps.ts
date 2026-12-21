// 3D map packs: phones download them from here, never from GitHub.
//
// GET /maps/:country            -> { version } (the newest build, checked on GitHub every 6 hours)
// GET /maps/:country/:version/:file -> manifest.json, manifest.sig or a tile archive
//
// Files are served from R2. On a miss the Worker copies the file from the GitHub Release
// into R2 first, then serves it. Least-used countries are dropped to keep R2 under the limit.
// The phone checks manifest.sig with the public key it ships with, then every file's SHA-256.

export type MapFile = { body: ReadableStream; size: number };

export type MapStore = {
  get(key: string): Promise<MapFile | null>;
  put(key: string, file: MapFile): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
};

export type MapSource = {
  latestVersion(country: string): Promise<string | null>; // e.g. "2026.12.21-4"
  download(country: string, version: string, file: string): Promise<MapFile | null>;
};

export const COUNTRY = /^[A-Z]{2}$/;
export const VERSION = /^\d{4}\.\d{2}\.\d{2}-\d+$/;
export const FILE = /^(manifest\.json|manifest\.sig|[a-z]{2}_(island|area|street)_-?\d{1,4}_-?\d{1,4}\.zip)$/;
export const RECHECK_MS = 6 * 3600 * 1000;
export const key = (country: string, version: string, file = '') => `packs/${country}/${version}/${file}`;

const tag = (country: string, version: string) => `${country.toLowerCase()}-${version}`;

// R2 binding as a MapStore
export function r2Store(b: R2Bucket): MapStore {
  return {
    async get(k) {
      const o = await b.get(k);
      return o ? { body: o.body, size: o.size } : null;
    },
    async put(k, f) {
      // R2 needs the length up front when given a stream
      const { readable, writable } = new FixedLengthStream(f.size);
      await Promise.all([f.body.pipeTo(writable), b.put(k, readable)]);
    },
    async deletePrefix(prefix) {
      let cursor: string | undefined;
      do {
        const page = await b.list({ prefix, cursor, limit: 1000 });
        if (page.objects.length) await b.delete(page.objects.map((o) => o.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    },
  };
}

// GitHub Releases of the zia-maps repo. A token is needed while the repo is private.
export function githubSource(repo: string, token?: string, f: typeof fetch = fetch): MapSource {
  const api = (path: string, accept = 'application/vnd.github+json') =>
    f(`https://api.github.com/repos/${repo}${path}`, {
      headers: {
        accept,
        'user-agent': 'zia-maps-cache',
        'x-github-api-version': '2022-11-28',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
  return {
    async latestVersion(country) {
      const res = await api('/releases?per_page=100');
      if (!res.ok) throw new Error(`github releases ${res.status}`);
      const prefix = `${country.toLowerCase()}-`;
      const versions = ((await res.json()) as { tag_name: string; draft: boolean }[])
        .filter((r) => !r.draft && r.tag_name.startsWith(prefix))
        .map((r) => r.tag_name.slice(prefix.length))
        .filter((v) => VERSION.test(v));
      // newest first by date, then by run number
      versions.sort((a, b) => {
        const [da, na] = a.split('-');
        const [db, nb] = b.split('-');
        return da === db ? Number(nb) - Number(na) : da! < db! ? 1 : -1;
      });
      return versions[0] ?? null;
    },
    async download(country, version, file) {
      const rel = await api(`/releases/tags/${tag(country, version)}`);
      if (rel.status === 404) return null;
      if (!rel.ok) throw new Error(`github release ${rel.status}`);
      const asset = ((await rel.json()) as { assets: { id: number; name: string; size: number }[] }).assets.find((a) => a.name === file);
      if (!asset) return null;
      const res = await api(`/releases/assets/${asset.id}`, 'application/octet-stream');
      if (!res.ok || !res.body) throw new Error(`github asset ${res.status}`);
      return { body: res.body, size: asset.size };
    },
  };
}
