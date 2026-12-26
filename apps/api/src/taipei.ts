// Taipei and New Taipei publish the times of all their stops in one piece, some 30,000 signs for each city. That is
// too much work for this Worker, so the object that keeps the feeds (feeds.ts) reads them and answers stop by stop.
// at.json of zia-maps (bus/taipei.py) says which signs stand at a stop, and for which line.
import type { BusLine } from '@zia/shared';
import type { Feed } from './feedKeeper';

const CITIES = ['blobbus', 'ntpcbus'].map((c) => `https://tcgbusfs.blob.core.windows.net/${c}/GetEstimateTime.gz`);
export type Signs = { lines: [no: string, key: string][]; at: Record<string, number[]> }; // at: sign, line, sign, line, …
type Soon = Map<number, { at: number; live: boolean }>; // by sign
type Said = { EssentialInfo: { UpdateTime: string }; BusInfo: { StopID: number; EstimateTime: string; GoBack: string }[] };

export async function soon(gz: Uint8Array<ArrayBuffer>): Promise<Soon> {
  const said = (await new Response(new Response(gz).body!.pipeThrough(new DecompressionStream('gzip'))).json()) as Said;
  const made = Date.parse(`${said.EssentialInfo.UpdateTime.replaceAll('/', '-').replace(' ', 'T')}+08:00`);
  if (Number.isNaN(made)) throw new Error('taipei: no time');
  const out: Soon = new Map();
  for (const b of said.BusInfo) {
    const s = Number(b.EstimateTime); // below 0: not on its way yet, passes by, the last one is gone, none today
    // 0 and 1 are the ways of a bus that is out there; 2 has not left yet, so its time is only the plan
    if (b.EstimateTime !== '' && s >= 0) out.set(Number(b.StopID), { at: made + s * 1000, live: b.GoBack === '0' || b.GoBack === '1' });
  }
  return out;
}

export function taipeiBoard(get: (url: string) => Promise<Feed | null>, signsOf: (version: string) => Promise<Signs>, now = () => Date.now()) {
  const read = new Map<string, { at: number; soon: Promise<Soon> }>(); // each feed is unpacked once
  let signs: { version: string; s: Promise<Signs> } | undefined;
  return async (version: string, stop: string): Promise<BusLine[]> => {
    if (signs?.version !== version) {
      const s = signsOf(version);
      signs = { version, s };
      s.catch(() => { if (signs?.s === s) signs = undefined; });
    }
    const [{ lines, at }, ...cities] = await Promise.all([signs.s, ...CITIES.map(async (url) => {
      const f = await get(url);
      if (!f) return null;
      if (read.get(url)?.at !== f.at) read.set(url, { at: f.at, soon: soon(f.bytes) });
      return read.get(url)!.soon.catch((e) => { console.error('bus feed:', (e as Error).message); return null; });
    })]);
    if (!cities.some(Boolean)) throw new Error('taipei: no times');
    const here = Object.hasOwn(at, stop) ? at[stop]! : [];
    const out = new Map<string, BusLine>();
    for (let i = 0; i < here.length; i += 2) {
      const bus = cities[0]?.get(here[i]!) ?? cities[1]?.get(here[i]!);
      const line = lines[here[i + 1]!];
      if (!bus || !line || bus.at < now() - 60_000) continue; // it has left since this was published
      const l = out.get(line[1]) ?? { no: line[0], to: line[1], times: [] };
      l.times.push({ ...bus, load: null, place: null }); // it never says how full, nor where
      out.set(line[1], l);
    }
    for (const l of out.values()) l.times.sort((x, y) => x.at - y.at).splice(3);
    return [...out.values()];
  };
}
