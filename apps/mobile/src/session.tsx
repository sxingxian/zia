import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Me } from '@zia/shared';
import { forgetClosed } from './bus/pocketStore';
import { forgetPhotos } from './family/photos';
import { maps } from './maps/maps';
import { forgetRoads } from './roads/store';
import { forgetSos } from './sos/store';
import { api, HttpError, tokenStore } from './api';

type Session = {
  me: Me | null | undefined; // undefined while loading
  refresh: () => Promise<void>;
  signedIn: (token?: string) => Promise<void>;
  signOut: () => Promise<void>;
  forget: () => Promise<void>; // the account is gone: nothing of it stays on this phone
};

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/me'));
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) {
        await tokenStore.clear();
        await forgetClosed();
        await forgetSos();
        setMe(null);
      } else setMe((m) => (m === undefined ? null : m));
    }
  }, []);

  useEffect(() => void refresh(), [refresh]);

  const signedIn = useCallback(async (token?: string) => {
    if (token) await tokenStore.set(token);
    await refresh();
  }, [refresh]);

  const forget = useCallback(async () => {
    await forgetClosed();
    await forgetSos();
    await tokenStore.clear();
    setMe(null);
    forgetPhotos();
    await forgetRoads().catch((e) => console.warn('roads:', e));
    await maps.clear().catch((e) => console.warn('maps:', e));
  }, []);

  const signOut = useCallback(async () => {
    await forgetSos();
    await forgetClosed(); // first, so that no place is sent while the server hears of it
    await api('/auth/sign-out', { body: {} }).catch(() => undefined);
    await forget();
  }, [forget]);

  return <Ctx.Provider value={{ me, refresh, signedIn, signOut, forget }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
