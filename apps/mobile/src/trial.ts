// Trial builds (EXPO_PUBLIC_MAP_TRIAL=1) work before our own server exists: nobody signs in, and the maps come
// straight from the public releases of zia-maps. Every other build never runs this and only talks to our server.
import { newer } from './maps/pack';

export const TRIAL = process.env.EXPO_PUBLIC_MAP_TRIAL === '1';
const REPO = 'sxingxian/zia-maps';

const answers: Record<string, unknown> = { '/me': { id: 'trial', email: '', displayName: null }, '/spaces': [] };
export function trialApi<T>(path: string): T {
  if (!(path in answers)) throw new Error('not in the trial');
  return answers[path] as T;
}

let index: { of: string; packs: Map<string, { pack: string; offset: number; bytes: number }> } | undefined;

// Our server's path -> where the same bytes are on GitHub
export async function trialUrl(path: string, signal: AbortSignal): Promise<{ url: string; headers?: Record<string, string> } | { json: unknown }> {
  const [, , cc = '', version, file = ''] = path.split('/');
  const prefix = `refs/tags/${cc.toLowerCase()}-`;
  if (!version) {
    const refs = await (await fetch(`https://api.github.com/repos/${REPO}/git/matching-${prefix}`, { signal })).json() as { ref: string }[];
    const newest = refs.map((r) => r.ref.slice(prefix.length)).reduce((a, b) => (newer(b, a) ? b : a));
    return { json: { country: cc, version: newest } };
  }
  const release = `https://github.com/${REPO}/releases/download/${cc.toLowerCase()}-${version}`;
  if (!file.endsWith('.zip')) return { url: `${release}/${file}` };
  if (index?.of !== release) {
    const m = await (await fetch(`${release}/manifest.json`, { signal })).json() as { archives: { file: string; pack: string; offset: number; bytes: number }[] };
    index = { of: release, packs: new Map(m.archives.map((a) => [a.file, a])) };
  }
  const a = index.packs.get(file)!;
  return { url: `${release}/${a.pack}`, headers: { range: `bytes=${a.offset}-${a.offset + a.bytes - 1}` } };
}
