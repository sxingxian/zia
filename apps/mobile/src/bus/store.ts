// The app's one Bus, wired to this phone
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { api, download } from '../api';
import { Bus } from './bus';
import { load, save } from './disk';

export const bus = new Bus({
  api, bytes: (path, max) => download(path, AbortSignal.timeout(60_000), max), load, save, now: Date.now,
  later: (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); },
});
AppState.addEventListener('change', (s) => bus.wake(s === 'active'));

export const useBus = () => useSyncExternalStore(bus.subscribe, bus.get, bus.get);
