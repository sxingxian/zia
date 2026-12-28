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
  part(key: string, at: Range | { last: number }): Promise<{ bytes: Uint8Array; size: number } | null>; // some bytes of a file, or its last ones; size: of the whole file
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
const ARCHIVE = /^[a-z]{2}(-[a-z]{2})?_(island|area|street|wide|near)_\d{1,3}_-?\d{1,6}_-?\d{1,6}\.zip$/;
export const FILE = new RegExp(`^manifest\\.(json|sig)$|${ARCHIVE.source}`);
export const PACK = /^[a-z]{2}(-[a-z]{2})?_\d{1,3}\.pack$/;
const MAX_ARCHIVE = 256 * 1024 * 1024;
export const RECHECK_MS = 6 * 3600 * 1000;
export const key = (country: string, version: string, file = '') => `packs/${country}/${version}/${file}`;

const tag = (country: string, version: string) => `${country.toLowerCase()}-${version}`;

// Where each archive sits, from a small manifest (the roads, see roads.ts). Entries that don't look right are left out,
// so a bad manifest can't make the server fetch other files or huge ranges.
export function archiveIndex(manifest: string, format: number, name: RegExp): Map<string, Archive> {
  const out = new Map<string, Archive>();
  let m: { format?: number; archives?: { file: string; pack: string; offset: number; bytes: number }[] } | null;
  try {
    m = JSON.parse(manifest);
  } catch {
    return out; // a broken manifest serves no archives
  }
  if (m?.format !== format || !Array.isArray(m.archives)) return out;
  for (const a of m.archives) if (right(a, name)) out.set(a.file, { pack: a.pack, offset: a.offset, bytes: a.bytes });
  return out;
}
const right = (a: Archive & { file: string }, name: RegExp) => typeof a.file === 'string' && name.test(a.file) && typeof a.pack === 'string' && PACK.test(a.pack) &&
  Number.isSafeInteger(a.offset) && a.offset >= 0 && Number.isSafeInteger(a.bytes) && a.bytes > 0 && a.bytes <= MAX_ARCHIVE;

// ---------- single tiles, for the page of a shared trip (trips.ts) ----------
// A phone takes whole archives and keeps them; a page only wants the tiles around one place, and only the lighter levels.
export type Tiles = { find(file: string): Archive | undefined; origin: [number, number]; tile: { island: number; area: number } };
// A big country's manifest is over 1 MB. To read all of it takes longer than Cloudflare's free plan gives one request (10 ms),
// so an archive is looked up in the text and only its own few words are read. The packer writes no spaces (zia-maps package.py).
export function readManifest(text: string): Tiles {
  const list = (after: number): [number, number] => { const from = text.indexOf('"archives":[', after); return [from, from < 0 ? -1 : text.indexOf('}]', from)]; };
  const solid = list(0), at2d = solid[1] < 0 ? -1 : text.indexOf('"flat":{', solid[1]), flat: [number, number] = at2d < 0 ? [-1, -1] : list(at2d); // the 2D map has a list of its own, after it
  let small = text;
  for (const [from, to] of [flat, solid]) if (to >= 0) small = `${small.slice(0, from)}"archives":[]${small.slice(to + 2)}`; // the later one first, so that the places still count
  let m: { format?: number; origin_lonlat?: [number, number]; lods?: Record<string, { tile: number }> } | null = null;
  try { m = JSON.parse(small); } catch { /* then it holds nothing */ }
  const side = (lod: string) => Number(m?.lods?.[lod]?.tile) || 0;
  return {
    origin: m?.origin_lonlat ?? [0, 0], tile: { island: side('island'), area: side('area') },
    find(file) {
      const [from, to] = /_(wide|near)_/.test(file) ? flat : solid;
      const at = m?.format === 4 && ARCHIVE.test(file) && to >= 0 ? text.indexOf(`{"file":"${file}"`, from) : -1;
      if (at < 0 || at > to) return undefined;
      try { const a = JSON.parse(text.slice(at, text.indexOf('}', at) + 1)); return right(a, ARCHIVE) ? { pack: a.pack, offset: a.offset, bytes: a.bytes } : undefined; } catch { return undefined; }
    },
  };
}
// The archive that would hold a tile, if the country has anything there
const SIZES = [1, 2, 4, 8, 16, 32, 64, 128, 256]; // tiles along a side of an archive
export function archiveOf({ find }: Tiles, cc: string, lod: string, i: number, j: number) {
  for (const s of SIZES) {
    const name = `${cc.toLowerCase()}_${lod}_${s}_${Math.floor(i / s)}_${Math.floor(j / s)}.zip`;
    if (find(name)) return name;
  }
  return null;
}
// What an archive (a zip without compression) holds and where, from its last bytes
const TAIL = 64 * 1024;
export async function openArchive(store: MapStore, k: string): Promise<Map<string, Range> | null> {
  let end = await store.part(k, { last: TAIL });
  if (!end) return null;
  const { size } = end, v = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const e = end.bytes.length - 22; // the packer writes no comment, so this record is always last
  if (e < 0 || v(end.bytes).getUint32(e, true) !== 0x06054b50) throw new Error('not a map archive');
  const n = v(end.bytes).getUint16(e + 10, true), from = v(end.bytes).getUint32(e + 16, true);
  if (size - from > end.bytes.length) end = (await store.part(k, { offset: from, bytes: size - from }))!;
  const b = end.bytes, d = v(b), out = new Map<string, Range>();
  for (let at = from - (size - b.length), c = 0; c < n; c++) {
    if (d.getUint32(at, true) !== 0x02014b50 || d.getUint16(at + 10, true) !== 0) throw new Error('bad map archive');
    const [name, more] = [d.getUint16(at + 28, true), d.getUint16(at + 30, true) + d.getUint16(at + 32, true)];
    out.set(new TextDecoder().decode(b.subarray(at + 46, at + 46 + name)), { offset: d.getUint32(at + 42, true), bytes: d.getUint32(at + 24, true) });
    at += 46 + name + more;
  }
  return out;
}
export async function readEntry(store: MapStore, k: string, { offset, bytes }: Range) {
  const spare = 30 + 200; // the entry's own header comes first: 30 bytes and its name
  const p = await store.part(k, { offset, bytes: bytes + spare });
  if (!p) return null;
  const d = new DataView(p.bytes.buffer, p.bytes.byteOffset), start = 30 + d.getUint16(26, true) + d.getUint16(28, true);
  if (d.getUint32(0, true) !== 0x04034b50 || start > spare || start + bytes > p.bytes.length) throw new Error('bad map archive');
  return p.bytes.subarray(start, start + bytes);
}

// R2 binding as a MapStore
export function r2Store(b: R2Bucket): MapStore {
  return {
    async get(k) {
      const o = await b.get(k);
      return o ? { body: o.body, size: o.size } : null;
    },
    async part(k, at) {
      const o = await b.get(k, { range: 'last' in at ? { suffix: at.last } : { offset: at.offset, length: at.bytes } });
      return o ? { bytes: new Uint8Array(await o.arrayBuffer()), size: o.size } : null;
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
