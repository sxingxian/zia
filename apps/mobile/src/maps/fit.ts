// Which map suits this phone. All of it is worked out and kept on the phone. Pure, tested in Node.
import type { Look } from './pack.ts';

export type Fit = {
  fps?: number; // pictures a second in the test (../map/TryMap.tsx). Missing: it began and never ended, as when the phone gave up
  slow?: string[]; // days on which the full map was slow
  asked?: boolean; // "Is the map slow?" has been answered
};
const SMOOTH = 45; // pictures a second
const SLOW = 30;
const SMALL = 5e9; // bytes: an Android phone sold with 6 GB says a little less, one with 4 GB always less than this
const TINY = 3.1e9; // sold with 3 GB or less
const ROUNDS = 20; // of 30 pictures while the map moves, before a day counts
const DAYS = 2;

const slowly = (fit?: Fit) => (fit?.slow?.length ?? 0) >= DAYS;

// `memory` in bytes, only given on Android: iPhones do with less. null: not known yet, try it
export function suggest(memory: number | null, fit?: Fit, flat = false): Look | null { // flat: the 2D map is there for their countries
  if (flat && ((memory && memory < TINY) || (fit && !fit.fps && !fit.slow))) return 'flat'; // too little for any 3D, or it could not draw it
  if (memory && memory < SMALL) return 'light';
  if (!fit) return null;
  return (fit.fps ?? 0) < SMOOTH || slowly(fit) ? 'light' : 'full';
}

export const slowDays = (fit: Fit | undefined, day: string): Fit => ({ ...fit, slow: [...new Set([...(fit?.slow ?? []), day])].slice(-DAYS) });
export const isSlow = (look?: Look, fit?: Fit) => (look ?? 'full') === 'full' && !fit?.asked && slowly(fit);

// Hears how fast the full map moves, and says once when it was slow for most of it
export function watchSpeed(onSlow: () => void) {
  let slow = 0, all = 0, told = false;
  return (fps: number) => {
    all++;
    if (fps < SLOW) slow++;
    if (told || slow < ROUNDS || slow * 2 < all) return;
    told = true;
    onSlow();
  };
}
