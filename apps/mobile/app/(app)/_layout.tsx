import { Redirect, Stack } from 'expo-router';
import { useSession } from '../../src/session';

export default function SignedIn() {
  const { me } = useSession();
  if (me === null) return <Redirect href="/sign-in" />;
  if (me === undefined) return null;
  return <Stack screenOptions={{ headerShown: false }} />;
}
