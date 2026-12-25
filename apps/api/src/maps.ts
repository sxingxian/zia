// 3D map packs: phones download them from here, never from GitHub.
//
// GET /maps/:country            -> { version } (the newest build, checked on GitHub every 6 hours)
// GET /maps/:country/:version/:file -> manifest.json, manifest.sig or a tile archive
//
// Files are served from R2. On a miss the Worker copies the file from the GitHub Release into R2
// first, then serves it. A release holds manifest.json, manifest.sig and a few big pack files: each
// archive sits in a pack at the offset the manifest gives, and is fetched with a Range request. The least recently served files are dropped to keep R2 under the limit.
// The phone checks manifest.sig with the public key it ships with, then every file's SHA-256.

import { KeyMissing, KeyRefused, type WithKey } from './keys';

export type MapFile = { body: ReadableStream; size: number };

export type MapStore = {
  get(key: string): Promise<MapFile | null>;
  put(key: string, file: MapFile): Promise<void>;
  delete(keys: string[]): Promise<void>; // at most 1,000
  deletePrefix(prefix: string): Promise<void>;
};

export type Range = { offset: number; bytes: number };
export type Archive = Range & { pack: string };

export type MapSource = {
  latestVersion(country: string): Promise<string | null>; // e.g. "2026.12.21-4"
  // with `range`, only those bytes of the file (an archive inside a pack)
  download(country: string, version: string, file: string, range?: Range): Promise<MapFile | null>;
};

export const COUNTRY = /^([A-Z]{2}|US-[A-Z]{2})$/; // the United States comes state by state: US-NY
export const VERSION = /^\d{4}\.\d{2}\.\d{2}-\d+$/;
// archive: <cc>_<level>_<block size>_<block i>_<block j>.zip (see zia-maps package.py)
const ARCHIVE = /^[a-z]{2}(-[a-z]{2})?_(island|area|street)_\d{1,3}_-?\d{1,6}_-?\d{1,6}\.zip$/;
export const FILE = new RegExp(`^manifest\\.(json|sig)$|${ARCHIVE.source}`);
export const PACK = /^[a-z]{2}(-[a-z]{2})?_\d{1,3}\.pack$/;
const MAX_ARCHIVE = 256 * 1024 * 1024;
export const RECHECK_MS = 6 * 3600 * 1000;
export const key = (country: string, version: string, file = '') => `packs/${country}/${version}/${file}`;

const tag = (country: string, version: string) => `${country.toLowerCase()}-${version}`;

// Where each archive sits, from a manifest (format 4; the roads have their own, see roads.ts). Entries that don't look right are left out,
// so a bad manifest can't make the server fetch other files or huge ranges.
export function archiveIndex(manifest: string, format = 4, name = ARCHIVE): Map<string, Archive> {
  const out = new Map<string, Archive>();
  let m: { format?: number; archives?: { file: string; pack: string; offset: number; bytes: number }[] } | null;
  try {
    m = JSON.parse(manifest);
  } catch {
    return out; // a broken manifest serves no archives
  }
  if (m?.format !== format || !Array.isArray(m.archives)) return out;
  for (const a of m.archives) {
    if (typeof a.file === 'string' && name.test(a.file) && typeof a.pack === 'string' && PACK.test(a.pack) &&
        Number.isSafeInteger(a.offset) && a.offset >= 0 && Number.isSafeInteger(a.bytes) && a.bytes > 0 && a.bytes <= MAX_ARCHIVE)
      out.set(a.file, { pack: a.pack, offset: a.offset, bytes: a.bytes });
  }
  return out;
}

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
    async delete(keys) {
      if (keys.length) await b.delete(keys);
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

// GitHub Releases of the (public) zia-maps repo. Files come from the release download address,
// which does not count against the GitHub API's hourly limit; the optional key only raises
// that limit for the version check.
export function githubSource(repo: string, withKey?: WithKey, f: typeof fetch = fetch): MapSource {
  const api = async (path: string) => {
    const ask = async (key?: string) => {
      const res = await f(`https://api.github.com/repos/${repo}${path}`, {
        headers: {
          accept: 'application/vnd.github+json',
          'user-agent': 'zia-maps-cache',
          'x-github-api-version': '2022-11-28',
          ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
      });
      if (key && res.status === 401) throw new KeyRefused('github 401');
      return res;
    };
    if (!withKey) return ask();
    return withKey(ask).catch((e) => {
      if (e instanceof KeyMissing || e instanceof KeyRefused) return ask(); // it works without one too
      throw e;
    });
  };
  return {
    async latestVersion(country) {
      // by tag, not the release list: that comes 100 at a time and there are more countries than that.
      // A tag appears when its release is published, never for a draft.
      const prefix = `refs/tags/${country.toLowerCase()}-`;
      const res = await api(`/git/matching-${prefix}`);
      if (!res.ok) throw new Error(`github tags ${res.status}`);
      const versions = ((await res.json()) as { ref: string }[])
        .map((r) => r.ref.slice(prefix.length))
        .filter((v) => VERSION.test(v));
      // newest first by date, then by run number
      versions.sort((a, b) => {
        const [da, na] = a.split('-');
        const [db, nb] = b.split('-');
        return da === db ? Number(nb) - Number(na) : da! < db! ? 1 : -1;
      });
      return versions[0] ?? null;
    },
    async download(country, version, file, range) {
      const url = `https://github.com/${repo}/releases/download/${tag(country, version)}/${file}`;
      const headers: Record<string, string> = { 'user-agent': 'zia-maps-cache' };
      if (range) headers.range = `bytes=${range.offset}-${range.offset + range.bytes - 1}`;
      const res = await f(url, { headers });
      if (res.status === 404) return null;
      if (!res.ok || !res.body || (range && res.status !== 206)) throw new Error(`github download ${res.status}`);
      const size = Number(res.headers.get('content-length'));
      if (!Number.isSafeInteger(size) || size <= 0 || (range && size !== range.bytes)) throw new Error('github download with a wrong length');
      return { body: res.body, size };
    },
  };
}
