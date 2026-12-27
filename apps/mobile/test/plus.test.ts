import { describe, expect, it } from 'vitest';
import type { Plus } from '@zia/shared';
import { look, plain } from '../src/plus/plus';

const now = Date.parse('2026-12-27T10:00:00Z'), later = Date.parse('2027-01-27T10:00:00Z');
const plus = (p: Partial<Plus>): Plus => ({ state: 'none', until: null, renews: false, account: 'a', ready: true, ...p });

describe('Zia Plus in words', () => {
  it('says what is, and what happens next', () => {
    const at = (p: Partial<Plus>) => look(plus(p), now).at;
    expect(at({})).toBe('offer');
    expect(at({ state: 'ended', until: later })).toBe('offer');
    expect(look(plus({ state: 'ended', until: now - 1 }), now, later)).toMatchObject({ at: 'ended', note: expect.stringMatching(/January.*2027|2027/) });
    expect(look(plus({ state: 'ended', until: now - 1 }), now, now - 1).at).toBe('offer'); // the 30 days are over
    expect(look(plus({ state: 'on', until: later, renews: true }), now, later).at).toBe('on');
    expect(at({ state: 'on', until: now - 1, renews: true })).toBe('offer');
    expect(at({ state: 'on', until: later, renews: true })).toBe('on');
    expect(at({ state: 'on', until: later })).toBe('ending');
    expect(at({ state: 'pending' })).toBe('waiting');
    expect(look(plus({ state: 'unpaid', until: later }), now).note).toContain('stays on until');
    expect(look(plus({ state: 'unpaid', until: now - 1 }), now).note).toContain('on hold');
  });
  it('takes the price in the words of the store, and only a plan without a trial', () => {
    const phase = (formattedPrice: string, billingPeriod = 'P1M') => ({ formattedPrice, billingPeriod });
    const offer = (token: string, ...pricingPhaseList: ReturnType<typeof phase>[]) => ({ offerTokenAndroid: token, pricingPhasesAndroid: { pricingPhaseList } });
    expect(plain([offer('trial', phase('Free', 'P1W'), phase('S$4.90')), offer('base', phase('S$4.90'))])).toEqual({ price: 'S$4.90 each month', offer: 'base' });
    expect(plain([offer('odd', phase('S$1', 'P9D'))])).toBeNull();
    expect(plain([])).toBeNull();
  });
});
