// The app's one Kept, wired to this phone
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { BusTimes } from '@zia/shared';
import { api, download } from '../api';
import { load, save } from './disk';
import { Kept } from './kept';

export const rails = new Kept({ api, bytes: (path, max) => download(path, AbortSignal.timeout(60_000), max), load, save, now: Date.now });
export const useRails = () => useSyncExternalStore(rails.subscribe, rails.get, rails.get);

// The timetables, from when a station is open; the plans of the stations come with them
export function useTimetable() {
  const { rails: r, times, halls } = useRails();
  useEffect(() => { void rails.timed(); }, [r, times, halls]);
  return times;
}

const EVERY = 20_000; // our server asks no more often than that
// The next trains of a station while it is open; undefined: none came yet, or nobody tells
export function useTimes(cc: string | null, stops: string[]) {
  const key = stops.length ? `/bus/${cc}/times/${stops.join()}` : '';
  const [got, setGot] = useState<{ key: string; times: BusTimes; at: number }>();
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const look = () => { if (AppState.currentState === 'active') api<BusTimes>(key).then((times) => { if (!gone && stops.every((k) => times[k])) setGot({ key, times, at: Date.now() }); }, () => undefined); }; // a line that is missing would look like one without trains: then the usual times stay
    look();
    const clock = setInterval(look, EVERY), sub = AppState.addEventListener('change', look);
    return () => { gone = true; clearInterval(clock); sub.remove(); };
  }, [key]);
  return got?.key === key ? got : undefined;
}
