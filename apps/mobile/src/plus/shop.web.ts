// Nothing is sold in a browser
import { Linking } from 'react-native';
import { PLUS } from '@zia/shared';
import { TRIAL } from '../trial';
import { trialShop } from './trialShop';

export type Shop = {
  here: boolean; // whether this device can buy at all
  price(): Promise<{ price: string; offer: string } | null>;
  buy(offer: string, account: string): Promise<string | null>; // Google's name for the purchase; null: they changed their mind
  mine(): Promise<string[]>; // what was bought with the Google account of this phone
  manage(): Promise<unknown>;
};
const none: Shop = {
  here: false, price: async () => null, buy: async () => null, mine: async () => [],
  manage: () => Linking.openURL(`https://play.google.com/store/account/subscriptions?sku=${PLUS.product}&package=${PLUS.app}`),
};
export const shop: Shop = TRIAL ? trialShop : none;
