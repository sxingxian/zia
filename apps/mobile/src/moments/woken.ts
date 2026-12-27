// Someone in the family waits for a photo or a file of the chat that this phone has, and Zia is closed here. Our server wakes it for
// a moment (tasks.ts): it hands on what is asked for and goes back to sleep. It says nothing else, and no place.
import type { Want } from '@zia/shared';

export type Deps = {
  me(): Promise<string | null>; // whoever is signed in
  open(me: string): void; // their photos and files
  body(space: string, id: string, size: Want['size']): Promise<{ body: Blob; done(): void } | null>;
  line(space: string, on: { open(): void; message(text: string): void; close(): void }): Promise<{ send(text: string): void; close(): void }>;
  give(space: string, w: Want, body: Blob): Promise<unknown>;
  wait(ms: number, f: () => void): () => void;
};
export const QUIET = 8_000, MOST = 25_000; // phones end a closed app that stays up for longer
const busy = new Set<string>();

export async function handOn(space: string, d: Deps): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(space) || busy.has(space)) return;
  busy.add(space);
  try {
    const me = await d.me();
    if (!me) return;
    d.open(me);
    await new Promise<void>((done) => {
      let line: { send(text: string): void; close(): void } | null = null, over = false, opened = false, giving = 0, quiet = () => {};
      const end = () => { if (over) return; over = true; quiet(); most(); line?.close(); done(); };
      const most = d.wait(MOST, end);
      const rest = () => { quiet(); if (!over && !giving) quiet = d.wait(QUIET, end); };
      const hello = () => { if (line && opened) line.send(JSON.stringify({ awake: true })); };
      rest();
      d.line(space, {
        open: () => { opened = true; hello(); },
        close: end,
        message: (text) => {
          let m: { want?: Want };
          try { m = JSON.parse(text) as { want?: Want }; } catch { return; }
          if (over || !m.want) return;
          const w = m.want;
          giving++; quiet();
          void d.body(space, w.id, w.size).catch(() => null).then(async (it) => {
            if (over) return it?.done();
            line?.send(JSON.stringify(it ? { have: w.ask } : { lack: w.ask }));
            if (it) await d.give(space, w, it.body).catch(() => undefined).finally(() => it.done());
          }).finally(() => { giving--; rest(); });
        },
      }).then((l) => { line = l; if (over) l.close(); else hello(); }, end);
    });
  } finally { busy.delete(space); }
}
