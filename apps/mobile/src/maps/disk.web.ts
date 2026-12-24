// Where map files live in a browser: its private file system (OPFS)
const dir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('maps', { create: true });
const missing = (e: unknown) => { if ((e as Error).name !== 'NotFoundError') throw e; return null; };

export const disk = {
  async list() {
    const out: { name: string; bytes: number }[] = [];
    for await (const h of (await dir() as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) if (h.kind === 'file') out.push({ name: h.name, bytes: (await (h as FileSystemFileHandle).getFile()).size });
    return out;
  },
  async read(name: string) {
    const h = await (await dir()).getFileHandle(name).catch(missing);
    return h ? new Uint8Array(await (await h.getFile()).arrayBuffer()) : null;
  },
  async write(name: string, b: Uint8Array) {
    const w = await (await (await dir()).getFileHandle(name, { create: true })).createWritable();
    await w.write(b as Uint8Array<ArrayBuffer>);
    await w.close();
  },
  async remove(name: string) {
    await (await dir()).removeEntry(name).catch(missing);
  },
};
export async function free() {
  const { quota, usage } = await navigator.storage.estimate();
  return quota === undefined ? Infinity : quota - (usage ?? 0);
}
export const load = async () => localStorage.getItem('zia.maps');
export const save = async (s: string) => localStorage.setItem('zia.maps', s);
