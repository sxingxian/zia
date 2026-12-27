// Fetches a tile and unpacks it away from the page's own thread, so that the map never makes the page stutter.
import make from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js';
import wasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import { startDraco, unpackWith, type Draco } from '../../mobile/src/map/draco.ts';
import { openTile } from '../../mobile/src/map/tile.ts';

export type Ask = { id: number; url: string; token: string; cx: number; cz: number };
export type Got = { id: number; data?: Uint8Array<ArrayBuffer>; materials?: string[]; failed?: boolean }; // no data: open sea

let draco: Promise<Draco> | undefined;
self.onmessage = async ({ data: { id, url, token, cx, cz } }: MessageEvent<Ask>) => {
  const say = (g: Omit<Got, 'id'>) => self.postMessage({ id, ...g } satisfies Got, { transfer: g.data ? [g.data.buffer] : [] });
  try {
    const res = await fetch(url, { headers: { authorization: `Trip ${token}` }, credentials: 'omit' });
    if (res.status === 204) return say({});
    if (!res.ok) throw new Error(String(res.status));
    const p = openTile(new Uint8Array(await res.arrayBuffer()));
    draco ??= fetch(wasm).then((r) => r.arrayBuffer()).then((b) => startDraco(make, b));
    say({ data: unpackWith(await draco, p.bin, p.specs, cx, cz) as Uint8Array<ArrayBuffer>, materials: p.materials });
  } catch { say({ failed: true }); }
};
