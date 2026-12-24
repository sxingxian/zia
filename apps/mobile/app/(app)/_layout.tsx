import { useEffect } from 'react';
import { Redirect, Stack } from 'expo-router';
import { startMaps } from '../../src/maps/maps';
import { useSession } from '../../src/session';

export default function SignedIn() {
  const { me } = useSession();
  const id = me?.id;
  useEffect(() => (id ? startMaps() : undefined), [id]);
  if (me === null) return <Redirect href="/sign-in" />;
  if (me === undefined) return null;
  return <Stack screenOptions={{ headerShown: false }} />;
}
