// Where map files live in a browser: its private file system (OPFS)
const missing = (e: unknown) => { if ((e as Error).name !== 'NotFoundError') throw e; return null; };

const folder = (name: string) => {
  const dir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
  return {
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
};
export const disk = folder('maps');
export const fetchTo = (_folder: string) => undefined; // a browser has no such way
export const spaceFiles = folder('space'); // the Earth's pictures (space.ts)
export async function free() {
  const { quota, usage } = await navigator.storage.estimate();
  return quota === undefined ? Infinity : quota - (usage ?? 0);
}
export const load = async () => localStorage.getItem('zia.maps');
export const save = async (s: string) => localStorage.setItem('zia.maps', s);
