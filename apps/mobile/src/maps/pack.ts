// What is in a country's map pack and which parts a place needs. No phone APIs here, so it is tested in Node.
// Pack format: sxingxian/zia-maps pipeline/package.py (format 4).

export type Lod = 'island' | 'area' | 'street';
export type FlatLod = 'wide' | 'near'; // of the 2D map: all of the country from high up, and the streets
export type Look = 'full' | 'light' | 'flat'; // which map this phone shows: light is the full one without its finest level, flat the 2D one
export type Place = { name: string; lon: number; lat: number };
export type Archive<L = Lod> = { file: string; lod: L; size: number; block: [number, number]; bytes: number; sha256: string };
export type Manifest = {
  country: string; version: string; origin: [number, number]; lods: Record<Lod, { tile: number }>; archives: Archive[];
  flat?: { archives: Archive<FlatLod>[]; zooms: Record<FlatLod, [number, number]> }; // a block of it is made of web map tiles of the first zoom
};

// How far around a place the first download reaches, in metres
export const REACH: Record<Lod | FlatLod, number> = { island: 50_000, area: 5_000, street: 2_000, wide: 50_000, near: 5_000 };

const FLAT: readonly string[] = ['wide', 'near'];
export const needs = (look: Look | undefined, lod: Lod | FlatLod) => (look === 'flat' ? FLAT.includes(lod) : !FLAT.includes(lod) && (look !== 'light' || lod !== 'street'));
export const everything = (m: Manifest): Archive<Lod | FlatLod>[] => [...m.archives, ...(m.flat?.archives ?? [])];

const FILE = /^[a-z]{2}(-[a-z]{2})?_(island|area|street|wide|near)_\d{1,3}_-?\d{1,6}_-?\d{1,6}\.zip$/;
const SHA = /^[0-9a-f]{64}$/;
const int = (n: unknown): n is number => Number.isSafeInteger(n);

// Throws on anything unexpected: a manifest decides what gets downloaded and where it goes.
export function parseManifest(text: string, country: string, version: string): Manifest {
  const m = JSON.parse(text);
  if (m?.format !== 4 || m.country !== country || m.version !== version) throw new Error('manifest is for another map');
  const lods = m.lods as Manifest['lods'];
  if (!(['island', 'area', 'street'] as const).every((l) => lods?.[l]?.tile > 0)) throw new Error('manifest has no levels');
  if (!Array.isArray(m.origin_lonlat) || !m.origin_lonlat.every(Number.isFinite)) throw new Error('manifest has no origin');
  const list = <L extends Lod | FlatLod>(from: Archive<L>[], levels: readonly string[]) => from.map(({ file, lod, size, block, bytes, sha256 }): Archive<L> => {
    if (!FILE.test(file) || !levels.includes(lod) || !file.startsWith(`${country.toLowerCase()}_${lod}_`) || !SHA.test(sha256) ||
        !int(size) || size < 1 || !int(block?.[0]) || !int(block?.[1]) || !int(bytes) || bytes < 1) throw new Error('manifest has a bad file');
    return { file, lod, size, block, bytes, sha256 };
  });
  const archives = list(m.archives as Archive[], ['island', 'area', 'street']);
  if (!m.flat) return { country, version, origin: m.origin_lonlat, lods, archives };
  const { wide, near } = m.flat.zooms ?? {};
  if (![wide, near].every((z) => int(z?.[0]) && int(z?.[1]) && z[0] >= 0 && z[1] >= z[0] && z[1] <= 16)) throw new Error('manifest has no zooms');
  return { country, version, origin: m.origin_lonlat, lods, archives, flat: { archives: list(m.flat.archives as Archive<FlatLod>[], FLAT), zooms: { wide, near } } };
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

// The ground of an archive, in the pack's metres: west, south, east, north
export function box(m: Manifest, { lod, size: n, block: [i, j] }: Archive<Lod | FlatLod>): [number, number, number, number] {
  if (lod !== 'wide' && lod !== 'near') { const side = n * m.lods[lod].tile; return [i * side, j * side, (i + 1) * side, (j + 1) * side]; }
  const all = 2 ** m.flat!.zooms[lod][0]; // web tiles count east from 180 W and south from the top
  const [middle, north] = project(m.origin, ((i + 0.5) * n / all) * 360 - 180, webLat(j * n / all)), south = project(m.origin, m.origin[0], webLat((j + 1) * n / all))[1];
  const half = project(m.origin, m.origin[0] + 90, m.origin[1])[0] * 2 * (n / all); // from its middle, as `project` goes the short way round
  const x = n < all ? middle : 0; // a small country's block may be the whole world
  return [x - half, south, x + half, north];
}
// The web's own Mercator, 0 to 1 from the top left of the world: MapLibre's
const webLat = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / rad;
export const web = ({ lon, lat }: { lon: number; lat: number }): [number, number] => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2];
export const unweb = (x: number, y: number) => ({ lon: x * 360 - 180, lat: webLat(y) });

// Archives any part of which is within reach of one of the places
export function around(m: Manifest, places: Place[]): Archive<Lod | FlatLod>[] {
  const at = places.map((p) => ({ p: project(m.origin, p.lon, p.lat), scale: stretch(m.origin[1], p.lat) }));
  return everything(m).filter((a) => {
    const [w, s, e, n] = box(m, a);
    return at.some(({ p, scale }) => Math.hypot(Math.max(w - p[0], 0, p[0] - e), Math.max(s - p[1], 0, p[1] - n)) <= REACH[a.lod] * scale);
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
