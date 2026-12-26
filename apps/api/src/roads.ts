// The roads of an area, for directions that a phone works out by itself. zia-maps builds them every month (roads/build.py)
// and publishes them as a release: roads-sg-2026.12.25-3 holds manifest.json, manifest.sig once there is a key, and a pack
// with the files. Phones get them from here, never from GitHub. Which area a phone holds is all this server learns.
import type { Keep } from './bus';
import { archiveIndex, type Archive, type MapSource } from './maps';
import { shelved, type Shelf } from './plans';

export const ROAD_AREAS = ['SG', 'MY', 'MY-EA', 'HK', 'TW']; // zia-maps roads/areas.json
const FILE = /^[a-z]{2}(-[a-z]{2})?_(roads_[0-2]_\d{1,7}\.gph|names_\d{1,7}\.json)\.gz$/;
export const ROAD_FILE = new RegExp(`^manifest\\.(json|sig)$|${FILE.source}`);

export type Roads = {
  version(area: string): Promise<string | null>;
  file(area: string, version: string, name: string): Promise<Response | null>;
};

export const releaseRoads = (source: MapSource, keep: Keep, shelf: () => Shelf): Roads => {
  const indexes = new Map<string, Map<string, Archive>>();
  async function file(area: string, version: string, name: string): Promise<Response | null> {
    let at: Archive | undefined;
    if (name.endsWith('.gz')) {
      const id = `${area}/${version}`;
      if (!indexes.has(id)) {
        const m = await file(area, version, 'manifest.json');
        if (!m) return null;
        indexes.clear(); // one area at a time is enough
        indexes.set(id, archiveIndex(await m.text(), 1, FILE));
      }
      if (!(at = indexes.get(id)?.get(name))) return null;
    }
    const type = at ? 'application/gzip' : name.endsWith('.json') ? 'application/json' : 'text/plain';
    return shelved(shelf(), `roads/${area}/${version}/${name}`, type, () => source.download(`roads-${area}`, version, at?.pack ?? name, at));
  }
  return { version: (area) => keep(`roads/${area}`, 3600, () => source.latestVersion(`roads-${area}`)), file };
};
