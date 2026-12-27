// Trials use a pretend lock, as their family is made up. So that the real one is tried on a real Android all the same, it says
// a word to itself when the chat opens (scripts/trial-emulator.sh waits for the line)
import { File, Paths } from 'expo-file-system';
import { printOf } from '../print';
import { real } from './lock';

export async function tryLock() {
  if (!real) return;
  const ask = async (q: object) => { const a = (await real!(q)) as any; if (a?.fault) throw new Error(a.fault); return a; };
  const start = Date.now(), space = 'try', key = `${'A'.repeat(43)}=`, [a, b, c] = ['a', 'b', 'c'].map((n) => new File(Paths.cache, `try ${n}`)) as [File, File, File];
  const path = (f: File) => decodeURIComponent(f.uri.replace(/^file:\/\//, ''));
  try {
    const { phone } = await ask({ do: 'me', user: 'trial' }), { s } = await ask({ do: 'start', space });
    await ask({ do: 'hear', space, rows: [{ id: 'lock:1', kind: 'lock', by: 'trial', at: 1, rev: 1, s, phone }] });
    const m = await ask({ do: 'seal', space, id: 'm', kind: 'msg', data: '{"text":"héllo 👋"}' });
    const { things } = await ask({ do: 'hear', space, rows: [{ id: 'm', kind: 'msg', by: 'trial', at: 2, rev: 2, s: m.s, c: m.c }] });
    if (m.s.includes('hé') || things[0].data.text !== 'héllo 👋') throw new Error('words');
    await a.write(new Uint8Array(1_000_000).fill(7));
    const { print } = await ask({ do: 'pack', from: path(a), to: path(b), key, n: 0 });
    if (print !== (await printOf(await b.bytes()))) throw new Error('print');
    await ask({ do: 'unpack', from: path(b), to: path(c), key, n: 0 });
    if ((await printOf(await c.bytes())) !== (await printOf(await a.bytes()))) throw new Error('file');
    await ask({ do: 'forget' });
    console.log(`trial: lock works, ${Date.now() - start} ms`);
  } catch (e) { console.log(`trial: lock FAILED ${(e as Error).message}`); } finally { for (const f of [a, b, c]) if (f.exists) f.delete(); }
}
