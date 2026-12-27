// A browser may be anyone's, so files are only in its memory
import { FILE } from '@zia/shared';
import type { From } from '../moments/files';
import type { Kept } from '../moments/moments';
const held = new Map<string, From & { parts: Uint8Array[]; name: string; uri: string | null }>();
const blob = (parts: Uint8Array[]) => new Blob(parts as Uint8Array<ArrayBuffer>[], { type: 'application/octet-stream' }); // never shown inside our own page
const link = (id: string) => { const h = held.get(id)!, a = document.createElement('a'); a.href = h.uri!; a.download = h.name; a.click(); };
export const papers = {
  start(_me: string) { /* nothing is kept */ },
  find: (id: string): string | null => held.get(id)?.uri ?? null,
  got: (id: string): number | null => { const h = held.get(id); return h && !h.uri ? h.parts.reduce((n, p) => n + p.length, 0) : null; },
  fits: (_bytes: number) => true,
  begin(id: string, from: From) { if (!held.has(id)) held.set(id, { ...from, parts: [], name: '', uri: null }); },
  async add(id: string, b: Uint8Array, name: string, last: boolean) { const h = held.get(id); if (!h || h.uri) return; h.parts.push(b); h.name = name; if (last) h.uri = URL.createObjectURL(blob(h.parts)); },
  async take(id: string, from: From, uri: string, name: string) {
    const b = new Uint8Array(await (await fetch(uri)).arrayBuffer()), parts: Uint8Array[] = [];
    for (let i = 0; i < b.length; i += FILE.piece) parts.push(b.slice(i, i + FILE.piece));
    held.set(id, { ...from, parts, name, uri: URL.createObjectURL(blob(parts)) });
    return b.length;
  },
  piece: (id: string, n: number): Uint8Array | null => held.get(id)?.parts[n] ?? null,
  handed: (space: string, id: string, n: number) => (held.get(id)?.space === space && papers.find(id) ? papers.piece(id, n) : null),
  forget(id: string) { const h = held.get(id); if (h?.uri) URL.revokeObjectURL(h.uri); held.delete(id); },
  keep(stays: (k: Kept) => boolean) { for (const [id, { space, by }] of [...held]) if (!stays({ space, by, id, at: Date.now() })) papers.forget(id); },
  anyKept: () => false,
  clear() { for (const id of [...held.keys()]) papers.forget(id); },
  sizeOf: (_uri: string) => 0,
  open: async (id: string) => link(id),
  save: async (id: string) => { link(id); return true; },
};
