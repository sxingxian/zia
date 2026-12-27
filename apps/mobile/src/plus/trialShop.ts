// A pretend till for the test app: nothing is paid. "Manage in Google Play" goes to the next thing that can happen to
// a subscription, so that all of them can be looked at.
import type { Plus } from '@zia/shared';
import type { Shop } from './shop.web';

const DAY = 86_400_000;
const none: Plus = { state: 'none', until: null, renews: false, account: 'trial', ready: true };
let now: Plus = none, since = 0;
const all: Record<string, () => Plus> = {
  on: () => ({ ...now, state: 'on', until: Date.now() + 31 * DAY, renews: true }),
  unpaid: () => ({ ...now, state: 'unpaid', until: Date.now() + 7 * DAY }),
  ending: () => ({ ...now, state: 'on', until: Date.now() + 31 * DAY, renews: false }),
  pending: () => ({ ...now, state: 'pending', until: null }),
};
const set = (to: string) => { now = all[to]!(); since = Date.now(); };
export function trialPlus(bought: boolean): Plus {
  if (bought) set('on');
  if (now.state === 'pending' && Date.now() - since > 60_000) set('on');
  return now;
}
export const trialShop: Shop = {
  here: true,
  price: async () => ({ price: 'S$4.90 each month', offer: 'trial' }),
  buy: async () => { await new Promise((r) => setTimeout(r, 900)); return 'trial'; },
  mine: async () => [],
  manage: async () => set(now.state === 'unpaid' ? 'ending' : now.renews ? 'unpaid' : 'pending'),
};
