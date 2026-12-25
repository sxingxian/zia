// Live bus positions that are published as whole feeds (GTFS Realtime). The phone unpacks them: a feed is too much
// work for this Worker. data.gov.my takes 4 calls a minute in all, so one object in one place does the asking for
// everyone, and hands out what it has in between. Nobody's stop or line is ever part of a call.
import { DurableObject } from 'cloudflare:workers';
import { feedKeeper, type Feed } from './feedKeeper';

export const FEEDS: Record<string, Record<string, string>> = {
  MY: Object.fromEntries([
    ...['rapid-bus-kl', 'rapid-bus-mrtfeeder', 'rapid-bus-penang'].map((k) => [k, `prasarana?category=${k}`]),
    ...['kangar', 'alor-setar', 'kota-bharu', 'kuala-terengganu', 'ipoh', 'seremban-a', 'seremban-b', 'melaka', 'johor', 'kuching'].map((k) => [`mybas-${k}`, `mybas-${k}`]),
  ].map(([k, path]) => [k, `https://api.data.gov.my/gtfs-realtime/vehicle-position/${path}`])),
};

export class LiveFeeds extends DurableObject {
  private keep = feedKeeper((url) => fetch(url, { signal: AbortSignal.timeout(8_000) }), Date.now);
  get(url: string): Promise<Feed | null> { return this.keep(url); }
}
export type AskFeed = (country: string, name: string) => Promise<Feed | null>;
export const liveFeeds = (ns: DurableObjectNamespace<LiveFeeds>): AskFeed => async (country, name) => {
  const url = FEEDS[country]?.[name];
  return url ? ((await ns.get(ns.idFromName(country)).get(url)) as Feed | null) : null;
};
