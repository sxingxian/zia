// The lock of the family chat (modules/zia-lock): one question in, one answer out. Keys and opened messages stay in there.
import { requireOptionalNativeModule } from 'expo';
import { TRIAL, trialLock } from '../trial';

const native = requireOptionalNativeModule<{ ask(question: string): Promise<string> }>('ZiaLock');
export const real: ((question: object) => Promise<unknown>) | null = native && (async (q) => JSON.parse(await native.ask(JSON.stringify(q))));
// Null: a browser may be anyone's, so it has no chat
export const lock: ((question: object) => Promise<unknown>) | null = TRIAL ? trialLock : real;

export async function ask<T>(q: object): Promise<T> {
  const a = lock && ((await lock(q)) as (T & { fault?: string }) | null);
  if (!a || a.fault) throw new Error(`${(q as { do: string }).do}: ${a?.fault ?? 'no lock'}`);
  return a;
}
// What a photo or file of a message is locked with. It works while Zia is closed, too
export async function keyOf(space: string, id: string, part: boolean): Promise<string | null> {
  const p = lock && ((await lock({ do: 'proof', space, id })) as { data?: string } | null), d = p?.data && (JSON.parse(p.data) as { pic?: { key: string }; file?: { key: string }; video?: { key: string }; key?: string });
  return (d && (part ? d.video?.key ?? d.file?.key ?? d.key : d.pic?.key)) || null;
}
