// The app's one Maps engine, wired to this phone's network, files and hashing
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import * as Network from 'expo-network';
import * as ed from '@noble/ed25519';
import { download } from '../api';
import { disk, fetchTo, free, load, save } from './disk';
import { Maps } from './engine';

// The public half of ZIA_MAP_SIGNING_KEY (zia-maps keys/manifest-public.pem, the line between the markers).
// Empty until that key exists. Until then a manifest is trusted because it came over HTTPS from our own server.
const KEY = String(Constants.expoConfig?.extra?.mapKey ?? '');
const base64 = (s: string) => Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0));
ed.hashes.sha512Async = async (m) => new Uint8Array(await digest(CryptoDigestAlgorithm.SHA512, m as Uint8Array<ArrayBuffer>));

// What is fetched is checked with these; the roads (../roads) use them too
export const checks = {
  async sha256(b: Uint8Array) {
    const h = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, b as Uint8Array<ArrayBuffer>));
    return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
  },
  async checkSignature(manifest: Uint8Array, get: () => Promise<Uint8Array>) {
    if (!KEY) return;
    const sig = base64(new TextDecoder().decode(await get()));
    // a PEM Ed25519 key is a fixed 12-byte header and the 32-byte key
    if (!(await ed.verifyAsync(sig, manifest, base64(KEY).slice(-32)))) throw new Error('map manifest has a wrong signature');
  },
};
export async function net() {
  const n = await Network.getNetworkStateAsync();
  // Anything that isn't surely Wi-Fi or a cable counts as mobile data: a VPN can hide what is under it.
  const { WIFI, ETHERNET } = Network.NetworkStateType;
  return { online: n.isConnected !== false, mobile: Platform.OS !== 'web' && n.type !== WIFI && n.type !== ETHERNET };
}

export const wait = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
  const t = setTimeout(done, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); done(); }, { once: true });
});

export const maps = new Maps({
  get: download,
  fetch: fetchTo('maps'),
  ...checks, net,
  free, load, save, files: disk,
  now: Date.now,
  wait,
});

// Runs while someone is signed in. Returns how to stop listening.
export function startMaps() {
  const says = (e: unknown) => console.warn('maps:', e);
  maps.start().catch(says);
  const sub = Network.addNetworkStateListener(() => void maps.netChanged().catch(says));
  const back = AppState.addEventListener('change', (now) => { if (now === 'active') void maps.wake().catch(says); });
  return () => { sub.remove(); back.remove(); };
}

export const useMaps = () => useSyncExternalStore(maps.follow, maps.progress, maps.progress);
// Without how far a download is: for big screens and what is always there, as they would be drawn again twice a second
export const useMapsHere = () => useSyncExternalStore(maps.subscribe, maps.get, maps.get);
