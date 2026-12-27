// What the card says about a trip. No page here, so it is tested in Node.
import type { TripView } from '@zia/shared';

const OLD = 3 * 60_000; // no news for this long: say so
const LATE = 15 * 60_000;

export type Said = { title: string; note: string; warn: boolean; old: boolean; eta: number | null; minutes: string | null };

export const span = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

export function say(t: TripView, now: number): Said {
  const none = { warn: false, old: false, eta: null, minutes: null };
  if (t.state === 'there') return { ...none, title: t.home ? `${t.name} is home safe` : `${t.name} is there`, note: 'The trip is over.' };
  if (t.state === 'near') return { ...none, title: t.home ? `${t.name} is almost home` : `${t.name} is almost there`, note: 'The last part is not shown.' };
  const title = t.home ? `${t.name} is on the way home` : `${t.name} is on the way`;
  if (!t.place) return { ...none, title, note: 'Waiting for the first position' };
  const age = now - t.place.at;
  const old = age > OLD;
  const late = !!t.eta && !!t.first && t.eta - t.first > LATE;
  return {
    title, old, warn: old || late,
    note: old ? `Last seen ${span(age)} ago` : late ? 'Later than planned' : 'Live now',
    eta: t.eta, minutes: t.eta && !old ? (t.eta > now + 30_000 ? span(t.eta - now) : 'Any moment') : null,
  };
}
