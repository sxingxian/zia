// Buying Zia Plus. A purchase counts once our server has heard of it, so what was bought is told again, at the next
// start or when Zia comes to the front, until it has.
import { AppState } from 'react-native';
import type { Plus } from '@zia/shared';
import { api, HttpError } from '../api';
import { shelf } from '../things/disk';
import { shop } from './shop';

const WAITS = 'plus.out'; // on the phone while a purchase may not have reached our server
let buying = false;
export const read = () => api<Plus>('/me/plus');
const tell = (token: string) => api<Plus>('/me/plus', { body: { token } });

async function told(token: string) {
  const p = await tell(token);
  await shelf.save(WAITS, null);
  return p;
}
export async function buy(offer: string, account: string): Promise<Plus | null> {
  await shelf.save(WAITS, '1');
  buying = true; // so that the look below does not end the wait while Google Play is in front
  try {
    const token = await shop.buy(offer, account).catch(async (e: unknown) => { await shelf.save(WAITS, null); throw e; });
    if (token === null) { await shelf.save(WAITS, null); return null; }
    return await told(token);
  } finally { buying = false; }
}
// What this phone's Google account has bought before, for a new phone or a purchase that got stuck. Null: nothing
export async function restore(): Promise<Plus | null> {
  let [best, wrong]: [Plus | null, unknown] = [null, null];
  for (const token of await shop.mine()) {
    try { best = await told(token); } catch (e) { wrong = e; }
  }
  if (!best && wrong) throw wrong;
  return best;
}

export function startPlus() {
  if (!shop.here) return undefined;
  let busy = false;
  const go = async () => {
    if (busy || buying || AppState.currentState !== 'active') return;
    busy = true;
    try { if (await shelf.load(WAITS)) { if (!(await restore())) await shelf.save(WAITS, null); } } catch (e) {
      if (e instanceof HttpError && e.code === 'not_yours') await shelf.save(WAITS, null).catch(() => undefined);
    } finally { busy = false; }
  };
  const first = setTimeout(() => void go(), 5_000), ear = AppState.addEventListener('change', () => void go());
  return () => { clearTimeout(first); ear.remove(); };
}
