// Google Play's till. It gives the price and takes the money; our server then asks Google whether it is paid, and tells
// Google that we have it. This phone never does, so a payment that our server did not hear of is given back.
import { Linking, Platform } from 'react-native';
import { ErrorCode, fetchProducts, getAvailablePurchases, initConnection, purchaseErrorListener, purchaseUpdatedListener, requestPurchase, type ProductSubscriptionAndroid } from 'expo-iap';
import { PLUS } from '@zia/shared';
import { TRIAL } from '../trial';
import { plain } from './plus';
import type { Shop } from './shop.web';
import { trialShop } from './trialShop';

let open: Promise<unknown> | undefined;
const connect = () => (open ??= initConnection().catch((e: unknown) => { open = undefined; throw e; }));

const play: Shop = {
  here: Platform.OS === 'android', // Apple's till comes with the iPhone app
  async price() {
    await connect();
    const [p] = (await fetchProducts({ skus: [PLUS.product], type: 'subs' })) as ProductSubscriptionAndroid[] ?? [];
    return p ? plain(p.subscriptionOffers) : null;
  },
  async buy(offer, account) {
    await connect();
    return new Promise((done, fail) => {
      const ears = [
        purchaseUpdatedListener((p) => { if (p.productId === PLUS.product && p.purchaseToken) end(() => done(p.purchaseToken!)); }),
        purchaseErrorListener((e) => end(() => (e.code === ErrorCode.UserCancelled ? done(null) : fail(e)))),
      ];
      const end = (how: () => void) => { for (const x of ears) x.remove(); how(); };
      requestPurchase({ type: 'subs', request: { google: { skus: [PLUS.product], subscriptionOffers: [{ sku: PLUS.product, offerToken: offer }], obfuscatedAccountId: account } } })
        .catch((e: { code?: string }) => end(() => (e.code === ErrorCode.UserCancelled ? done(null) : fail(e))));
    });
  },
  async mine() {
    await connect();
    return (await getAvailablePurchases({ includeSuspendedAndroid: true })).filter((p) => p.productId === PLUS.product && p.purchaseToken).map((p) => p.purchaseToken!);
  },
  manage: () => Linking.openURL(`https://play.google.com/store/account/subscriptions?sku=${PLUS.product}&package=${PLUS.app}`),
};
export const shop: Shop = TRIAL ? trialShop : play;
