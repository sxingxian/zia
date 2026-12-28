import { Asset } from 'expo-asset';
import { bytes } from './bytes';

// A file that is part of the app
export async function asFile(asset: number) {
  const a = Asset.fromModule(asset);
  // In an Android build a file counts as downloaded but only has a name, no file: have it copied out to one
  if (!a.localUri?.startsWith('file:')) a.downloaded = false;
  await a.downloadAsync();
  return bytes(a.localUri ?? a.uri);
}
