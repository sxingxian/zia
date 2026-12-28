// The app's one Kept, wired to this phone
import { useSyncExternalStore } from 'react';
import { api, download } from '../api';
import { load, save } from './disk';
import { Kept } from './kept';

export const rails = new Kept({ api, bytes: (path, max) => download(path, AbortSignal.timeout(60_000), max), load, save, now: Date.now });
export const useRails = () => useSyncExternalStore(rails.subscribe, rails.get, rails.get);
