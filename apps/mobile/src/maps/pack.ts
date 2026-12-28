// What is in a country's map pack and which parts a place needs. No phone APIs here, so it is tested in Node.
// Pack format: sxingxian/zia-maps pipeline/package.py (format 4).

export type Lod = 'island' | 'area' | 'street';
export type Look = 'full' | 'light'; // which map this phone shows: light is the same one without its finest level
export type Place = { name: string; lon: number; lat: number };
export type Archive = { file: string; lod: Lod; size: number; block: [number, number]; bytes: number; sha256: string };
export type Manifest = {
  country: string; version: string; origin: [number, number]; lods: Record<Lod, { tile: number }>; archives: Archive[];
};

// How far around a place the first download reaches, in metres
export const REACH: Record<Lod, number> = { island: 50_000, area: 5_000, street: 2_000 };

export const needs = (look: Look | undefined, lod: Lod) => look !== 'light' || lod !== 'street';

const FILE = /^[a-z]{2}(-[a-z]{2})?_(island|area|street)_\d{1,3}_-?\d{1,6}_-?\d{1,6}\.zip$/;
const SHA = /^[0-9a-f]{64}$/;
const int = (n: unknown): n is number => Number.isSafeInteger(n);

// Throws on anything unexpected: a manifest decides what gets downloaded and where it goes.
export function parseManifest(text: string, country: string, version: string): Manifest {
  const m = JSON.parse(text);
  if (m?.format !== 4 || m.country !== country || m.version !== version) throw new Error('manifest is for another map');
  const lods = m.lods as Manifest['lods'];
  if (!(['island', 'area', 'street'] as const).every((l) => lods?.[l]?.tile > 0)) throw new Error('manifest has no levels');
  if (!Array.isArray(m.origin_lonlat) || !m.origin_lonlat.every(Number.isFinite)) throw new Error('manifest has no origin');
  const archives = (m.archives as Archive[]).map(({ file, lod, size, block, bytes, sha256 }) => {
    if (!FILE.test(file) || !file.startsWith(`${country.toLowerCase()}_${lod}_`) || !SHA.test(sha256) ||
        !int(size) || size < 1 || !int(block?.[0]) || !int(block?.[1]) || !int(bytes) || bytes < 1) throw new Error('manifest has a bad file');
    return { file, lod, size, block, bytes, sha256 };
  });
  return { country, version, origin: m.origin_lonlat, lods, archives };
}

// zia-maps pipeline/geo.py Proj: ellipsoidal Mercator, true scale at the origin's latitude. Metres, x east, y north.
const A = 6_378_137;
const E = 0.0818191908426215;
const rad = Math.PI / 180;
const iso = (phi: number) => {
  const es = E * Math.sin(phi);
  return Math.log(Math.tan(Math.PI / 4 + phi / 2) * ((1 - es) / (1 + es)) ** (E / 2));
};
// A few maps cross the date line (Fiji, Kiribati, Alaska): the short way round is the right one
const wrap = (lon: number) => (lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon);

const size = (p0: number) => (A * Math.cos(p0)) / Math.sqrt(1 - (E * Math.sin(p0)) ** 2);

export function project([lon0, lat0]: [number, number], lon: number, lat: number): [number, number] {
  const p0 = lat0 * rad;
  const k = size(p0);
  return [wrap(lon - lon0) * rad * k, (iso(lat * rad) - iso(p0)) * k];
}

export function unproject([lon0, lat0]: [number, number], x: number, y: number): [number, number] {
  const p0 = lat0 * rad;
  const k = size(p0);
  const t = Math.exp(-(y / k + iso(p0)));
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 6; i++) { const es = E * Math.sin(phi); phi = Math.PI / 2 - 2 * Math.atan(t * ((1 - es) / (1 + es)) ** (E / 2)); }
  return [wrap(lon0 + x / k / rad), phi / rad];
}
// Where another country's map lies on this one, and how much bigger it is drawn. Every map is the same
// Mercator, so this lines them up exactly.
export function beside(base: Manifest, m: Manifest) {
  const [x, y] = project(base.origin, ...m.origin);
  return { x, y, by: size(base.origin[1] * rad) / size(m.origin[1] * rad) };
}
export const spot = (m: Manifest, p: { lon: number; lat: number }) => project(m.origin, p.lon, p.lat);

// Archives any part of which is within reach of one of the places
export function around(m: Manifest, places: Place[]): Archive[] {
  const at = places.map((p) => ({ p: project(m.origin, p.lon, p.lat), scale: stretch(m.origin[1], p.lat) }));
  return m.archives.filter((a) => {
    const side = a.size * m.lods[a.lod].tile;
    const x = a.block[0] * side;
    const y = a.block[1] * side;
    return at.some(({ p, scale }) =>
      Math.hypot(Math.max(x - p[0], 0, p[0] - x - side), Math.max(y - p[1], 0, p[1] - y - side)) <= REACH[a.lod] * scale);
  });
}

// Mercator metres per real metre, so "2 km" stays 2 km far from the pack's origin
const stretch = (lat0: number, lat: number) => Math.cos(lat0 * rad) / Math.cos(lat * rad);

// "2026.12.21-9" < "2026.12.21-57"
export function newer(a: string, b: string) {
  const [da = '', na] = a.split('-');
  const [db = '', nb] = b.split('-');
  return da === db ? Number(na) > Number(nb) : da > db;
}

// The day a map was made, from its version
export const made = (version: string) => new Date(`${version.split('-')[0]!.replaceAll('.', '-')}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function km(a: { lon: number; lat: number }, b: { lon: number; lat: number }) {
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const mb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(bytes % 1e9 ? 1 : 0)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
export const amount = (got: number, of: number) => `${of >= 1e9 ? (got / 1e9).toFixed(1) : Math.round(got / 1e6)} of ${mb(of)}`;
