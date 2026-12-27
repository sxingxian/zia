// Zia Plus in words. What it is worth is decided by our server, which asks Google Play (apps/api/src/plus.ts)
import { hasPlus, type Plus } from '@zia/shared';

export type Look = { at: 'offer' | 'waiting' | 'on' | 'unpaid' | 'ending' | 'ended'; title: string; note: string };
export const dayOf = (t: number, now = Date.now()) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(new Date(t).getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) });

// keep: until when old things stay in the spaces of this person, after it ended
export function look(p: Plus, now = Date.now(), keep: number | null = null): Look {
  if (p.state === 'pending') return { at: 'waiting', title: 'Payment under way', note: 'Google Play is still taking the payment. Zia Plus starts by itself when it is done.' };
  if (p.state === 'unpaid') return { at: 'unpaid', title: 'The payment did not go through', note: hasPlus(p, now) ? `Zia Plus stays on until ${dayOf(p.until!, now)}. Please check how you pay in Google Play.` : 'Zia Plus is on hold. Please check how you pay in Google Play. Your spaces stay as they are.' };
  if (!hasPlus(p, now) && keep && keep > now) return { at: 'ended', title: 'Zia Plus has ended', note: `Nothing old is deleted before ${dayOf(keep, now)}.` };
  if (!hasPlus(p, now)) return { at: 'offer', title: '', note: '' };
  return p.renews ? { at: 'on', title: 'Zia Plus is on', note: `Renews on ${dayOf(p.until!, now)}.` } : { at: 'ending', title: `Ends on ${dayOf(p.until!, now)}`, note: 'Your spaces stay. Older chat and photos in full size stay for 30 more days.' };
}

// What the store asks for a plan without trial weeks, in its own words: never a price of ours
type Phase = { formattedPrice: string; billingPeriod: string };
export type Offers = readonly { offerTokenAndroid?: string | null; pricingPhasesAndroid?: { pricingPhaseList: Phase[] } | null }[];
const PERIODS: Record<string, string> = { P1W: 'each week', P4W: 'every 4 weeks', P1M: 'each month', P3M: 'every 3 months', P6M: 'every 6 months', P1Y: 'each year' };
export function plain(offers: Offers) {
  for (const o of offers) {
    const phases = o.pricingPhasesAndroid?.pricingPhaseList ?? [], says = phases[0] && PERIODS[phases[0].billingPeriod];
    if (phases.length === 1 && says && o.offerTokenAndroid) return { price: `${phases[0]!.formattedPrice} ${says}`, offer: o.offerTokenAndroid };
  }
  return null;
}
