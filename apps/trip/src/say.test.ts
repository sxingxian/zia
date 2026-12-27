import { describe, expect, it } from 'vitest';
import type { TripView } from '@zia/shared';
import { say, span } from './say.ts';

const NOW = 1_800_000_000_000, MIN = 60_000;
const trip = (more: Partial<TripView> = {}): TripView => ({ name: 'Lena', avatar: 'pal:bunny', state: 'going', home: true, cc: 'SG', place: { lon: 1, lat: 1, at: NOW - 5_000 }, line: '', eta: NOW + 12 * MIN, first: NOW + 10 * MIN, until: NOW + 60 * MIN, ...more });

describe('the card of a trip', () => {
  it('says where they are heading and when they get there', () => {
    expect(say(trip(), NOW)).toEqual({ title: 'Lena is on the way home', note: 'Live now', warn: false, old: false, eta: NOW + 12 * MIN, minutes: '12 min' });
    expect(say(trip({ home: false }), NOW).title).toBe('Lena is on the way');
    expect(say(trip({ eta: NOW - MIN }), NOW).minutes).toBe('Any moment');
    expect(say(trip({ eta: null }), NOW)).toMatchObject({ eta: null, minutes: null });
  });
  it('is honest about old news and being late', () => {
    expect(say(trip({ place: { lon: 1, lat: 1, at: NOW - 7 * MIN } }), NOW)).toMatchObject({ note: 'Last seen 7 min ago', warn: true, old: true, minutes: null });
    expect(say(trip({ eta: NOW + 40 * MIN }), NOW)).toMatchObject({ note: 'Later than planned', warn: true, old: false });
    expect(say(trip({ place: null }), NOW).note).toBe('Waiting for the first position');
  });
  it('tells that they are home, never where', () => {
    expect(say(trip({ state: 'near' }), NOW)).toMatchObject({ title: 'Lena is almost home', note: 'The last part is not shown.', eta: null });
    expect(say(trip({ state: 'near', home: false }), NOW).title).toBe('Lena is almost there');
    expect(say(trip({ state: 'there' }), NOW).title).toBe('Lena is home safe');
    expect(say(trip({ state: 'there', home: false }), NOW).title).toBe('Lena is there');
  });
  it('writes a time to go', () => expect([span(1), span(59.4 * MIN), span(60 * MIN), span(95 * MIN)]).toEqual(['1 min', '59 min', '1 h', '1 h 35 min']));
});
