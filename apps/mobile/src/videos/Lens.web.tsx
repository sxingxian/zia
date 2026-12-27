// A browser has no chat. The trial there only shows the screen
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { Image } from 'react-native';
import { FILM } from '../trialShots';

export type Lens = { record(): Promise<string | null>; stop(): void };
export const useMayFilm = (): { may: boolean | null; ask: () => Promise<boolean> } => ({ may: true, ask: async () => true });
export function LensView({ ref, onReady }: { ref: Ref<Lens>; front: boolean; onReady: () => void }) {
  const done = useRef<((uri: string) => void) | null>(null);
  useImperativeHandle(ref, () => ({ record: () => new Promise((go) => { done.current = go; }), stop: () => done.current?.('trial') }), []);
  useEffect(onReady, []);
  return <Image source={{ uri: `data:image/jpeg;base64,${FILM.jpg}` }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />;
}
