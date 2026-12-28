import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Me } from '@zia/shared';
import { forgetClosed } from './bus/pocketStore';
import { forgetPhotos } from './family/photos';
import { forgetInvite } from './invite/files';
import { forgetYear } from './year/files';
import { maps } from './maps/maps';
import { tiles } from './flat/disk';
import { forgetRoads } from './roads/store';
import { forgetSos } from './sos/store';
import { shelf } from './things/disk';
import { share } from './trips/store';
import { forgetMoments } from './moments/store';
import { cancelRings } from './plans/rings';
import { turnOff } from './things/backup';
import { forgetVideos } from './videos/store';
import { forgetThings } from './things/store';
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
      const m = await api<Me>('/me');
      setMe(m);
      void shelf.save('me', JSON.stringify(m)).catch(() => undefined);
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) {
        await tokenStore.clear();
        await forgetClosed();
        await forgetSos();
        await share.forget();
        await cancelRings();
        await forgetMoments(false);
        await forgetThings(false);
        setMe(null);
      } else setMe((m) => (m === undefined ? null : m));
    }
  }, []);

  // Whoever was signed in is let in at once, also without internet; our server still has the last word
  useEffect(() => void (async () => {
    const [text, token] = await Promise.all([shelf.load('me'), tokenStore.get()]).catch(() => [null, null]);
    if (text && token) setMe((m) => (m === undefined ? (JSON.parse(text) as Me) : m));
    await refresh();
  })(), [refresh]);

  const signedIn = useCallback(async (token?: string) => {
    if (token) await tokenStore.set(token);
    await refresh();
  }, [refresh]);

  const forget = useCallback(async () => {
    await forgetClosed();
    await forgetSos();
    await share.forget();
    await tokenStore.clear();
    await cancelRings();
    forgetVideos();
    await forgetMoments(true);
    await turnOff();
    await forgetThings(true);
    setMe(null);
    forgetPhotos();
    forgetInvite();
    forgetYear();
    await forgetRoads().catch((e) => console.warn('roads:', e));
    await maps.clear().catch((e) => console.warn('maps:', e));
    await tiles.forget();
  }, []);

  const signOut = useCallback(async () => {
    await forgetSos();
    await share.forget();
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
